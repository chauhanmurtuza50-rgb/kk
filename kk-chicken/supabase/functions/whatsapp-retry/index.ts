// supabase/functions/whatsapp-retry/index.ts
// KK Chicken — M5: safe manual retry for a failed owner WhatsApp notification.
//
// WHEN TO USE: an order is PAID but its notification attempt was recorded as
// 'failed' in notification_logs (WhatsApp outage, timeout, missing config at
// payment time). Calling this function for that order retries the send ONCE.
//
// DUPLICATE SAFETY (same three layers as the automatic path):
//   1. the order must be VERIFIED PAID (pure state gate — pending/failed/
//      cancelled orders are refused and never notified);
//   2. notification_logs is checked first: an existing 'sent' row for the
//      order short-circuits the call with already_sent (no duplicate message);
//   3. the 'sent' row is written ONLY after Meta confirms acceptance.
//   4. ONLY a signed-in Supabase user whose profiles.role is 'admin' may retry.
// NOTE: two truly simultaneous manual retries could still double-send —
// the OPTIONAL hardening in docs/proposed/ (partial unique index + claim row)
// closes that last window once approved. In practice the retry is invoked
// manually and rate-limited (3/min/IP).
//
// No deployment (implementation only). No real credentials configured.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { clientIp, errorResponse, json, preflight, rateLimited } from '../_lib/http.ts'
import { notifyOwnerOfVerifiedPayment } from '../_lib/notify.ts'
import { getWhatsAppConfig } from '../_lib/whatsapp.ts'

const RETRY_RATE_LIMIT = 3
const RETRY_RATE_WINDOW_MS = 60_000

Deno.serve(async (req: Request) => {
  const pre = preflight(req)
  if (pre) return pre

  try {
    if (rateLimited(clientIp(req), RETRY_RATE_LIMIT, RETRY_RATE_WINDOW_MS)) {
      return errorResponse('rate_limited', 429)
    }

    // Admin-only endpoint: never trust the caller-supplied order number alone.
    // Validate the bearer JWT with Supabase Auth, then check the server-side
    // profile role. A staff account is deliberately not sufficient.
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

    const config = getWhatsAppConfig(Deno.env)
    if (!config) return errorResponse('whatsapp_not_configured', 503)

    const body = await req.json().catch(() => null)
    const orderNumber = (body as { order_number?: unknown } | null)?.order_number
    if (typeof orderNumber !== 'string' || orderNumber.length < 5 || orderNumber.length > 40) {
      return errorResponse('invalid_order_number', 400)
    }

    const { data: order, error: orderError } = await admin
      .from('orders')
      .select('id, order_number, status, payment_status, razorpay_payment_id')
      .eq('order_number', orderNumber)
      .maybeSingle()
    if (orderError || !order) return errorResponse('order_not_found', 404)

    const outcome = await notifyOwnerOfVerifiedPayment(admin, config, order.id)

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
        return errorResponse('retry_failed', 500)
      default:
        // not_verified: order is not in the verified-paid state
        return errorResponse('payment_not_verified', 409)
    }
  } catch (_e) {
    return errorResponse('retry_failed', 500)
  }
})
