// supabase/functions/create-razorpay-order/index.ts
// KK Chicken — M4: server-side Razorpay order creation (official flow).
//
// SECURITY MODEL (§4.2, §7 — the browser is NEVER trusted):
//   - input is ONLY the internal KK Chicken order number (KK-YYMMDD-XXXX);
//     the browser sends NO amount — it is read from orders.total, which
//     create-order computed server-side (M3), and converted to paise here
//   - RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are edge-function secrets
//   - the response carries ONLY what the Razorpay Checkout UI needs
//     (razorpay_order_id, amount in paise, currency) — never the key secret
//   - IDEMPOTENT: if this order already has a Razorpay order (retry after a
//     dismissed modal / network blip), the SAME Razorpay order is returned —
//     no duplicate Razorpay orders, no duplicate payments rows
//   - the Razorpay order id is persisted with a conditional UPDATE on
//     status='pending_payment' (atomic gate against a racing payment)
//
// No WhatsApp (M5). No deployment performed in M4 (implementation only).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { clientIp, errorResponse, json, preflight, rateLimited } from '../_lib/http.ts'
import {
  amountToPaise,
  createRazorpayOrderApi,
  isValidOrderNumber,
  PAYMENT_RATE_LIMIT,
  PAYMENT_RATE_WINDOW_MS,
  RazorpayApiError,
} from '../_lib/razorpay.ts'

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

    // ---- input: internal KK Chicken order number ONLY -----------------------
    const body = await req.json().catch(() => null)
    const orderNumber = (body as { order_number?: unknown } | null)?.order_number
    if (!isValidOrderNumber(orderNumber)) return errorResponse('invalid_order_number', 400)

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const admin = createClient(supabaseUrl, serviceKey)

    // ---- load the trusted order (money comes from HERE, never the browser) --
    const { data: order, error: orderError } = await admin
      .from('orders')
      .select('id, order_number, total, status, payment_status, razorpay_order_id')
      .eq('order_number', orderNumber)
      .maybeSingle()
    if (orderError || !order) return errorResponse('order_not_found', 404)

    // ---- payable state guard -------------------------------------------------
    if (order.status !== 'pending_payment' || order.payment_status !== 'unpaid') {
      return errorResponse('order_not_payable', 409)
    }

    // ---- IDEMPOTENCY: reuse the existing Razorpay order if present ----------
    if (order.razorpay_order_id) {
      const amountPaise = amountToPaise(Number(order.total))
      if (amountPaise === null) return errorResponse('order_invalid_amount', 400)
      return json({
        ok: true,
        order_number: order.order_number,
        razorpay_order_id: order.razorpay_order_id,
        amount_paise: amountPaise,
        currency: 'INR',
        reused: true,
      })
    }

    // ---- amount: trusted server-side total → paise --------------------------
    const amountPaise = amountToPaise(Number(order.total))
    if (amountPaise === null) return errorResponse('order_invalid_amount', 400)

    // ---- official server-side order creation ---------------------------------
    let rzpOrder
    try {
      rzpOrder = await createRazorpayOrderApi(
        { key_id: keyId, key_secret: keySecret },
        {
          amount_paise: amountPaise,
          currency: 'INR',
          receipt: order.order_number,
          notes: { order_number: order.order_number },
        },
      )
    } catch (e) {
      if (e instanceof RazorpayApiError && e.kind === 'auth_failed') {
        return errorResponse('razorpay_auth_failed', 503)
      }
      return errorResponse('razorpay_error', 502)
    }

    // ---- persist with an atomic conditional gate -----------------------------
    // If the order is no longer pending_payment (e.g. a webhook or a second
    // tab paid it in the meantime), refuse — never attach Razorpay orders to
    // orders that left the payable state.
    const { data: updated, error: updateError } = await admin
      .from('orders')
      .update({ razorpay_order_id: rzpOrder.id })
      .eq('id', order.id)
      .eq('status', 'pending_payment')
      .eq('payment_status', 'unpaid')
      .select('id')
    if (updateError || !updated || updated.length !== 1) {
      return errorResponse('order_not_payable', 409)
    }

    // ---- payments audit row (best-effort; never blocks the checkout) ---------
    await admin.from('payments').insert({
      order_id: order.id,
      razorpay_order_id: rzpOrder.id,
      amount: Number(order.total),
      currency: 'INR',
      status: 'created',
      raw_event: rzpOrder,
    })

    // ---- return ONLY the Checkout-UI essentials ------------------------------
    return json({
      ok: true,
      order_number: order.order_number,
      razorpay_order_id: rzpOrder.id,
      amount_paise: rzpOrder.amount, // echo of the server-computed amount
      currency: rzpOrder.currency,
      reused: false,
    })
  } catch (_e) {
    return errorResponse('razorpay_error', 500)
  }
})
