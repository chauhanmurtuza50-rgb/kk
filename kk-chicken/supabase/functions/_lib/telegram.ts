// supabase/functions/_lib/telegram.ts
// KK Chicken — Telegram owner-notification channel (business workflow v4).
//
// ROLE: Telegram is THE automatic owner notification channel. When a customer
// places an order, the complete order details (reference, contact, address +
// landmark, every product/weight/quantity, exact total, payment status PENDING,
// exact lat/lng and a clickable Google Maps link) go to the owner's bot
// @KKChickenOrdersBot. A location pin is additionally sent via sendLocation.
//
// SECURITY:
//   - TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID are Edge-Function secrets
//     (`supabase secrets set`) — they are NEVER in frontend code (§4.4).
//   - Nothing here ever changes order/payment state: a Telegram outage can
//     never fail or lose a saved order (all failures are swallowed and
//     reported back to the caller for logging/observability).
//   - No WhatsApp Cloud API dependency is introduced here. Customer support
//     uses plain WhatsApp click-to-chat (wa.me) + tel: links in the UI.
//
// NOTE ON notification_logs: the table's CHECK constraint only allows
// channel='whatsapp' (0001_schema.sql). Recording Telegram attempts there
// would need a schema change (owner approval pending), so attempts are NOT
// persisted for now — the outcome is returned to the caller and logged.

const TELEGRAM_API = 'https://api.telegram.org'
const HTTP_TIMEOUT_MS = 10_000

export interface TelegramConfig {
  botToken: string
  chatId: string
}

/** Read the owner's Telegram configuration; null when not yet configured. */
export function getTelegramConfig(env: { get(key: string): string | undefined }): TelegramConfig | null {
  const botToken = (env.get('TELEGRAM_BOT_TOKEN') ?? '').trim()
  const chatId = (env.get('TELEGRAM_CHAT_ID') ?? '').trim()
  if (!botToken || !chatId) return null
  return { botToken, chatId }
}

export interface TelegramOutcome {
  attempted: boolean
  sent: boolean
  sentLocation: boolean
  error?: string
}

/** Clickable Google Maps link for the stored customer pin. */
export function buildMapsLink(lat: number, lng: number): string {
  return `https://www.google.com/maps?q=${lat},${lng}`
}

function escapeHtml(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export interface TelegramOrderData {
  order_number: string
  customer_name: string
  customer_phone: string
  delivery_address: string
  landmark: string | null
  customer_lat: number | null
  customer_lng: number | null
  subtotal: number
  delivery_fee: number
  total: number
  items: { product_name: string; weight_g: number; price_per_kg: number; line_total: number }[]
}

/** The complete new-order owner message (HTML parse mode). */
export function buildNewOrderMessage(order: TelegramOrderData): string {
  const mapsLink =
    order.customer_lat != null && order.customer_lng != null
      ? buildMapsLink(Number(order.customer_lat), Number(order.customer_lng))
      : null
  const lines: string[] = [
    '🆕 <b>NEW ORDER</b> — KK Chicken',
    `<b>Order ref:</b> ${escapeHtml(order.order_number)}`,
    `<b>Customer:</b> ${escapeHtml(order.customer_name)} · ${escapeHtml(order.customer_phone)}`,
    `<b>Address:</b> ${escapeHtml(order.delivery_address)}`,
  ]
  if (order.landmark) lines.push(`<b>Landmark:</b> ${escapeHtml(order.landmark)}`)
  lines.push('<b>Items:</b>')
  for (const item of order.items) {
    lines.push(
      `  • ${escapeHtml(item.product_name)} — ${item.weight_g} g × ₹${item.price_per_kg}/kg = ₹${item.line_total}`,
    )
  }
  lines.push(
    `<b>Subtotal:</b> ₹${order.subtotal} · <b>Delivery:</b> ₹${order.delivery_fee} · <b>TOTAL:</b> ₹${order.total}`,
  )
  lines.push('<b>Payment status:</b> PENDING (verify in PhonePe, then approve in Admin)')
  if (order.customer_lat != null && order.customer_lng != null) {
    lines.push(
      `<b>Location:</b> ${Number(order.customer_lat)}, ${Number(order.customer_lng)}`,
    )
    if (mapsLink) lines.push(`<a href="${mapsLink}">📍 Open in Google Maps</a>`)
  }
  return lines.join('\n')
}

/** Short confirmation message when the owner approves the payment in admin. */
export function buildPaymentVerifiedMessage(orderNumber: string, total: number): string {
  return [
    '✅ <b>PAYMENT VERIFIED</b> — KK Chicken',
    `<b>Order ref:</b> ${escapeHtml(orderNumber)}`,
    `<b>Amount:</b> ₹${total}`,
    'Marked PAID from the admin panel. The customer can now be told their Order ID.',
  ].join('\n')
}

async function callTelegram(
  config: TelegramConfig,
  method: string,
  payload: Record<string, unknown>,
): Promise<boolean> {
  const res = await fetch(`${TELEGRAM_API}/bot${config.botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  })
  return res.ok
}

/**
 * Send the new-order notification to the owner's bot: one text message with
 * the complete order details, then the location pin via sendLocation.
 * NEVER throws — the saved order never depends on Telegram availability.
 */
export async function notifyOwnerNewOrderTelegram(
  config: TelegramConfig | null,
  order: TelegramOrderData,
  pin: { lat: number; lng: number } | null,
): Promise<TelegramOutcome> {
  if (!config) {
    return { attempted: false, sent: false, sentLocation: false, error: 'telegram_not_configured' }
  }
  const outcome: TelegramOutcome = { attempted: true, sent: false, sentLocation: false }
  try {
    outcome.sent = await callTelegram(config, 'sendMessage', {
      chat_id: config.chatId,
      text: buildNewOrderMessage(order),
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    })
    if (!outcome.sent) outcome.error = 'telegram_send_failed'
    // location pin — best-effort, only if a pin exists
    if (pin) {
      try {
        outcome.sentLocation = await callTelegram(config, 'sendLocation', {
          chat_id: config.chatId,
          latitude: pin.lat,
          longitude: pin.lng,
        })
      } catch {
        outcome.sentLocation = false // pin is optional; text already went out
      }
    }
  } catch (e) {
    outcome.error = e instanceof Error ? e.message : String(e)
  }
  return outcome
}

/** Best-effort "payment verified" confirmation to the owner's own chat. */
export async function notifyOwnerPaymentVerifiedTelegram(
  config: TelegramConfig | null,
  orderNumber: string,
  total: number,
): Promise<TelegramOutcome> {
  if (!config) {
    return { attempted: false, sent: false, sentLocation: false, error: 'telegram_not_configured' }
  }
  try {
    const sent = await callTelegram(config, 'sendMessage', {
      chat_id: config.chatId,
      text: buildPaymentVerifiedMessage(orderNumber, total),
      parse_mode: 'HTML',
    })
    return { attempted: true, sent, sentLocation: false, error: sent ? undefined : 'telegram_send_failed' }
  } catch (e) {
    return { attempted: true, sent: false, sentLocation: false, error: e instanceof Error ? e.message : String(e) }
  }
}
