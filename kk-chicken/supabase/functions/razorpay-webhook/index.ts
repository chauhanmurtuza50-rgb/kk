// supabase/functions/razorpay-webhook/index.ts
// KK Chicken — M4: independent Razorpay webhook (browser-closed safety net).
//
// If the customer's browser dies between payment and verification, the
// checkout call never reaches verify-payment. The official webhook event
// 'payment.captured' closes that gap — independently verified server-side.
//
// SECURITY:
//   - signature = HMAC-SHA256 of the RAW request body with the
//     RAZORPAY_WEBHOOK_SECRET (header x-razorpay-signature), constant-time
//     compared. Invalid signatures get 401 and NEVER touch order state.
//   - same PURE transition state machine + atomic conditional UPDATE as
//     verify-payment → a payment can mark an order paid exactly once, and
//     a webhook can never duplicate what verify-payment already did.
//   - payment.failed ONLY writes an audit row — it must never change the
//     order (payment_status stays 'unpaid' so the customer can retry).
//   - always 2xx after a valid signature (Razorpay retries non-2xx); unknown
//     orders are acknowledged without action.
//
// No deployment (implementation only). Owner WhatsApp notification (M5)
// fires ONLY from the atomic-flip winner branch.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { errorResponse, json } from '../_lib/http.ts'
import { notifyOwnerOfVerifiedPayment } from '../_lib/notify.ts'
import {
  amountToPaise,
  decidePaymentTransition,
  isValidRazorpayPaymentId,
  type OrderPaymentState,
  paymentEntityMismatch,
  verifyWebhookSignature,
} from '../_lib/razorpay.ts'
import { getWhatsAppConfig } from '../_lib/whatsapp.ts'

interface WebhookPaymentEntity {
  id: string
  order_id: string
  amount: number
  currency?: string
  status?: string
  method?: string
  error_description?: string
}

interface WebhookBody {
  event?: string
  payload?: { payment?: { entity?: WebhookPaymentEntity } }
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return errorResponse('method_not_allowed', 405)

  try {
    // ---- secret (edge-function env ONLY) ------------------------------------
    const webhookSecret = Deno.env.get('RAZORPAY_WEBHOOK_SECRET') ?? ''
    if (!webhookSecret) return errorResponse('razorpay_not_configured', 503)

    // ---- raw body + signature verification FIRST -----------------------------
    const raw = await req.text()
    const signature = req.headers.get('x-razorpay-signature') ?? ''
    const signatureOk = await verifyWebhookSignature(raw, signature, webhookSecret)
    if (!signatureOk) return errorResponse('invalid_signature', 401)

    const body = JSON.parse(raw) as WebhookBody
    const event = body.event ?? ''
    if (event !== 'payment.captured' && event !== 'payment.failed') {
      // acknowledged — other events (refund.*, order.paid, …) are out of M4 scope
      return json({ ok: true, handled: false, reason: 'event_ignored' })
    }

    const entity = body.payload?.payment?.entity
    if (!entity || !isValidRazorpayPaymentId(entity.id)) {
      return json({ ok: true, handled: false, reason: 'malformed_entity' })
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const admin = createClient(supabaseUrl, serviceKey)

    // ---- locate the KK Chicken order via the Razorpay order id ---------------
    const { data: order } = await admin
      .from('orders')
      .select('id, order_number, total, status, payment_status, razorpay_payment_id')
      .eq('razorpay_order_id', entity.order_id)
      .maybeSingle()
    if (!order) {
      // not ours / razorpay_order_id not yet persisted — acknowledge, no retry storm
      return json({ ok: true, handled: false, reason: 'order_not_found' })
    }

    // ---- payment.failed: audit ONLY — never touch the order ------------------
    if (event === 'payment.failed') {
      // avoid duplicate audit rows if Razorpay retries the same event
      const { data: existing } = await admin
        .from('payments')
        .select('id')
        .eq('razorpay_payment_id', entity.id)
        .eq('status', 'failed')
        .limit(1)
      if (!existing || existing.length === 0) {
        await admin.from('payments').insert({
          order_id: order.id,
          razorpay_order_id: entity.order_id,
          razorpay_payment_id: entity.id,
          amount: Number(order.total),
          currency: entity.currency ?? 'INR',
          status: 'failed',
          method: entity.method ?? null,
          error_description: entity.error_description ?? null,
          raw_event: body,
        })
      }
      return json({ ok: true, handled: true, order_number: order.order_number, outcome: 'logged' })
    }

    // ---- payment.captured ----------------------------------------------------
    // amount must match the trusted server-side total (paise)
    const expectedPaise = amountToPaise(Number(order.total))
    const mismatch = paymentEntityMismatch(
      {
        id: entity.id,
        order_id: entity.order_id,
        amount: Number(entity.amount),
        currency: entity.currency ?? 'INR',
        status: entity.status ?? 'captured',
        method: entity.method,
      },
      { razorpay_order_id: entity.order_id, amount_paise: expectedPaise ?? -1 },
    )
    if (mismatch) {
      await admin.from('payments').insert({
        order_id: order.id,
        razorpay_order_id: entity.order_id,
        razorpay_payment_id: entity.id,
        amount: Number(order.total),
        currency: entity.currency ?? 'INR',
        status: mismatch,
        raw_event: body,
      })
      // acknowledged (no retry storm) but NOT applied — manual audit needed
      return json({ ok: true, handled: false, reason: mismatch, order_number: order.order_number })
    }

    // ---- PURE transition decision (idempotent vs verify-payment) -------------
    const state: OrderPaymentState = {
      status: order.status,
      payment_status: order.payment_status,
      razorpay_payment_id: order.razorpay_payment_id,
    }
    const transition = decidePaymentTransition(state, entity.id)

    if (transition.action === 'already_paid') {
      return json({
        ok: true,
        handled: true,
        order_number: order.order_number,
        outcome: 'already_paid',
      })
    }
    if (transition.action === 'duplicate_payment') {
      await admin.from('payments').insert({
        order_id: order.id,
        razorpay_order_id: entity.order_id,
        razorpay_payment_id: entity.id,
        amount: Number(order.total),
        currency: entity.currency ?? 'INR',
        status: 'duplicate_payment',
        error_description: `already paid with ${transition.existingPaymentId}`,
        raw_event: body,
      })
      return json({
        ok: true,
        handled: false,
        reason: 'duplicate_payment',
        order_number: order.order_number,
      })
    }
    if (transition.action === 'not_pending') {
      return json({ ok: true, handled: false, reason: 'order_not_payable' })
    }

    // ---- atomic conditional update (same gate as verify-payment) -------------
    const { data: updated } = await admin
      .from('orders')
      .update({
        status: 'paid',
        payment_status: 'paid',
        razorpay_payment_id: entity.id,
      })
      .eq('id', order.id)
      .eq('status', 'pending_payment')
      .eq('payment_status', 'unpaid')
      .select('id')

    if (updated && updated.length === 1) {
      await admin.from('payments').insert({
        order_id: order.id,
        razorpay_order_id: entity.order_id,
        razorpay_payment_id: entity.id,
        amount: Number(order.total),
        currency: entity.currency ?? 'INR',
        status: 'captured',
        method: entity.method ?? null,
        raw_event: { verification: 'webhook', webhook_event: body },
      })

      // ---- M5: owner WhatsApp notification ---------------------------------
      // Exactly-once by construction: only the caller that won the atomic
      // paid-transition reaches this line. A WhatsApp failure never affects
      // this 200 response and never reverses the payment.
      await notifyOwnerOfVerifiedPayment(
        admin,
        getWhatsAppConfig(Deno.env),
        order.id,
      )

      return json({ ok: true, handled: true, order_number: order.order_number, outcome: 'paid' })
    }

    // lost a race with verify-payment (or another webhook) — re-decide once
    const { data: refreshed } = await admin
      .from('orders')
      .select('status, payment_status, razorpay_payment_id')
      .eq('id', order.id)
      .maybeSingle()
    if (refreshed) {
      const second = decidePaymentTransition(
        {
          status: refreshed.status,
          payment_status: refreshed.payment_status,
          razorpay_payment_id: refreshed.razorpay_payment_id,
        },
        entity.id,
      )
      if (second.action === 'already_paid') {
        return json({
          ok: true,
          handled: true,
          order_number: order.order_number,
          outcome: 'already_paid',
        })
      }
    }
    return json({ ok: true, handled: false, reason: 'order_not_payable' })
  } catch (_e) {
    // never 5xx-storm: acknowledge but report not handled
    return json({ ok: false, handled: false, reason: 'webhook_error' }, 200)
  }
})
