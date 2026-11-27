/**
 * KK Chicken — ONE-SHOT REAL Telegram connectivity test (owner-authorized).
 *
 * PURPOSE: send a single, clearly-marked TEST message (NOT a fake customer
 * order) to the owner's bot @KKChickenOrdersBot so the owner can confirm the
 * real delivery actually arrives on their Telegram.
 *
 * HOW IT WORKS:
 *   1. The OWNER (only) pastes the EXISTING bot token from the Supabase
 *      secrets into a local-only file:  supabase/functions/.env.test.local
 *        TELEGRAM_BOT_TOKEN=123456:AA...      (the value already saved on Supabase)
 *        TELEGRAM_CHAT_ID=9048792053          (optional — defaults to the saved chat)
 *      The file is gitignored (pattern .env.*.local) and never leaves this
 *      machine. The script NEVER prints the token and NEVER writes it anywhere.
 *   2. It calls Telegram's getMe → sendMessage → sendLocation using the SAME
 *      message-building code the deployed edge functions use
 *      (supabase/functions/_lib/telegram.ts) — so what the owner receives is
 *      exactly what a real order notification looks like, clearly tagged TEST.
 *
 * SAFETY:
 *   - No database access, no deployment, no production change, no fake order.
 *   - Token is read ONLY from the local env file; it is not logged, echoed,
 *     or stored anywhere else.
 *   - Run with:  npx tsx scripts/send-telegram-test.mts
 */

import { readFileSync, existsSync } from 'node:fs'
import {
  buildMapsLink,
  buildNewOrderMessage,
  buildPaymentVerifiedMessage,
  type TelegramOrderData,
} from '../supabase/functions/_lib/telegram.ts'

const ENV_FILE = new URL('../supabase/functions/.env.test.local', import.meta.url)

function loadLocalEnv(): Record<string, string> {
  if (!existsSync(ENV_FILE)) {
    console.error(
      'MISSING: supabase/functions/.env.test.local\n' +
        'Create it (locally, gitignored) with the token ALREADY saved in your\n' +
        'Supabase secrets — do not change any secret, this copy is local-only:\n' +
        '  TELEGRAM_BOT_TOKEN=<the existing value>\n' +
        '  TELEGRAM_CHAT_ID=9048792053\n',
    )
    process.exit(2)
  }
  const out: Record<string, string> = {}
  for (const line of readFileSync(ENV_FILE, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.+?)\s*$/)
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return out
}

async function callTelegram(token: string, method: string, payload: Record<string, unknown>) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  })
  const body = (await res.json().catch(() => null)) as
    | { ok: boolean; result?: unknown; description?: string }
    | null
  return { httpOk: res.ok, body }
}

async function main() {
  const env = loadLocalEnv()
  const token = (env.TELEGRAM_BOT_TOKEN ?? '').trim()
  const chatId = (env.TELEGRAM_CHAT_ID ?? '9048792053').trim()
  if (!token) {
    console.error('TELEGRAM_BOT_TOKEN is empty in .env.test.local — nothing sent.')
    process.exit(2)
  }

  console.log('— KK Chicken REAL Telegram connectivity test —')
  console.log(`chat_id: ${chatId} (never prints the token)`)

  // 1. getMe — verifies the token is valid, without leaking it
  const me = await callTelegram(token, 'getMe', {})
  if (!me.body?.ok) {
    console.error(`getMe FAILED: ${me.body?.description ?? 'unknown error'}`)
    process.exit(1)
  }
  const bot = me.body.result as { username?: string }
  console.log(`getMe OK — bot identity: @${bot.username}`)

  // 2. sendMessage — a clearly-marked TEST message using the REAL production
  //    message format (sample data is obviously synthetic, tagged TEST).
  const sample: TelegramOrderData = {
    order_number: 'TEST-CONNECTIVITY (not a real order)',
    customer_name: 'Telegram Test',
    customer_phone: '0000000000',
    delivery_address: 'Local connectivity test from the dev sandbox',
    landmark: 'no landmark (test)',
    customer_lat: 19.2967,
    customer_lng: 73.0666, // Bhiwandi
    subtotal: 0,
    delivery_fee: 0,
    total: 0,
    items: [{ product_name: 'NO PRODUCT — connectivity test only', weight_g: 0, price_per_kg: 0, line_total: 0 }],
  }
  const testText =
    '<b>🔔 TELEGRAM CONNECTIVITY TEST</b> — KK Chicken\n\n' +
    'This is the ONE authorized test message (no customer order was created).\n' +
    'Below is how a REAL new-order notification will look:\n\n---\n' +
    buildNewOrderMessage(sample) +
    '\n---\n\n' +
    buildPaymentVerifiedMessage('TEST-CONNECTIVITY', 0)

  const sent = await callTelegram(token, 'sendMessage', {
    chat_id: chatId,
    text: testText,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  })
  const messageOk = sent.body?.ok === true
  console.log(`sendMessage: ${messageOk ? 'DELIVERED ✓' : `FAILED — ${sent.body?.description ?? 'unknown'}`}`)

  // 3. sendLocation — the same best-effort pin the order flow sends
  const loc = await callTelegram(token, 'sendLocation', {
    chat_id: chatId,
    latitude: 19.2967,
    longitude: 73.0666,
  })
  const locOk = loc.body?.ok === true
  console.log(`sendLocation: ${locOk ? 'DELIVERED ✓' : `FAILED — ${loc.body?.description ?? 'unknown'}`}`)
  console.log(`maps link format used: ${buildMapsLink(19.2967, 73.0666)}`)

  if (messageOk) {
    console.log('\nRESULT: a REAL test message reached your Telegram chat.')
    console.log('Open Telegram and confirm you received it from @KKChickenOrdersBot.')
  } else {
    process.exitCode = 1
  }
}

await main()
