// supabase/functions/payment-status/index.ts
// KK Chicken — customer payment-status polling for the PhonePe QR page.
//
// PURPOSE: after placing an order (pending_payment/unpaid) the customer waits
// on the payment page while the owner verifies the actual payment in PhonePe
// and approves it in the admin panel (admin-mark-paid). This endpoint lets
// the payment page detect that approval WITHOUT exposing any order data the
// customer is not entitled to.
//
// SECURITY MODEL:
//   - Anonymous, rate-limited (like create-order).
//   - Requires BOTH the internal order UUID (a secret handed only to the
//     order's creator in the create-order response) AND the exact customer
//     phone stored on the order. A caller missing either gets 404.
//   - Returns ONLY: payment_status ('unpaid' | 'paid'), and — solely after
//     the paid flip — the order number. Nothing else (no address, no items).
//   - No state is ever changed here; this is a read-only verdict passthrough.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { clientIp, errorResponse, json, preflight, rateLimited } from '../_lib/http.ts'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

Deno.serve(async (req: Request) => {
  const pre = preflight(req)
  if (pre) return pre

  try {
    if (rateLimited(clientIp(req), 30, 60_000)) {
      return errorResponse('rate_limited', 429)
    }

    const body = await req.json().catch(() => null)
    const b = (body ?? {}) as Record<string, unknown>
    const orderId = typeof b.order_id === 'string' ? b.order_id : ''
    const phone = typeof b.customer_phone === 'string' ? b.customer_phone.replace(/[\s-]/g, '') : ''
    if (!UUID_RE.test(orderId) || !/^[6-9]\d{9}$/.test(phone)) {
      return errorResponse('invalid_request', 400)
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const { data: order, error } = await admin
      .from('orders')
      .select('order_number, customer_phone, payment_status, status')
      .eq('id', orderId)
      .maybeSingle()
    if (error || !order || String(order.customer_phone) !== phone) {
      // indistinguishable 404 — never confirm an order exists to a mismatched caller
      return errorResponse('order_not_found', 404)
    }

    const paid = order.payment_status === 'paid' && order.status === 'paid'
    return json({
      order_id: orderId,
      payment_status: paid ? 'paid' : 'unpaid',
      // the unique Order ID is revealed ONLY after the owner's approval
      order_number: paid ? order.order_number : null,
    })
  } catch (_e) {
    return errorResponse('status_check_failed', 500)
  }
})
