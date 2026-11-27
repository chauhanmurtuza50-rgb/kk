/**
 * Telegram owner-notification flow pure-logic tests — run with:
 *   npx tsx scripts/test-telegram-flow.ts
 *
 * Tests the EXACT server code of the manual PhonePe QR workflow
 * (supabase/functions/_lib/telegram.ts):
 *   - the new-order owner message content (order ref, contact, address,
 *     landmark, every item/weight/qty, total, PENDING status, lat/lng,
 *     clickable Google Maps link)
 *   - failure tolerance (Telegram outage never throws, never affects orders)
 *   - payment-verified confirmation message
 *   - config gating (missing secrets → no attempt)
 *
 * NO network calls, NO credentials, NO database: api.telegram.org is exercised
 * through an injected mock fetch — but the module calls fetch directly, so we
 * stub globalThis.fetch. Nothing real is ever contacted.
 */
import {
  buildMapsLink,
  buildNewOrderMessage,
  buildPaymentVerifiedMessage,
  getTelegramConfig,
  notifyOwnerNewOrderTelegram,
  notifyOwnerPaymentVerifiedTelegram,
  type TelegramConfig,
  type TelegramOrderData,
} from '../supabase/functions/_lib/telegram.ts'

let passed = 0
let failed = 0
function check(name: string, cond: boolean, extra = '') {
  if (cond) {
    passed++
    console.log(`  PASS  ${name}`)
  } else {
    failed++
    console.log(`  FAIL  ${name} ${extra}`)
  }
}

const CONFIG: TelegramConfig = { botToken: 'test_token_never_real', chatId: '9048792053' }

const ORDER: TelegramOrderData = {
  order_number: 'KK-261127-X7QD',
  customer_name: 'Arif Shaikh',
  customer_phone: '9876543210',
  delivery_address: 'House 12, Ganesh Nagar, Bhiwandi, Thane 421302',
  landmark: 'Near Nizampura Masjid',
  customer_lat: 19.297247,
  customer_lng: 73.063501,
  subtotal: 600,
  delivery_fee: 40,
  total: 640,
  items: [
    { product_name: 'Boneless Chicken Leg', weight_g: 1000, price_per_kg: 290, line_total: 290 },
    { product_name: 'Boneless Chicken Breast', weight_g: 1000, price_per_kg: 310, line_total: 310 },
  ],
}

// ---------------------------------------------------------------------------
// 1. maps link construction
// ---------------------------------------------------------------------------
console.log('\n— Google Maps link —')
const link = buildMapsLink(19.297247, 73.063501)
check('maps link matches required format', link === 'https://www.google.com/maps?q=19.297247,73.063501', link)

// ---------------------------------------------------------------------------
// 2. new-order message content
// ---------------------------------------------------------------------------
console.log('\n— new-order owner message —')
const msg = buildNewOrderMessage(ORDER)
check('contains order reference', msg.includes('KK-261127-X7QD'))
check('contains customer name and phone', msg.includes('Arif Shaikh') && msg.includes('9876543210'))
check('contains full delivery address', msg.includes('Ganesh Nagar, Bhiwandi'))
check('contains landmark', msg.includes('Near Nizampura Masjid'))
check('contains every product with weight and qty', msg.includes('Boneless Chicken Leg — 1000 g') && msg.includes('Boneless Chicken Breast — 1000 g'))
check('contains per-line totals', msg.includes('₹290') && msg.includes('₹310'))
check('contains subtotal, delivery and total', msg.includes('₹600') && msg.includes('₹40') && msg.includes('TOTAL:</b> ₹640'))
check('marks payment PENDING', msg.toUpperCase().includes('PENDING'))
check('contains exact lat/lng', msg.includes('19.297247') && msg.includes('73.063501'))
check('contains clickable maps link', msg.includes('https://www.google.com/maps?q=19.297247,73.063501'))
check('HTML-escapes customer text', buildNewOrderMessage({ ...ORDER, customer_name: 'A<b>x' }).includes('A&lt;b&gt;x'))

// ---------------------------------------------------------------------------
// 3. successful send (mock fetch) — text + location pin
// ---------------------------------------------------------------------------
console.log('\n— successful send —')
const calls: { url: string; body: Record<string, unknown> }[] = []
const realFetch = globalThis.fetch
globalThis.fetch = (async (input: string | URL | RequestInfo, init?: RequestInit) => {
  calls.push({ url: String(input), body: JSON.parse(String(init?.body ?? '{}')) })
  return new Response(JSON.stringify({ ok: true }), { status: 200 })
}) as typeof fetch
{
  const outcome = await notifyOwnerNewOrderTelegram(CONFIG, ORDER, { lat: 19.297247, lng: 73.063501 })
  check('outcome.sent === true', outcome.sent === true)
  check('outcome.sentLocation === true', outcome.sentLocation === true)
  check('first call is sendMessage', calls[0]?.url.includes('/sendMessage') === true)
  check('second call is sendLocation', calls[1]?.url.includes('/sendLocation') === true)
  check('sendLocation carries lat/lng', calls[1]?.body.latitude === 19.297247 && calls[1]?.body.longitude === 73.063501)
  check('chat id used', calls[0]?.body.chat_id === '9048792053')
}
globalThis.fetch = realFetch

// ---------------------------------------------------------------------------
// 4. failure tolerance — Telegram outage must never throw / lose the order
// ---------------------------------------------------------------------------
console.log('\n— failure tolerance —')
{
  globalThis.fetch = (async () => {
    throw new Error('network down')
  }) as typeof fetch
  const outcome = await notifyOwnerNewOrderTelegram(CONFIG, ORDER, { lat: 19.297247, lng: 73.063501 })
  check('no throw on total outage; sent=false', outcome.sent === false && !!outcome.error)
  const vOutcome = await notifyOwnerPaymentVerifiedTelegram(CONFIG, ORDER.order_number, 640)
  check('verify notify also never throws', vOutcome.sent === false && !!outcome.error)
  globalThis.fetch = realFetch
}
{
  // HTTP 500 from Telegram
  globalThis.fetch = (async () => new Response('{}', { status: 500 })) as typeof fetch
  const outcome = await notifyOwnerNewOrderTelegram(CONFIG, ORDER, null)
  check('HTTP error handled gracefully', outcome.sent === false && outcome.error === 'telegram_send_failed')
  check('no location attempted without pin', outcome.sentLocation === false)
  globalThis.fetch = realFetch
}
{
  // unconfigured secrets → no attempt at all
  const outcome = await notifyOwnerNewOrderTelegram(null, ORDER, null)
  check('missing config → not attempted', outcome.attempted === false && outcome.sent === false)
}

// ---------------------------------------------------------------------------
// 5. payment-verified confirmation message
// ---------------------------------------------------------------------------
console.log('\n— payment verified message —')
const vmsg = buildPaymentVerifiedMessage('KK-261127-X7QD', 640)
check('contains order ref and amount', vmsg.includes('KK-261127-X7QD') && vmsg.includes('₹640'))
check('says verified', vmsg.toUpperCase().includes('VERIFIED'))

// ---------------------------------------------------------------------------
// 6. config parsing
// ---------------------------------------------------------------------------
console.log('\n— config parsing —')
{
  const env = { get: (k: string) => ({ TELEGRAM_BOT_TOKEN: 'tok', TELEGRAM_CHAT_ID: '9048792053' })[k] }
  const cfg = getTelegramConfig(env as unknown as { get(k: string): string | undefined })
  check('config read from env', cfg?.botToken === 'tok' && cfg?.chatId === '9048792053')
  const empty = getTelegramConfig({ get: () => undefined })
  check('missing secrets → null config', empty === null)
}

console.log(`\n=== Telegram flow: ${passed} passed, ${failed} failed ===`)
if (failed > 0) process.exit(1)
