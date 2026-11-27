// supabase/functions/notify-order-status/index.ts
// KK Chicken — M7 WhatsApp-first workflow: customer status updates.
//
// WHEN TO USE: right AFTER the owner changed an order's fulfilment status in
// the admin panel (confirmed / preparing / out_for_delivery / delivered /
// cancelled — or 'paid' via admin-mark-paid). This function re-reads the
// order's CURRENT status server-side and sends the approved
// `customer_order_status` WhatsApp template to the customer.
//
// SECURITY MODEL (identical to whatsapp-retry / admin-mark-paid):
//   1. admin-only: bearer JWT verified with Supabase Auth + server-side
//      profiles.role check. Customers can never send themselves messages.
//   2. The status text comes from the DB row, NEVER from the request body —
//      the caller cannot send a fabricated status.
//   3. pending_payment orders are refused (status_not_notifiable): the owner
//      must verify payment (admin-mark-paid) before the customer is messaged.
//   4. Exactly-once per (order, template, recipient) via the scoped
//      notification_logs guard — repeated calls collapse to already_sent.
//      Only 'sent' rows block; 'failed' rows are retry-able.
//   5. This function NEVER changes the order row — a WhatsApp failure can
//      neither reverse a status change nor corrupt data (retry safely).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { clientIp, errorResponse, json, preflight, rateLimited } from '../_lib/http.ts'
import { notifyCustomerOfOrderStatus } from '../_lib/notify.ts'
import { getWhatsAppConfig } from '../_lib/whatsapp.ts'

const RATE_LIMIT = 10
const RATE_WINDOW_MS = 60_000

Deno.serve(async (req: Request) => {
  const pre = preflight(req)
  if (pre) return pre

  try {
    if (rateLimited(clientIp(req), RATE_LIMIT, RATE_WINDOW_MS)) {
      return errorResponse('rate_limited', 429)
    }

    // ---- admin-only auth (same pattern as whatsapp-retry) -------------------
    const authorization = req.headers.get('authorization') ?? ''
    const bearerMatch = authorization.match(/^Bearer\s+(.+)$/i)
    if (!bearerMatch) return errorResponse('unauthorized', 401)

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const { data: authData, error: authError } = await admin.auth.getUser(bearerMatch[1])
    if (authError || !authData.user) return errorResponse('unauthorized', 401)

    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('role')
      .eq('id', authData.user.id)
      .maybeSingle()
    if (profileError) return errorResponse('authorization_check_failed', 500)
    if (profile?.role !== 'admin') return errorResponse('forbidden', 403)

    // ---- input validation (order number only — status comes from the DB) ----
    const body = await req.json().catch(() => null)
    const orderNumber = (body as { order_number?: unknown } | null)?.order_number
    if (typeof orderNumber !== 'string' || orderNumber.length < 5 || orderNumber.length > 40) {
      return errorResponse('invalid_order_number', 400)
    }

    const config = getWhatsAppConfig(Deno.env)
    if (!config) return errorResponse('whatsapp_not_configured', 503)

    const { data: order, error: orderError } = await admin
      .from('orders')
      .select('id, order_number, status, payment_status')
      .eq('order_number', orderNumber)
      .maybeSingle()
    if (orderError || !order) return errorResponse('order_not_found', 404)

    if (order.status === 'pending_payment') {
      return errorResponse('status_not_notifiable', 409)
    }

    const outcome = await notifyCustomerOfOrderStatus(admin, config, order.id)

    if (outcome.sent) {
      return json({ ok: true, sent: true, message_id: outcome.messageId })
    }
    if (outcome.attempted) {
      return errorResponse(`whatsapp_send_failed: ${outcome.error}`, 502)
    }
    switch (outcome.skipped) {
      case 'already_sent':
        return json({ ok: true, sent: true, already_sent: true })
      case 'not_configured':
        return errorResponse('whatsapp_not_configured', 503)
      case 'internal_error':
        return errorResponse('notification_failed', 500)
      default:
        // not_verified: invalid customer phone / non-notifiable state
        return errorResponse('status_not_notifiable', 409)
    }
  } catch (_e) {
    return errorResponse('notification_failed', 500)
  }
})
