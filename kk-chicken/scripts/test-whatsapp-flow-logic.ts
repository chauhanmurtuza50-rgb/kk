/**
 * M7 WhatsApp-first flow pure-logic tests — run with: npx tsx scripts/test-whatsapp-flow-logic.ts
 * Tests the EXACT server code added for the WhatsApp-first workflow
 * (supabase/functions/_lib/whatsapp.ts + _lib/notify.ts).
 *
 * NO network calls, NO credentials, NO database: the Graph API is exercised
 * through an injected mock fetch and the database through a minimal fake
 * Supabase admin implementing the exact query chains the M7 helpers use.
 *
 * The M4/M5 Razorpay notification behaviour is covered by
 * test-notification-logic.ts and must keep passing unchanged.
 */
import {
  buildCustomerStatusParams,
  buildGoogleMapsLink,
  buildOwnerNewOrderParams,
  composeCustomerWhatsAppPhone,
  customerStatusText,
  CUSTOMER_ORDER_STATUS_TEMPLATE,
  OWNER_NEW_ORDER_TEMPLATE,
} from '../supabase/functions/_lib/whatsapp.ts'
import {
  notifyCustomerOfOrderStatus,
  notifyOwnerOfNewOrder,
  shouldAttemptTemplateNotification,
  type NotificationLogRow,
} from '../supabase/functions/_lib/notify.ts'
import type { WhatsAppConfig } from '../supabase/functions/_lib/whatsapp.ts'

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

// ---------------------------------------------------------------------------
// fake Supabase admin implementing the exact chains the M7 helpers use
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

  constructor(
    order: Record<string, unknown> | null,
    logs: LogRow[] = [],
    items: { product_name: string; weight_g: number }[] = [
      { product_name: 'Boneless Chicken Leg', weight_g: 1500 },
      { product_name: 'Boneless Chicken Breast', weight_g: 750 },
    ],
  ) {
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
    this.admin.inserts.push(row)
    if (this.table === 'notification_logs') this.admin.logs.push(row)
    return Promise.resolve({ data: row, error: null })
  }
  private resolveSingle(): Record<string, unknown> | null {
    if (this.table === 'orders') return this.admin.order
    return null
  }
  async then(onFulfilled: (v: { data: unknown; error: unknown }) => unknown) {
    // awaited directly (no terminal method) — the notification_logs guard read
    let data: unknown = null
    if (this.table === 'notification_logs') {
      const eqOrderId = this.eqs.find(([c]) => c === 'order_id')?.[1]
      const eqChannel = this.eqs.find(([c]) => c === 'channel')?.[1]
      data = this.admin.logs
        .filter((l) => l.order_id === eqOrderId && l.channel === eqChannel)
        .map((l) => ({ id: 'x', status: l.status, template_name: l.template_name, recipient: l.recipient }))
    } else if (this.table === 'order_items') {
      data = this.admin.items
    }
    return onFulfilled({ data, error: null })
  }
}

function makeNewOrder(overrides: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    id: 'order-uuid-7',
    order_number: 'KK-261127-AB12',
    customer_name: 'Rahul Sharma',
    customer_phone: '9876543210',
    delivery_address: 'Flat 4, Shiv Building, Navi Basti Road, PIN 421302',
    customer_lat: 19.2969,
    customer_lng: 73.0618,
    subtotal: 652.5,
    delivery_fee: 52,
    total: 704.5,
    delivery_date: '2026-11-27',
    status: 'pending_payment',
    payment_status: 'unpaid',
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

function sentOwnerLog(orderId = 'order-uuid-7'): LogRow {
  return {
    order_id: orderId,
    channel: 'whatsapp',
    status: 'sent',
    error_message: null,
    recipient: '919876543210',
    template_name: OWNER_NEW_ORDER_TEMPLATE,
    payload: null,
  }
}

function sentCustomerLog(orderId = 'order-uuid-7'): LogRow {
  return {
    order_id: orderId,
    channel: 'whatsapp',
    status: 'sent',
    error_message: null,
    recipient: '919876543210',
    template_name: CUSTOMER_ORDER_STATUS_TEMPLATE,
    payload: null,
  }
}

// ---------------------------------------------------------------------------
console.log('— customer phone composition (orders stores 10-digit national) —')
{
  check('10-digit → 91XXXXXXXXXX', composeCustomerWhatsAppPhone('9876543210') === '919876543210')
  check('spaced/dashed input cleaned', composeCustomerWhatsAppPhone('+91 98765 43210') === '919876543210')
  check('already-prefixed kept', composeCustomerWhatsAppPhone('919876543210') === '919876543210')
  check('invalid (too short) → null', composeCustomerWhatsAppPhone('12345') === null)
  check('invalid (leading 0) → null', composeCustomerWhatsAppPhone('0987654321') === null)
  check('invalid (starts 1-5) → null', composeCustomerWhatsAppPhone('4987654321') === null)
}

console.log('— Google Maps link builder —')
{
  const link = buildGoogleMapsLink(19.2969123, 73.0618123, 'Flat 4, Bhiwandi')
  check('pin link uses lat,lng', link === 'https://www.google.com/maps?q=19.296912,73.061812')
  const fallback = buildGoogleMapsLink(null, null, 'Flat 4, Shiv Building')
  check('null pin falls back to address query', fallback === 'https://www.google.com/maps?q=Flat%204%2C%20Shiv%20Building')
  const nan = buildGoogleMapsLink(Number.NaN, Number.NaN, 'Shop 2')
  check('NaN pin falls back to address query', nan.startsWith('https://www.google.com/maps?q=Shop'))
}

console.log('— customer status text mapping —')
{
  check('paid → Payment received', customerStatusText('paid') === 'Payment received')
  check('confirmed → Confirmed', customerStatusText('confirmed') === 'Confirmed')
  check('preparing → Preparing', customerStatusText('preparing') === 'Preparing')
  check('out_for_delivery mapped', customerStatusText('out_for_delivery') === 'Out for delivery')
  check('delivered → Delivered', customerStatusText('delivered') === 'Delivered')
  check('cancelled → Cancelled', customerStatusText('cancelled') === 'Cancelled')
  check('pending_payment NOT notifiable', customerStatusText('pending_payment') === null)
  check('unknown status → null', customerStatusText('bogus') === null)
}

console.log('— owner new-order template params (exactly 10, ordered) —')
{
  const params = buildOwnerNewOrderParams({
    orderNumber: 'KK-261127-AB12',
    customerName: 'Rahul Sharma',
    customerPhone: '9876543210',
    deliveryAddress: 'Flat 4, Shiv Building, PIN 421302',
    customerLat: 19.2969,
    customerLng: 73.0618,
    items: [{ name: 'Boneless Chicken Leg', weightG: 1500 }],
    subtotal: 652.5,
    deliveryFee: 52,
    total: 704.5,
    deliveryDate: '2026-11-27',
    slotLabel: 'Evening (5–7 PM)',
  })
  check('exactly 10 body params (Meta limit)', params.length === 10)
  check('param 1 = Order ID', params[0] === 'KK-261127-AB12')
  check('param 2 = customer name', params[1] === 'Rahul Sharma')
  check('param 3 = customer phone', params[2] === '9876543210')
  check('param 4 = delivery address', params[3] === 'Flat 4, Shiv Building, PIN 421302')
  check('param 5 = Google Maps link', params[4] === 'https://www.google.com/maps?q=19.296900,73.061800')
  check('param 6 = item list', params[5]!.includes('Boneless Chicken Leg'))
  check('param 7 = subtotal', params[6] === '₹652.50')
  check('param 8 = delivery fee', params[7] === '₹52.00')
  check('param 9 = total', params[8] === '₹704.50')
  check('param 10 = date + slot', params[9] === '2026-11-27 · Evening (5–7 PM)')
}

console.log('— customer status template params (5) —')
{
  const params = buildCustomerStatusParams({
    customerName: 'Rahul Sharma',
    orderNumber: 'KK-261127-AB12',
    statusText: 'Out for delivery',
    deliveryDate: '2026-11-27',
    slotLabel: 'Evening (5–7 PM)',
    shopContact: '919876543210',
  })
  check('exactly 5 body params', params.length === 5)
  check('includes status text', params[2] === 'Out for delivery')
  check('includes date + slot', params[3] === '2026-11-27 · Evening (5–7 PM)')
  check('includes shop contact', params[4] === '919876543210')
}

console.log('— TEMPLATE-SCOPED log guard —')
{
  const rows: NotificationLogRow[] = [
    { status: 'sent', template_name: OWNER_NEW_ORDER_TEMPLATE, recipient: '919876543210' },
  ]
  check('same template+recipient blocked', !shouldAttemptTemplateNotification(rows, OWNER_NEW_ORDER_TEMPLATE, '919876543210'))
  check('different template allowed', shouldAttemptTemplateNotification(rows, CUSTOMER_ORDER_STATUS_TEMPLATE, '919876543210'))
  check('different recipient allowed', shouldAttemptTemplateNotification(rows, OWNER_NEW_ORDER_TEMPLATE, '919111111111'))
  check('failed row never blocks', shouldAttemptTemplateNotification(
    [{ status: 'failed', template_name: OWNER_NEW_ORDER_TEMPLATE, recipient: '919876543210' }],
    OWNER_NEW_ORDER_TEMPLATE,
    '919876543210',
  ))
  check('empty log → attempt allowed', shouldAttemptTemplateNotification([], OWNER_NEW_ORDER_TEMPLATE, '919876543210'))
}

console.log('— notifyOwnerOfNewOrder (create-order hook) —')
{
  // sent path
  const admin = new FakeAdmin(makeNewOrder())
  const calls: { url: string; init?: RequestInit }[] = []
  const outcome = await notifyOwnerOfNewOrder(admin, CONFIG, 'order-uuid-7', mockFetch(200, { messages: [{ id: 'wamid.X' }] }, calls))
  check('sent to owner', outcome.sent === true)
  check('message id from Meta recorded', outcome.sent && outcome.messageId === 'wamid.X')
  const log = admin.inserts[0]
  check("audit row status 'sent'", log?.status === 'sent')
  check('audit template = owner_new_order', log?.template_name === OWNER_NEW_ORDER_TEMPLATE)
  check('audit recipient = owner phone', log?.recipient === '919876543210')
  const body = JSON.parse(String(calls[0]?.init?.body))
  check('Graph payload uses owner_new_order', body.template.name === OWNER_NEW_ORDER_TEMPLATE)
  check('Graph payload has 10 text params', body.template.components[0].parameters.length === 10)
  check('recipient = owner WhatsApp', body.to === '919876543210')

  // already sent — no duplicate, no Graph call
  const admin2 = new FakeAdmin(makeNewOrder(), [sentOwnerLog()])
  const calls2: { url: string; init?: RequestInit }[] = []
  const outcome2 = await notifyOwnerOfNewOrder(admin2, CONFIG, 'order-uuid-7', mockFetch(200, { messages: [{ id: 'wamid.Y' }] }, calls2))
  check('replay skipped as already_sent', outcome2.skipped === 'already_sent')
  check('no Graph call on replay', calls2.length === 0)
  check('no new log row on replay', admin2.inserts.length === 0)

  // not configured — failed row for the retry queue
  const admin3 = new FakeAdmin(makeNewOrder())
  const outcome3 = await notifyOwnerOfNewOrder(admin3, null, 'order-uuid-7')
  check('missing config → skipped not_configured', outcome3.skipped === 'not_configured')
  check('failure recorded honestly', admin3.inserts[0]?.status === 'failed' && admin3.inserts[0]?.error_message === 'whatsapp_not_configured')

  // Graph error — failed row, never throws
  const admin4 = new FakeAdmin(makeNewOrder())
  const outcome4 = await notifyOwnerOfNewOrder(admin4, CONFIG, 'order-uuid-7', mockFetch(400, { error: { message: 'template not approved', code: 100 } }))
  check('template rejection → attempted, not sent', outcome4.attempted === true && outcome4.sent === false)
  check('rejection recorded as failed', admin4.inserts[0]?.status === 'failed')
}

console.log('— notifyCustomerOfOrderStatus (status updates) —')
{
  // sent path — recipient composed with 91 prefix from the stored national number
  const admin = new FakeAdmin(makeNewOrder({ status: 'out_for_delivery' }))
  const calls: { url: string; init?: RequestInit }[] = []
  const outcome = await notifyCustomerOfOrderStatus(admin, CONFIG, 'order-uuid-7', mockFetch(200, { messages: [{ id: 'wamid.C1' }] }, calls))
  check('sent to customer', outcome.sent === true)
  const body = JSON.parse(String(calls[0]?.init?.body))
  check('recipient = 91 + stored 10-digit phone', body.to === '919876543210')
  check('Graph payload uses customer_order_status', body.template.name === CUSTOMER_ORDER_STATUS_TEMPLATE)
  check('Graph payload has 5 text params', body.template.components[0].parameters.length === 5)
  check('status text = Out for delivery', body.template.components[0].parameters[2].text === 'Out for delivery')
  const log = admin.inserts[0]
  check("audit row status 'sent'", log?.status === 'sent')
  check('audit recipient = customer', log?.recipient === '919876543210')

  // pending_payment refused
  const admin2 = new FakeAdmin(makeNewOrder())
  const calls2: { url: string; init?: RequestInit }[] = []
  const outcome2 = await notifyCustomerOfOrderStatus(admin2, CONFIG, 'order-uuid-7', mockFetch(200, {}, calls2))
  check('pending_payment not notifiable', outcome2.skipped === 'not_verified')
  check('no Graph call for pending_payment', calls2.length === 0)

  // same status twice → already_sent
  const admin3 = new FakeAdmin(makeNewOrder({ status: 'confirmed' }), [sentCustomerLog()])
  const outcome3 = await notifyCustomerOfOrderStatus(admin3, CONFIG, 'order-uuid-7', mockFetch(200, {}))
  check('same-status replay collapsed', outcome3.skipped === 'already_sent')

  // owner new-order 'sent' row does NOT block the customer update (scoped guard)
  const admin4 = new FakeAdmin(makeNewOrder({ status: 'confirmed' }), [sentOwnerLog()])
  const calls4: { url: string; init?: RequestInit }[] = []
  const outcome4 = await notifyCustomerOfOrderStatus(admin4, CONFIG, 'order-uuid-7', mockFetch(200, { messages: [{ id: 'wamid.C2' }] }, calls4))
  check('owner log does not block customer update', outcome4.sent === true)
  check('customer Graph call actually made', calls4.length === 1)

  // invalid phone → refused without any send
  const admin5 = new FakeAdmin(makeNewOrder({ customer_phone: '12345' }))
  const outcome5 = await notifyCustomerOfOrderStatus(admin5, CONFIG, 'order-uuid-7', mockFetch(200, {}))
  check('invalid customer phone refused', outcome5.skipped === 'not_verified')

  // failure path — failed row, never throws
  const admin6 = new FakeAdmin(makeNewOrder({ status: 'delivered' }))
  const outcome6 = await notifyCustomerOfOrderStatus(admin6, CONFIG, 'order-uuid-7', mockFetch(500, { error: { message: 'boom' } }))
  check('send failure recorded, not thrown', outcome6.attempted === true && outcome6.sent === false)
  check('failed audit row written', admin6.inserts[0]?.status === 'failed')
}

console.log('— missing order handling —')
{
  const admin = new FakeAdmin(null)
  const outcome = await notifyOwnerOfNewOrder(admin, CONFIG, 'missing-id')
  check('missing order → skipped', outcome.skipped === 'not_verified')
  check('no log row for missing order', admin.inserts.length === 0)
}

// ---------------------------------------------------------------------------
console.log('')
console.log(`passed: ${passed}, failed: ${failed}`)
if (failed > 0) process.exit(1)
