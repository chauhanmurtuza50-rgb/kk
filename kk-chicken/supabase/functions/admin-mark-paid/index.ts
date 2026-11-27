// supabase/functions/admin-mark-paid/index.ts
// KK Chicken — M7 WhatsApp-first workflow: owner-verified manual payment.
//
// WORKFLOW: the owner contacts the customer on WhatsApp, sends their own
// PhonePe QR, and checks the ACTUAL credited payment inside the PhonePe app
// (payment screenshots are NEVER accepted as evidence). Only then may the
// owner flip the order to paid here.
//
// SECURITY MODEL (identical to whatsapp-retry):
//   1. ONLY a signed-in Supabase user whose profiles.role is 'admin' may call
//      this (bearer JWT verified with Supabase Auth, role read server-side).
//   2. All DB writes run with the service role — the admin frontend keeps its
//      M6 invariant (admin code never writes payment columns; updateOrderStatus
//      still refuses 'paid'). This function IS the controlled payment path.
//   3. ATOMIC conditional UPDATE … WHERE status='pending_payment' AND
//      payment_status='unpaid' — exactly one caller wins the flip; concurrent
//      or repeated calls collapse to an idempotent already_paid response.
//   4. The payments audit row records WHO marked it paid and the owner's
//      attestation note. No screenshot is stored; the optional reference is
//      untrusted free text kept for the audit trail only.
//   5. NO automatic paid path exists anywhere else — customers can never
//      reach this endpoint (no JWT, RLS gives anon no read/write on orders).
//   6. Duplicate approval is impossible: the conditional flip collapses
//      concurrent/repeated calls into an idempotent already_paid response,
//      and the Order ID exists once (unique order_number) — it is revealed
//      to the customer only through this verified flip.
//
// After the flip the owner's own bot chat gets a short "PAYMENT VERIFIED"
// Telegram confirmation (failure-tolerant — payment state never depends on
// Telegram). The customer sees the success state via the payment page's
// status polling (payment-status edge function). No WhatsApp Cloud API is
// used anywhere in this flow.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { clientIp, errorResponse, json, preflight, rateLimited } from '../_lib/http.ts'
import {
  getTelegramConfig,
  notifyOwnerPaymentVerifiedTelegram,
} from '../_lib/telegram.ts'

const RATE_LIMIT = 10
const RATE_WINDOW_MS = 60_000

export function isValidOrderNumber(v: unknown): v is string {
  return typeof v === 'string' && v.length >= 5 && v.length <= 40
}

/** optional owner note (why/how the payment was verified) — untrusted text */
export function sanitizeNote(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const trimmed = v.trim()
  if (!trimmed) return null
  return trimmed.slice(0, 200)
}

/** optional untrusted payment reference (e.g. UTR) — audit display only */
export function sanitizeReference(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const trimmed = v.trim()
  if (!trimmed || trimmed.length > 40) return null
  return trimmed
}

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

    // ---- input validation ---------------------------------------------------
    const body = await req.json().catch(() => null)
    const b = (body ?? {}) as Record<string, unknown>
    const orderNumber = b.order_number
    if (!isValidOrderNumber(orderNumber)) return errorResponse('invalid_order_number', 400)
    const note = sanitizeNote(b.note)
    const reference = sanitizeReference(b.payment_reference)

    // ---- locate the order ---------------------------------------------------
    const { data: order, error: orderError } = await admin
      .from('orders')
      .select('id, order_number, status, payment_status, total')
      .eq('order_number', orderNumber)
      .maybeSingle()
    if (orderError || !order) return errorResponse('order_not_found', 404)

    // ---- idempotency / state gate ------------------------------------------
    if (order.status === 'paid' && order.payment_status === 'paid') {
      return json({ ok: true, order_number: order.order_number, already_paid: true })
    }
    if (order.status !== 'pending_payment' || order.payment_status !== 'unpaid') {
      return errorResponse('order_not_payable', 409)
    }

    // ---- ATOMIC conditional flip — exactly one caller wins ------------------
    const { data: updated, error: updateError } = await admin
      .from('orders')
      .update({ status: 'paid', payment_status: 'paid' })
      .eq('id', order.id)
      .eq('status', 'pending_payment')
      .eq('payment_status', 'unpaid')
      .select('id')
    if (updateError) return errorResponse('mark_paid_failed', 500)
    if (!updated || updated.length !== 1) {
      // lost the race (another admin / concurrent action) — refuse, never overwrite
      return errorResponse('order_not_payable', 409)
    }

    // ---- audit row: who verified, owner's attestation -----------------------
    await admin.from('payments').insert({
      order_id: order.id,
      amount: Number(order.total),
      currency: 'INR',
      status: 'manual_owner_confirmed',
      method: 'manual_upi',
      error_description: note,
      raw_event: {
        verification: 'manual_owner_attestation_phonepe',
        marked_by: authData.user.id,
        note: note,
        reference: reference,
      },
    })

    // ---- owner Telegram confirmation (failure-tolerant) ---------------------
    // Best-effort "payment verified" ping to the owner's bot chat. The paid
    // state is already committed above, so a Telegram failure changes nothing.
    const telegram = await notifyOwnerPaymentVerifiedTelegram(
      getTelegramConfig(Deno.env),
      order.order_number,
      Number(order.total),
    )
    if (!telegram.sent) {
      console.error(
        `telegram verify-notify failed for order ${order.order_number}:`,
        telegram.error ?? 'unknown',
      )
    }

    return json({
      ok: true,
      order_number: order.order_number,
      status: 'paid',
      payment_status: 'paid',
      already_paid: false,
    })
  } catch (_e) {
    return errorResponse('mark_paid_failed', 500)
  }
})
