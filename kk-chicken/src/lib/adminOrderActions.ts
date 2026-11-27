/**
 * M7 — Admin actions for the WhatsApp-first manual payment workflow.
 *
 * Both actions call ADMIN-ONLY edge functions with the signed-in admin's own
 * JWT (supabase.functions.invoke attaches the session Authorization header).
 * Authorization is enforced SERVER-SIDE (bearer JWT + profiles.role check) —
 * hiding these actions in the UI is convenience, not security.
 *
 *  - markOrderPaymentReceived → admin-mark-paid
 *    The ONLY controlled path that may set an order to paid/paid. The admin
 *    must have verified the actual credited payment in the PhonePe app first
 *    (screenshots are never evidence). Server-side: atomic conditional UPDATE
 *    (pending_payment+unpaid → paid+paid), payments audit row, customer
 *    "Payment received" WhatsApp.
 *
 *  - sendCustomerStatusWhatsApp → notify-order-status
 *    Sends the customer the current order status via the approved template.
 *    The status text is read server-side from the order row — the client
 *    cannot send a fabricated status. Idempotent per (order, status):
 *    repeated calls collapse to already_sent; failed sends are retry-able.
 *
 * Invariants kept (M6): updateOrderStatus still refuses 'paid'; admin code
 * never writes payment columns directly — these wrappers only invoke edge
 * functions that own the payment state.
 */

import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient'

export type AdminActionResult =
  | {
      ok: true
      /** admin-mark-paid: true when the order was ALREADY paid (idempotent replay) */
      alreadyPaid?: boolean
      /** notify-order-status: true when the WhatsApp message was already sent before */
      alreadySent?: boolean
      messageId?: string
    }
  | { ok: false; error: string }

function friendlyError(raw: string | undefined, fallback: string): string {
  const msg = raw ?? ''
  if (msg.includes('unauthorized') || msg.includes('forbidden')) {
    return 'You are not authorized to perform this action with your current account.'
  }
  if (msg.includes('order_not_found')) return 'Order not found (or your account cannot view it).'
  if (msg.includes('invalid_order_number')) return 'This order number is not valid.'
  if (msg.includes('order_not_payable')) {
    return 'This order can no longer be marked paid — reload it and check its current status.'
  }
  if (msg.includes('status_not_notifiable')) {
    return 'This order has no customer-facing status update yet (payment is still unverified).'
  }
  if (msg.includes('whatsapp_not_configured')) {
    return 'WhatsApp is not configured yet — set the WhatsApp secrets and try again.'
  }
  if (msg.includes('whatsapp_send_failed')) {
    return 'The WhatsApp message could not be sent — you can retry it.'
  }
  if (msg.includes('Failed to fetch') || msg.includes('network')) {
    return 'Network problem — please check your connection and try again.'
  }
  return fallback
}

/**
 * Mark an order as payment received (owner verified the payment in PhonePe).
 * Requires the order to still be pending_payment/unpaid; idempotent for an
 * already-paid order.
 */
export async function markOrderPaymentReceived(
  orderNumber: string,
  note: string,
  paymentReference?: string,
): Promise<AdminActionResult> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  const { data, error } = await supabase.functions.invoke('admin-mark-paid', {
    body: {
      order_number: orderNumber,
      note: note.trim() || undefined,
      payment_reference: paymentReference?.trim() || undefined,
    },
  })
  if (error) {
    return { ok: false, error: friendlyError(error.message, 'Could not mark the payment as received.') }
  }
  const res = data as { ok?: boolean; already_paid?: boolean }
  return { ok: true, alreadyPaid: res?.already_paid === true }
}

/**
 * Send the customer a WhatsApp status update for the order's CURRENT status.
 * Safe to retry after a failure; a repeated send for the same status is a
 * no-op (already_sent).
 */
export async function sendCustomerStatusWhatsApp(orderNumber: string): Promise<AdminActionResult> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  const { data, error } = await supabase.functions.invoke('notify-order-status', {
    body: { order_number: orderNumber },
  })
  if (error) {
    return { ok: false, error: friendlyError(error.message, 'Could not send the WhatsApp status update.') }
  }
  const res = data as { ok?: boolean; already_sent?: boolean; message_id?: string }
  return {
    ok: true,
    alreadySent: res?.already_sent === true,
    messageId: typeof res?.message_id === 'string' ? res.message_id : undefined,
  }
}
