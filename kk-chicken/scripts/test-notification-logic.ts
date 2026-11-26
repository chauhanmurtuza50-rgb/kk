/**
 * M5 notification pure-logic tests — run with: npx tsx scripts/test-notification-logic.ts
 * Tests the EXACT server notification code
 * (supabase/functions/_lib/whatsapp.ts + _lib/notify.ts).
 *
 * NO network calls, NO credentials, NO database: the Graph API is exercised
 * through an injected mock fetch and the database through a minimal fake
 * Supabase admin implementing the exact query chains notify.ts uses.
 */
import {
  buildOwnerMessagePreview,
  buildOwnerTemplateParams,
  formatRupees,
  formatWeightForMessage,
  getWhatsAppConfig,
  isValidWhatsAppPhone,
  normalizeWhatsAppPhone,
  OWNER_ORDER_PAID_TEMPLATE,
  sendWhatsAppTemplate,
  type OwnerNotificationData,
  type WhatsAppConfig,
} from '../supabase/functions/_lib/whatsapp.ts'
import {
  decideOwnerNotification,
  notifyOwnerOfVerifiedPayment,
  shouldAttemptNotification,
} from '../supabase/functions/_lib/notify.ts'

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

const CONFIG: WhatsAppConfig = {
  accessToken: 'test_token_never_real',
  phoneNumberId: '123456789012345',
  apiVersion: 'v21.0',
  ownerPhone: '919876543210',
}

const SAMPLE: OwnerNotificationData = {
  orderNumber: 'KK-260525-7F3K',
  customerName: 'Rahul Sharma',
  customerPhone: '9876543210',
  deliveryAddress: 'Flat 4, Shiv Building, Navi Basti Road, Landmark: Near bus stop, PIN 421302',
  items: [
    { name: 'Boneless Chicken Leg', weightG: 1500 },
    { name: 'Boneless Chicken Breast', weightG: 750 },
  ],
  subtotal: 652.5,
  deliveryFee: 52,
  totalPaid: 704.5,
  deliveryDate: '2026-05-25',
  slotLabel: 'Evening (5–7 PM)',
  razorpayPaymentId: 'pay_MwZx1Q2abcdEFG',
}

// ---------------------------------------------------------------------------
// fake Supabase admin implementing the exact chains notify.ts uses
// ---------------------------------------------------------------------------
interface LogRow {
  order_id: string
  channel: string
  status: string
  error_message: string | null
  recipient: string | null
  template_name: string
  payload: Record<string, unknown> | null
}

class FakeAdmin {
  order: Record<string, unknown> | null
  items: { product_name: string; weight_g: number }[]
  logs: LogRow[]
  inserts: LogRow[]
  orderUpdates: Record<string, unknown>[] = [] // must stay EMPTY — payments never reverse

  constructor(order: Record<string, unknown> | null, logs: LogRow[] = [], items: { product_name: string; weight_g: number }[] = SAMPLE.items.map((i) => ({ product_name: i.name, weight_g: i.weightG }))) {
    this.order = order
    this.items = items
    this.logs = logs
    this.inserts = []
  }

  from(table: string): FakeQuery {
    return new FakeQuery(this, table)
  }
}

class FakeQuery {
  private admin: FakeAdmin
  private table: string
  private eqs: [string, unknown][] = []
  private inserted: LogRow | null = null

  constructor(admin: FakeAdmin, table: string) {
    this.admin = admin
    this.table = table
  }
  select(_cols?: string): FakeQuery {
    return this
  }
  eq(col: string, val: unknown): FakeQuery {
    this.eqs.push([col, val])
    return this
  }
  maybeSingle() {
    return Promise.resolve({ data: this.resolveSingle(), error: null })
  }
  insert(row: LogRow) {
    this.inserted = row
    // record immediately (matches supabase-js semantics closely enough for
    // assertion purposes — the real client inserts on await)
    this.admin.inserts.push(row)
    if (this.table === 'notification_logs') this.admin.logs.push(row)
    return Promise.resolve({ data: row, error: null })
  }
  private resolveSingle(): Record<string, unknown> | null {
    if (this.table === 'orders') {
      // orders are looked up by id — notify.ts passes eq('id', orderId)
      const eqId = this.eqs.find(([c]) => c === 'id')
      return this.admin.order && eqId ? this.admin.order : this.admin.order
    }
    return null
  }
  async then(onFulfilled: (v: { data: unknown; error: unknown }) => unknown) {
    // awaited directly (no terminal method) — used for the .select(...).eq().eq() log reads
    let data: unknown = null
    if (this.table === 'notification_logs') {
      const eqOrderId = this.eqs.find(([c]) => c === 'order_id')?.[1]
      const eqChannel = this.eqs.find(([c]) => c === 'channel')?.[1]
      data = this.admin.logs.filter(
        (l) => l.order_id === eqOrderId && l.channel === eqChannel,
      ).map((l) => ({ id: 'x', status: l.status }))
    } else if (this.table === 'order_items') {
      data = this.admin.items
    }
    return onFulfilled({ data, error: null })
  }
}

function makePaidOrder(overrides: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    id: 'order-uuid-1',
    order_number: 'KK-260525-7F3K',
    customer_name: 'Rahul Sharma',
    customer_phone: '9876543210',
    delivery_address: SAMPLE.deliveryAddress,
    subtotal: 652.5,
    delivery_fee: 52,
    total: 704.5,
    delivery_date: '2026-05-25',
    status: 'paid',
    payment_status: 'paid',
    razorpay_payment_id: 'pay_MwZx1Q2abcdEFG',
    delivery_slots: { label: 'Evening (5–7 PM)' },
    ...overrides,
  }
}

function mockFetch(status: number, body: unknown, calls?: { url: string; init?: RequestInit }[]) {
  return (async (url: string | URL, init?: RequestInit) => {
    calls?.push({ url: String(url), init })
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
  }) as typeof fetch
}

console.log('— configuration handling —')
{
  const env = {
    get: (k: string) =>
      ({
        WHATSAPP_ACCESS_TOKEN: 'tok',
        WHATSAPP_PHONE_NUMBER_ID: '123456789012345',
        WHATSAPP_OWNER_PHONE: '+91 98765 43210',
      })[k],
  }
  const cfg = getWhatsAppConfig(env)
  check('config built from env secrets', cfg !== null)
  check('owner phone normalized to digits', cfg?.ownerPhone === '919876543210')
  check('default API version pinned', cfg?.apiVersion === 'v21.0')
  check('default template name', cfg?.templateName === OWNER_ORDER_PAID_TEMPLATE)

  const missing = getWhatsAppConfig({ get: () => undefined })
  check('missing token/phone-id → null (feature disabled, no crash)', missing === null)

  const badVersion = getWhatsAppConfig({
    get: (k: string) => (k === 'WHATSAPP_API_VERSION' ? 'garbage!!' : 'tok' && (k === 'WHATSAPP_PHONE_NUMBER_ID' ? '123456789012345' : k === 'WHATSAPP_OWNER_PHONE' ? '919876543210' : k === 'WHATSAPP_ACCESS_TOKEN' ? 'tok' : undefined)),
  })
  check('invalid API version falls back to default', badVersion?.apiVersion === 'v21.0')

  check('phone validator accepts 12-digit with country code', isValidWhatsAppPhone('919876543210'))
  check('phone validator rejects letters', !isValidWhatsAppPhone('91ABCD543210'))
  check('normalize strips +, spaces, dashes', normalizeWhatsAppPhone('+91-98765-43210') === '919876543210')
}

console.log('— message content (requirement 3) —')
{
  const params = buildOwnerTemplateParams(SAMPLE)
  check('exactly 10 template body params (Meta maximum)', params.length === 10)
  check('order number present', params[0] === 'KK-260525-7F3K')
  check('customer name present', params[1] === 'Rahul Sharma')
  check('customer phone present', params[2] === '9876543210')
  check('address incl. landmark present', params[3].includes('Navi Basti Road') && params[3].includes('Landmark'))
  check('items with individual weights present', params[4].includes('Boneless Chicken Leg — 1.5 kg') && params[4].includes('Boneless Chicken Breast — 750 g'))
  check('subtotal present', params[5] === '₹652.50')
  check('delivery fee present', params[6] === '₹52.00')
  check('final paid amount present', params[7] === '₹704.50')
  check('delivery date + slot present', params[8] === '2026-05-25 · Evening (5–7 PM)')
  check('razorpay payment id + VERIFIED/PAID present', params[9] === 'pay_MwZx1Q2abcdEFG — VERIFIED / PAID')
  check('no undefined/null in params', params.every((p) => !p.includes('undefined') && !p.includes('null')))
  const preview = buildOwnerMessagePreview(SAMPLE)
  check('preview contains all key data', preview.includes('KK-260525-7F3K') && preview.includes('Total paid: ₹704.50') && preview.includes('VERIFIED / PAID'))
  check('weight formatter: 1000 g → 1 kg', formatWeightForMessage(1000) === '1 kg')
  check('weight formatter: 250 g → 250 g', formatWeightForMessage(250) === '250 g')
  check('weight formatter: 1750 g → 1.75 kg', formatWeightForMessage(1750) === '1.75 kg')
  check('rupees: Indian grouping', formatRupees(123456.78) === '₹1,23,456.78')
  check('rupees: small amount', formatRupees(52) === '₹52.00')
  check('rupees: zero', formatRupees(0) === '₹0.00')
}

console.log('— pure verified-payment gate (requirement 1) —')
{
  check('paid + paid + payment id → notify',
    decideOwnerNotification({ status: 'paid', payment_status: 'paid', razorpay_payment_id: 'pay_X' }).notify === true)
  check('pending payment does NOT notify',
    decideOwnerNotification({ status: 'pending_payment', payment_status: 'unpaid', razorpay_payment_id: null }).notify === false)
  check('failed payment does NOT notify',
    decideOwnerNotification({ status: 'pending_payment', payment_status: 'failed', razorpay_payment_id: null }).notify === false)
  check('cancelled payment does NOT notify',
    decideOwnerNotification({ status: 'cancelled', payment_status: 'paid', razorpay_payment_id: 'pay_X' }).notify === false)
  check('paid status but missing payment id does NOT notify (unverified)',
    decideOwnerNotification({ status: 'paid', payment_status: 'paid', razorpay_payment_id: null }).notify === false)
  check('unpaid+pending order (invalid-signature path) does NOT notify',
    decideOwnerNotification({ status: 'pending_payment', payment_status: 'unpaid', razorpay_payment_id: null }).notify === false)
}

console.log('— log-guard dedup decision (requirement 4) —')
{
  check('no logs → attempt', shouldAttemptNotification([]) === true)
  check('failed-only logs → attempt (retry allowed)',
    shouldAttemptNotification([{ status: 'failed' }, { status: 'failed' }]) === true)
  check('any sent row → never attempt again',
    shouldAttemptNotification([{ status: 'failed' }, { status: 'sent' }]) === false)
  check('sent-only logs → never attempt again',
    shouldAttemptNotification([{ status: 'sent' }]) === false)
}

console.log('— orchestration via fake DB + mock Graph API —')
async function orchestrationTests() {
  // 1. verified payment + configured → sent AFTER Meta acceptance
  {
    const admin = new FakeAdmin(makePaidOrder())
    const calls: { url: string; init?: RequestInit }[] = []
    const out = await notifyOwnerOfVerifiedPayment(
      admin as never,
      CONFIG,
      'order-uuid-1',
      mockFetch(200, { messages: [{ id: 'wamid.HBg...', message_status: 'accepted' }] }, calls),
    )
    check('verified payment → send attempted and delivered', out.sent === true && (out as { messageId?: string }).messageId === 'wamid.HBg...')
    check('official Graph API endpoint used', calls[0]?.url === 'https://graph.facebook.com/v21.0/123456789012345/messages')
    check('Bearer token used from config', String(calls[0]?.init?.headers?.['Authorization']).startsWith('Bearer test_token_never_real'))
    check('template message with 10 body params sent', String(calls[0]?.init?.body).includes('"name":"owner_order_paid"') && String(calls[0]?.init?.body).includes('KK-260525-7F3K'))
    const sentRows = admin.inserts.filter((r) => r.status === 'sent')
    check("'sent' log row recorded AFTER acceptance", sentRows.length === 1 && sentRows[0].payload?.message_id === 'wamid.HBg...')
    check('recipient is the owner phone (not the customer)', sentRows[0].recipient === '919876543210')
    check('payment NOT reversed (no order update)', admin.orderUpdates.length === 0)
    check('order still paid/paid after notification', admin.order?.status === 'paid' && admin.order?.payment_status === 'paid')
  }

  // 2. pending payment must NOT notify (even if the call were misplaced)
  {
    const admin = new FakeAdmin(makePaidOrder({ status: 'pending_payment', payment_status: 'unpaid', razorpay_payment_id: null }))
    const calls: { url: string }[] = []
    const out = await notifyOwnerOfVerifiedPayment(admin as never, CONFIG, 'order-uuid-1', mockFetch(200, {}, calls))
    check('pending payment → skipped not_verified', !out.sent && (out as { skipped?: string }).skipped === 'not_verified')
    check('pending payment → Graph API never called', calls.length === 0)
    check('pending payment → no log rows written', admin.inserts.length === 0)
  }

  // 3. failed payment must NOT notify
  {
    const admin = new FakeAdmin(makePaidOrder({ status: 'pending_payment', payment_status: 'failed', razorpay_payment_id: null }))
    const out = await notifyOwnerOfVerifiedPayment(admin as never, CONFIG, 'order-uuid-1', mockFetch(200, {}))
    check('failed payment → skipped, nothing sent or logged', (out as { skipped?: string }).skipped === 'not_verified' && admin.inserts.length === 0)
  }

  // 4. cancelled payment must NOT notify
  {
    const admin = new FakeAdmin(makePaidOrder({ status: 'cancelled' }))
    const out = await notifyOwnerOfVerifiedPayment(admin as never, CONFIG, 'order-uuid-1', mockFetch(200, {}))
    check('cancelled payment → skipped, nothing sent or logged', (out as { skipped?: string }).skipped === 'not_verified' && admin.inserts.length === 0)
  }

  // 5. invalid-signature path (order still pending/unpaid) must NOT notify
  {
    const admin = new FakeAdmin(makePaidOrder({ status: 'pending_payment', payment_status: 'unpaid', razorpay_payment_id: null }))
    const out = await notifyOwnerOfVerifiedPayment(admin as never, CONFIG, 'order-uuid-1', mockFetch(200, {}))
    check('unverified payment (invalid signature path) → no notification', (out as { skipped?: string }).skipped === 'not_verified' && admin.inserts.length === 0)
  }

  // 6. duplicate verification (sent row exists) → no duplicate notification
  {
    const admin = new FakeAdmin(makePaidOrder(), [
      { order_id: 'order-uuid-1', channel: 'whatsapp', status: 'sent', error_message: null, recipient: '919876543210', template_name: 'owner_order_paid', payload: { message_id: 'wamid.first' } },
    ])
    const calls: { url: string }[] = []
    const out = await notifyOwnerOfVerifiedPayment(admin as never, CONFIG, 'order-uuid-1', mockFetch(200, {}, calls))
    check('repeated verification → already_sent, Graph API never called', (out as { skipped?: string }).skipped === 'already_sent' && calls.length === 0)
    check('repeated verification → no second sent row', admin.inserts.length === 0)
  }

  // 7. duplicate webhook (same) → no duplicate notification
  {
    const admin = new FakeAdmin(makePaidOrder(), [
      { order_id: 'order-uuid-1', channel: 'whatsapp', status: 'sent', error_message: null, recipient: '919876543210', template_name: 'owner_order_paid', payload: { message_id: 'wamid.first' } },
    ])
    const out = await notifyOwnerOfVerifiedPayment(admin as never, CONFIG, 'order-uuid-1', mockFetch(200, {}))
    check('duplicate webhook → already_sent (single notification preserved)', (out as { skipped?: string }).skipped === 'already_sent')
  }

  // 8. concurrent verify + webhook: only the atomic-flip winner notifies
  //    (structural test: the loser observes already-paid + sent row)
  {
    const adminWinner = new FakeAdmin(makePaidOrder({ status: 'pending_payment', payment_status: 'unpaid', razorpay_payment_id: null }))
    // winner path flips first inside verify-payment (M4 atomic gate, tested in M4 suite)
    adminWinner.order = makePaidOrder() // post-flip state seen by the helper
    const outW = await notifyOwnerOfVerifiedPayment(adminWinner as never, CONFIG, 'order-uuid-1', mockFetch(200, { messages: [{ id: 'wamid.winner' }] }))
    check('flip winner sends exactly one notification', outW.sent === true)
    // loser (webhook) re-reads: already paid + sent row → skipped
    const adminLoser = new FakeAdmin(makePaidOrder(), adminWinner.logs)
    const outL = await notifyOwnerOfVerifiedPayment(adminLoser as never, CONFIG, 'order-uuid-1', mockFetch(200, {}))
    check('flip loser (lost race) sends NOTHING', (outL as { skipped?: string }).skipped === 'already_sent')
    check('combined: exactly one sent row across both callers',
      adminWinner.logs.filter((l) => l.status === 'sent').length === 1 && adminLoser.inserts.length === 0)
  }

  // 9. WhatsApp API failure does NOT reverse payment, records failed row
  {
    const admin = new FakeAdmin(makePaidOrder())
    const out = await notifyOwnerOfVerifiedPayment(admin as never, CONFIG, 'order-uuid-1', mockFetch(500, { error: { message: 'server down', code: 500 } }))
    check('API failure → attempted but NOT sent', out.sent === false && (out as { error?: string }).error === '500: server down')
    check('API failure → failed log row with error message', admin.inserts.filter((r) => r.status === 'failed').length === 1)
    check('API failure → payment still PAID (no reversal)', admin.order?.status === 'paid' && admin.order?.payment_status === 'paid' && admin.orderUpdates.length === 0)
  }

  // 10. timeout / network error handled (never throws, honest failed row)
  {
    const admin = new FakeAdmin(makePaidOrder())
    const networkFail = (async () => {
      throw new Error('simulated timeout')
    }) as unknown as typeof fetch
    const out = await notifyOwnerOfVerifiedPayment(admin as never, CONFIG, 'order-uuid-1', networkFail)
    check('timeout/network → not sent, no crash', out.sent === false && (out as { error?: string }).error === 'whatsapp_network_error')
    check('timeout/network → failed row recorded for retry', admin.inserts.filter((r) => r.status === 'failed').length === 1)
    check('timeout/network → payment still PAID', admin.order?.status === 'paid')
  }

  // 11. missing configuration → failed row (retry queue), no send
  {
    const admin = new FakeAdmin(makePaidOrder())
    const out = await notifyOwnerOfVerifiedPayment(admin as never, null, 'order-uuid-1')
    check('missing config → skipped not_configured, no Graph call', (out as { skipped?: string }).skipped === 'not_configured')
    check('missing config → failed row records the gap (retry queue)', admin.inserts.filter((r) => r.status === 'failed' && r.error_message === 'whatsapp_not_configured').length === 1)
    check('missing config → payment unaffected', admin.order?.status === 'paid')
  }

  // 12. retry behavior: after a failed attempt, retry succeeds; after success, retry is a no-op
  {
    const admin = new FakeAdmin(makePaidOrder(), [
      { order_id: 'order-uuid-1', channel: 'whatsapp', status: 'failed', error_message: 'whatsapp_network_error', recipient: '919876543210', template_name: 'owner_order_paid', payload: null },
    ])
    const out = await notifyOwnerOfVerifiedPayment(admin as never, CONFIG, 'order-uuid-1', mockFetch(200, { messages: [{ id: 'wamid.retry' }] }))
    check('retry after failure → attempts again (failed row does not block)', out.sent === true)
    check('retry after failure → sent row added, failed row kept for audit',
      admin.logs.filter((l) => l.status === 'sent').length === 1 && admin.logs.filter((l) => l.status === 'failed').length === 1)
    // second retry after success → no-op
    const calls: { url: string }[] = []
    const out2 = await notifyOwnerOfVerifiedPayment(admin as never, CONFIG, 'order-uuid-1', mockFetch(200, {}, calls))
    check('retry after success → no duplicate message', (out2 as { skipped?: string }).skipped === 'already_sent' && calls.length === 0)
  }

  // 13. Graph API 200 without message id → treated as failure (never 'sent')
  {
    const admin = new FakeAdmin(makePaidOrder())
    const out = await notifyOwnerOfVerifiedPayment(admin as never, CONFIG, 'order-uuid-1', mockFetch(200, { messages: [] }))
    check('200 without message id → NOT marked sent', out.sent === false)
    check('200 without message id → failed row (never premature sent)', admin.inserts.some((r) => r.status === 'failed') && !admin.inserts.some((r) => r.status === 'sent'))
  }
}
await orchestrationTests()

console.log('— Graph API client edge cases (mock fetch) —')
{
  const calls: { url: string }[] = []
  const ok = await sendWhatsAppTemplate(CONFIG, '919876543210', 'owner_order_paid', 'en', ['a', 'b'], mockFetch(200, { messages: [{ id: 'wamid.1' }] }, calls))
  check('send ok with message id', ok.ok === true && ok.ok && ok.messageId === 'wamid.1')
  const badPhone = await sendWhatsAppTemplate(CONFIG, 'not-a-phone', 'owner_order_paid', 'en', ['a'], mockFetch(200, {}))
  check('invalid recipient refused before any API call', badPhone.ok === false && badPhone.ok === false && badPhone.error === 'invalid_recipient_phone')
  const authFail = await sendWhatsAppTemplate(CONFIG, '919876543210', 'owner_order_paid', 'en', ['a'], mockFetch(401, { error: { message: 'Invalid OAuth access token', code: 190 } }))
  check('auth failure → ok:false with Meta message, never throws', authFail.ok === false && authFail.ok === false && authFail.error?.includes('Invalid OAuth access token'))
  const tempFail = await sendWhatsAppTemplate(CONFIG, '919876543210', 'owner_order_paid', 'en', ['a'], mockFetch(400, { error: { message: '(#132000) Number not registered', code: 131000 } }))
  check('template/param failure → ok:false', tempFail.ok === false)
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
