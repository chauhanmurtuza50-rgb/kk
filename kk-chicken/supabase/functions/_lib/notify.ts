/**
 * KK Chicken — owner WhatsApp notification orchestration (M5).
 *
 * DUPLICATE-NOTIFICATION PROTECTION (requirement 4) — three DB-backed layers,
 * no in-memory flags:
 *
 *  1. STRUCTURAL (the strongest): edge functions call
 *     notifyOwnerOfVerifiedPayment() ONLY from the branch where the M4
 *     ATOMIC conditional UPDATE flipped `orders` from 'pending_payment' to
 *     'paid'. Postgres row locking guarantees exactly ONE caller wins that
 *     flip — concurrent verify-payment + webhook (and duplicate webhooks)
 *     collapse to a single notification attempt. This is database-backed
 *     idempotency (the orders row itself is the lock).
 *
 *  2. PURE STATE GATE: decideOwnerNotification() re-checks the ORDER ROW
 *     (status='paid' + payment_status='paid' + razorpay_payment_id present)
 *     before anything is sent. Pending / failed / cancelled / unverified
 *     states can never notify, even if a future refactor misplaces the call.
 *
 *  3. LOG GUARD: notification_logs is checked for an existing 'sent'
 *     WhatsApp row for the order; a 'sent' row is inserted ONLY after Meta
 *     confirms acceptance (message id). Repeated verifications, duplicate
 *     webhooks and retries all pass through this check.
 *
 * Failure handling: WhatsApp failures are recorded as notification_logs
 * rows with status 'failed' (never 'sent' — Meta acceptance is required
 * first) and NEVER propagate as errors: a WhatsApp outage can neither
 * reverse a successful payment nor break the verify/webhook responses.
 *
 * Retry: supabase/functions/whatsapp-retry re-runs this helper for a PAID
 * order; the log guard prevents duplicates.
 *
 * SCHEMA NOTE: notification_logs has NO unique constraint and its status
 * CHECK only allows 'sent'|'failed', so a pre-send 'pending' claim row is
 * impossible on the current schema. The exactly-once guarantee above does
 * not need one; an OPTIONAL hardening migration (partial unique index +
 * 'pending' claim status) is PROPOSED in docs/proposed/ and NOT applied.
 */

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  buildOwnerTemplateParams,
  OWNER_ORDER_PAID_TEMPLATE,
  sendWhatsAppTemplate,
  type OwnerNotificationData,
  type WhatsAppConfig,
} from './whatsapp.ts'

// ---------------------------------------------------------------------------
// PURE state gate — the ONLY order state from which a notification may be sent
// ---------------------------------------------------------------------------
export type NotifyDecision = { notify: true } | { notify: false; reason: string }

export interface OrderVerifiedState {
  status: string
  payment_status: string
  razorpay_payment_id: string | null
}

export function decideOwnerNotification(order: OrderVerifiedState): NotifyDecision {
  if (
    order.status === 'paid' &&
    order.payment_status === 'paid' &&
    Boolean(order.razorpay_payment_id)
  ) {
    return { notify: true }
  }
  return { notify: false, reason: 'payment_not_verified' }
}

// ---------------------------------------------------------------------------
// PURE log-guard decision (notification_logs rows for this order)
// ---------------------------------------------------------------------------
export function shouldAttemptNotification(
  rows: { status: string | null }[],
): boolean {
  return !rows.some((r) => r.status === 'sent')
}

// ---------------------------------------------------------------------------
// Orchestration — used by verify-payment, razorpay-webhook and whatsapp-retry
// ---------------------------------------------------------------------------
export type OwnerNotificationOutcome =
  | { attempted: true; sent: true; messageId: string }
  | { attempted: true; sent: false; error: string }
  | {
      attempted: false
      sent: false
      skipped: 'not_verified' | 'already_sent' | 'not_configured' | 'internal_error'
    }

export async function notifyOwnerOfVerifiedPayment(
  admin: SupabaseClient,
  config: WhatsAppConfig | null,
  orderId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<OwnerNotificationOutcome> {
  try {
    // ---- re-read the FULL order (the caller passes only the id) -----------
    const { data: order } = await admin
      .from('orders')
      .select(
        'id, order_number, customer_name, customer_phone, delivery_address, subtotal, delivery_fee, total, delivery_date, status, payment_status, razorpay_payment_id, delivery_slots(label)',
      )
      .eq('id', orderId)
      .maybeSingle()
    if (!order) {
      return { attempted: false, sent: false, skipped: 'not_verified' }
    }

    // ---- LAYER 2: pure verified-payment gate ------------------------------
    const decision = decideOwnerNotification({
      status: order.status,
      payment_status: order.payment_status,
      razorpay_payment_id: order.razorpay_payment_id,
    })
    if (!decision.notify) {
      return { attempted: false, sent: false, skipped: 'not_verified' }
    }

    // ---- LAYER 3: log guard — at most one 'sent' row per order -------------
    const { data: existingLogs } = await admin
      .from('notification_logs')
      .select('id, status')
      .eq('order_id', orderId)
      .eq('channel', 'whatsapp')
    if (!shouldAttemptNotification(existingLogs ?? [])) {
      return { attempted: false, sent: false, skipped: 'already_sent' }
    }

    const paymentId = String(order.razorpay_payment_id)
    const data: OwnerNotificationData = {
      orderNumber: String(order.order_number),
      customerName: String(order.customer_name),
      customerPhone: String(order.customer_phone),
      deliveryAddress: String(order.delivery_address),
      items: [], // filled below from order_items
      subtotal: Number(order.subtotal),
      deliveryFee: Number(order.delivery_fee),
      totalPaid: Number(order.total),
      deliveryDate: String(order.delivery_date),
      slotLabel: String((order as Record<string, unknown>).delivery_slots != null
        ? ((order as Record<string, { label: string }>).delivery_slots.label ?? '')
        : ''),
      razorpayPaymentId: paymentId,
    }

    // ---- order_items snapshots (product names + weights, § requirement 3) --
    const { data: itemRows } = await admin
      .from('order_items')
      .select('product_name, weight_g')
      .eq('order_id', orderId)
    data.items = (itemRows ?? []).map((r) => ({
      name: String(r.product_name),
      weightG: Number(r.weight_g),
    }))

    // ---- missing configuration: record for the retry queue, send nothing ---
    if (!config) {
      await admin.from('notification_logs').insert({
        order_id: orderId,
        channel: 'whatsapp',
        recipient: null,
        template_name: OWNER_ORDER_PAID_TEMPLATE,
        status: 'failed',
        error_message: 'whatsapp_not_configured',
        payload: { order_number: data.orderNumber, razorpay_payment_id: paymentId },
      })
      return { attempted: false, sent: false, skipped: 'not_configured' }
    }

    // ---- send through the official Cloud API (approved template) -----------
    const result = await sendWhatsAppTemplate(
      config,
      config.ownerPhone,
      config.templateName ?? OWNER_ORDER_PAID_TEMPLATE,
      config.templateLanguage ?? 'en',
      buildOwnerTemplateParams(data),
      fetchImpl,
    )

    if (result.ok) {
      // 'sent' is recorded ONLY after Meta confirmed acceptance (message id)
      await admin.from('notification_logs').insert({
        order_id: orderId,
        channel: 'whatsapp',
        recipient: config.ownerPhone,
        template_name: config.templateName ?? OWNER_ORDER_PAID_TEMPLATE,
        status: 'sent',
        error_message: null,
        payload: {
          message_id: result.messageId,
          message_status: result.status,
          order_number: data.orderNumber,
          razorpay_payment_id: paymentId,
        },
      })
      return { attempted: true, sent: true, messageId: result.messageId }
    }

    // failure — honest audit row; the payment stays PAID either way
    await admin.from('notification_logs').insert({
      order_id: orderId,
      channel: 'whatsapp',
      recipient: config.ownerPhone,
      template_name: config.templateName ?? OWNER_ORDER_PAID_TEMPLATE,
      status: 'failed',
      error_message: result.error,
      payload: {
        order_number: data.orderNumber,
        razorpay_payment_id: paymentId,
      },
    })
    return { attempted: true, sent: false, error: result.error }
  } catch (e) {
    // last-resort guard: notification problems must NEVER break the
    // payment flow (verify-payment / webhook keep their success responses)
    console.error(
      'owner notification error (payment unaffected):',
      e instanceof Error ? e.message : String(e),
    )
    return { attempted: false, sent: false, skipped: 'internal_error' }
  }
}
