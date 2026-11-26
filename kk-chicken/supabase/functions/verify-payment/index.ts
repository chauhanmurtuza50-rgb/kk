// supabase/functions/verify-payment/index.ts
// KK Chicken — M4: official server-side Razorpay payment verification.
//
// SECURITY MODEL (§4.2, §7 — the browser is NEVER trusted):
//   1. verify the HMAC-SHA256 signature (KEY_SECRET) with a constant-time
//      comparison FIRST — an invalid signature NEVER touches the order
//      state and is logged in `payments` as 'signature_invalid'
//   2. best-effort Razorpay API cross-check (GET /v1/payments/:id): the
//      payment must belong to the same Razorpay order, match the trusted
//      server-side amount exactly and have status 'captured'. If the API is
//      unreachable the verified signature remains authoritative (logged).
//   3. run the PURE transition state machine (decidePaymentTransition):
//        - 'mark_paid'          → atomic conditional UPDATE … WHERE
//                                  status='pending_payment' (exactly one
//                                  concurrent caller can win)
//        - 'already_paid'       → idempotent success, NO second processing
//        - 'duplicate_payment'  → logged for refund/audit, never accepted
//        - 'not_pending'        → refused (cancelled/confirmed orders)
//   4. only AFTER the conditional update flipped the row: insert the
//      payments audit row ('captured') and return payment_verified.
//
// FAILED / CANCELLED / INVALID-SIGNATURE / INCOMPLETE payments can never
// reach step 4. Owner WhatsApp notification (M5) fires ONLY from the
// atomic-flip winner branch below. Not deployed (implementation only).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { clientIp, errorResponse, json, preflight, rateLimited } from '../_lib/http.ts'
import { notifyOwnerOfVerifiedPayment } from '../_lib/notify.ts'
import {
  amountToPaise,
  decidePaymentTransition,
  fetchRazorpayPaymentApi,
  isValidRazorpayOrderId,
  isValidRazorpayPaymentId,
  isValidSignatureHex,
  paymentEntityMismatch,
  PAYMENT_RATE_LIMIT,
  PAYMENT_RATE_WINDOW_MS,
  RazorpayApiError,
  verifyCheckoutSignature,
} from '../_lib/razorpay.ts'
import { getWhatsAppConfig } from '../_lib/whatsapp.ts'

Deno.serve(async (req: Request) => {
  const pre = preflight(req)
  if (pre) return pre

  try {
    if (rateLimited(clientIp(req), PAYMENT_RATE_LIMIT, PAYMENT_RATE_WINDOW_MS)) {
      return errorResponse('rate_limited', 429)
    }

    // ---- secrets (edge-function env ONLY) ----------------------------------
    const keyId = Deno.env.get('RAZORPAY_KEY_ID') ?? ''
    const keySecret = Deno.env.get('RAZORPAY_KEY_SECRET') ?? ''
    if (!keyId || !keySecret) return errorResponse('razorpay_not_configured', 503)
    const creds = { key_id: keyId, key_secret: keySecret }

    // ---- input validation ----------------------------------------------------
    const body = await req.json().catch(() => null)
    const b = (body ?? {}) as Record<string, unknown>
    const razorpayOrderId = b.razorpay_order_id
    const razorpayPaymentId = b.razorpay_payment_id
    const razorpaySignature = b.razorpay_signature
    if (!isValidRazorpayOrderId(razorpayOrderId)) return errorResponse('invalid_payment_input', 400)
    if (!isValidRazorpayPaymentId(razorpayPaymentId)) return errorResponse('invalid_payment_input', 400)
    if (!isValidSignatureHex(razorpaySignature)) return errorResponse('invalid_signature', 400)

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const admin = createClient(supabaseUrl, serviceKey)

    // ---- locate the KK Chicken order via the Razorpay order id ---------------
    const { data: order, error: orderError } = await admin
      .from('orders')
      .select('id, order_number, total, status, payment_status, razorpay_payment_id')
      .eq('razorpay_order_id', razorpayOrderId)
      .maybeSingle()
    if (orderError || !order) return errorResponse('payment_order_not_found', 404)

    // ---- 1. SIGNATURE FIRST — invalid signatures never touch order state ----
    const signatureOk = await verifyCheckoutSignature(
      razorpayOrderId,
      razorpayPaymentId,
      razorpaySignature,
      keySecret,
    )
    if (!signatureOk) {
      await admin.from('payments').insert({
        order_id: order.id,
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: razorpayPaymentId,
        razorpay_signature: razorpaySignature,
        amount: Number(order.total),
        currency: 'INR',
        status: 'signature_invalid',
        raw_event: { verification: 'checkout', reason: 'hmac_mismatch' },
      })
      return errorResponse('invalid_signature', 400)
    }

    // ---- 2. best-effort Razorpay API cross-check -----------------------------
    const expectedPaise = amountToPaise(Number(order.total))
    if (expectedPaise === null) return errorResponse('order_invalid_amount', 400)
    let entity = null
    let crossCheckNote: string | null = null
    try {
      entity = await fetchRazorpayPaymentApi(creds, razorpayPaymentId)
    } catch (e) {
      // network/API hiccup — the verified signature stays authoritative;
      // the audit row records that the cross-check could not run
      crossCheckNote = e instanceof RazorpayApiError ? e.kind : 'cross_check_failed'
    }
    const mismatch = paymentEntityMismatch(entity, {
      razorpay_order_id: razorpayOrderId,
      amount_paise: expectedPaise,
    })
    if (mismatch) {
      await admin.from('payments').insert({
        order_id: order.id,
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: razorpayPaymentId,
        razorpay_signature: razorpaySignature,
        amount: Number(order.total),
        currency: 'INR',
        status: mismatch,
        error_description: entity?.status ? `razorpay_status=${entity.status}` : null,
        raw_event: entity ?? { cross_check: crossCheckNote },
      })
      return errorResponse(mismatch, 400)
    }

    // ---- 3. PURE transition decision (idempotency core) ----------------------
    const transition = decidePaymentTransition(
      {
        status: order.status,
        payment_status: order.payment_status,
        razorpay_payment_id: order.razorpay_payment_id,
      },
      razorpayPaymentId,
    )

    if (transition.action === 'already_paid') {
      // idempotent replay of the SAME payment — no duplicate processing
      return json({
        ok: true,
        payment_verified: true,
        order_number: order.order_number,
        razorpay_payment_id: razorpayPaymentId,
        idempotent: true,
      })
    }
    if (transition.action === 'duplicate_payment') {
      await admin.from('payments').insert({
        order_id: order.id,
        razorpay_order_id: razorpayOrderId,
        razorpay_payment_id: razorpayPaymentId,
        razorpay_signature: razorpaySignature,
        amount: Number(order.total),
        currency: 'INR',
        status: 'duplicate_payment',
        error_description: `already paid with ${transition.existingPaymentId}`,
        raw_event: entity ?? {},
      })
      return errorResponse('duplicate_payment', 409)
    }
    if (transition.action === 'not_pending') {
      return errorResponse('order_not_payable', 409)
    }

    // ---- 4. ATOMIC conditional update — exactly one caller can win -----------
    const { data: updated, error: updateError } = await admin
      .from('orders')
      .update({
        status: 'paid',
        payment_status: 'paid',
        razorpay_payment_id: razorpayPaymentId,
      })
      .eq('id', order.id)
      .eq('status', 'pending_payment')
      .eq('payment_status', 'unpaid')
      .select('id')
    if (updateError) return errorResponse('verification_failed', 500)

    if (!updated || updated.length !== 1) {
      // lost the race: re-read and re-decide — idempotent success for the
      // same payment, refusal for anything else
      const { data: refreshed } = await admin
        .from('orders')
        .select('status, payment_status, razorpay_payment_id')
        .eq('id', order.id)
        .maybeSingle()
      const second = refreshed
        ? decidePaymentTransition(
            {
              status: refreshed.status,
              payment_status: refreshed.payment_status,
              razorpay_payment_id: refreshed.razorpay_payment_id,
            },
            razorpayPaymentId,
          )
        : null
      if (second?.action === 'already_paid') {
        return json({
          ok: true,
          payment_verified: true,
          order_number: order.order_number,
          razorpay_payment_id: razorpayPaymentId,
          idempotent: true,
        })
      }
      return errorResponse('order_not_payable', 409)
    }

    // ---- order is now PAID — write the audit row -----------------------------
    await admin.from('payments').insert({
      order_id: order.id,
      razorpay_order_id: razorpayOrderId,
      razorpay_payment_id: razorpayPaymentId,
      razorpay_signature: razorpaySignature,
      amount: Number(order.total),
      currency: 'INR',
      status: 'captured',
      method: entity?.method ?? null,
      raw_event: {
        verification: 'checkout',
        cross_check: crossCheckNote ?? (entity ? 'ok' : 'skipped'),
        payment_entity: entity ?? null,
      },
    })

    // ---- M5: owner WhatsApp notification -------------------------------------
    // Exactly-once by construction: ONLY the caller that won the atomic
    // paid-transition reaches this line (concurrent verify/webhook requests
    // lose the flip and return early). The helper re-checks the verified
    // state and the notification_logs guard; a WhatsApp failure can neither
    // reverse the payment nor change this response.
    await notifyOwnerOfVerifiedPayment(
      admin,
      getWhatsAppConfig(Deno.env),
      order.id,
    )

    return json({
      ok: true,
      payment_verified: true,
      order_number: order.order_number,
      razorpay_payment_id: razorpayPaymentId,
      idempotent: false,
    })
  } catch (_e) {
    return errorResponse('verification_failed', 500)
  }
})
