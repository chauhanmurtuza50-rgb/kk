/**
 * M6 admin-panel pure-logic tests — run with: npx tsx scripts/test-admin-logic.ts
 * Tests the EXACT frontend logic (src/lib/adminLogic.ts) plus the security
 * invariants that adminData.ts must uphold (verified against its source).
 *
 * NO database access, NO network calls, NO credentials: the Supabase client
 * is never imported — only the pure logic module.
 */
import {
  ADMIN_ORDER_WRITABLE_COLUMNS,
  AWAITING_PROCESSING_STATUSES,
  canTransitionOrderStatus,
  capacityBelowBookings,
  istDateString,
  isPriceUnset,
  MAX_ORDER_CUTOFF_MINUTES,
  MIN_ORDER_CUTOFF_MINUTES,
  ORDER_STATUS_TRANSITIONS,
  STORE_SETTINGS_WRITABLE_COLUMNS,
  summarizeTodayOrders,
  validateAreaInput,
  validateDeliveryFeeRate,
  validateDeliveryRadius,
  validateOrderCutoff,
  validateOwnerDisplayPhone,
  validatePricePerKg,
  validateSlotInput,
} from '../src/lib/adminLogic.ts'
import { readFileSync } from 'node:fs'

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

console.log('— order status transitions (M6 §5) —')
{
  const allStatuses = Object.keys(ORDER_STATUS_TRANSITIONS) as (keyof typeof ORDER_STATUS_TRANSITIONS)[]
  check('every status has a transition entry', allStatuses.length === 7)
  // INVARIANT: no transition ever ENTERS 'paid'
  const entersPaid = allStatuses.some((s) => ORDER_STATUS_TRANSITIONS[s].includes('paid'))
  check('no transition ever enters "paid" (Razorpay-only)', !entersPaid)
  check('canTransition(pending_payment → cancelled) allowed', canTransitionOrderStatus('pending_payment', 'cancelled'))
  check('canTransition(pending_payment → paid) FORBIDDEN', !canTransitionOrderStatus('pending_payment', 'paid'))
  check('canTransition(paid → confirmed) allowed', canTransitionOrderStatus('paid', 'confirmed'))
  check('canTransition(paid → preparing) forbidden (skip)', !canTransitionOrderStatus('paid', 'preparing'))
  check('canTransition(confirmed → preparing) allowed', canTransitionOrderStatus('confirmed', 'preparing'))
  check('canTransition(preparing → out_for_delivery) allowed', canTransitionOrderStatus('preparing', 'out_for_delivery'))
  check('canTransition(out_for_delivery → delivered) allowed', canTransitionOrderStatus('out_for_delivery', 'delivered'))
  check('canTransition(delivered → anything) forbidden (terminal)', ORDER_STATUS_TRANSITIONS.delivered.length === 0)
  check('canTransition(cancelled → anything) forbidden (terminal)', ORDER_STATUS_TRANSITIONS.cancelled.length === 0)
  check('canTransition(delivered → paid) FORBIDDEN', !canTransitionOrderStatus('delivered', 'paid'))
  check('writable order columns = ["status"] ONLY', ADMIN_ORDER_WRITABLE_COLUMNS.length === 1 && ADMIN_ORDER_WRITABLE_COLUMNS[0] === 'status')
  check('awaiting processing = paid+confirmed+preparing', AWAITING_PROCESSING_STATUSES.join(',') === 'paid,confirmed,preparing')
}

console.log('— price validation (M6 §3) —')
{
  check('400 valid', validatePricePerKg('400').ok && validatePricePerKg('400').value === 400)
  check(' 400.5 valid → 400.5', validatePricePerKg(' 400.5 ').ok && validatePricePerKg('400.5').value === 400.5)
  check('400.55 valid', validatePricePerKg('400.55').ok)
  check('empty rejected', !validatePricePerKg('').ok)
  check('negative rejected', !validatePricePerKg('-5').ok)
  check('0 rejected (below minimum)', !validatePricePerKg('0').ok)
  check('0.5 rejected (below ₹1 minimum)', !validatePricePerKg('0.5').ok)
  check('10001 rejected (above cap)', !validatePricePerKg('10001').ok)
  check('3 decimals rejected', !validatePricePerKg('400.555').ok)
  check('letters rejected', !validatePricePerKg('4oo').ok)
  check('₹ prefix rejected', !validatePricePerKg('₹400').ok)
  check('NaN-safe: "12.34" value = 12.34', validatePricePerKg('12.34').value === 12.34)
  check('seed placeholder 0 is "unset"', isPriceUnset(0))
  check('real price 400 is not unset', !isPriceUnset(400))
}

console.log('— slot validation (M6 §4) —')
{
  const ok = validateSlotInput('Morning (9 AM – 12 PM)', '09:00', '12:00', '10')
  check('valid slot accepted', ok.ok && ok.value?.max_orders === 10)
  check('empty label rejected', !validateSlotInput('', '09:00', '12:00', '10').ok)
  check('end before start rejected', !validateSlotInput('X', '12:00', '09:00', '10').ok)
  check('end equal to start rejected', !validateSlotInput('X', '09:00', '09:00', '10').ok)
  check('bad time format rejected', !validateSlotInput('X', '9am', '12:00', '10').ok)
  check('capacity 0 rejected', !validateSlotInput('X', '09:00', '10:00', '0').ok)
  check('capacity -3 rejected', !validateSlotInput('X', '09:00', '10:00', '-3').ok)
  check('capacity 2.5 rejected', !validateSlotInput('X', '09:00', '10:00', '2.5').ok)
  check('capacity 501 rejected', !validateSlotInput('X', '09:00', '10:00', '501').ok)
  check('capacity 500 accepted', validateSlotInput('X', '09:00', '10:00', '500').ok)
  check('60-char label accepted', validateSlotInput('a'.repeat(60), '09:00', '10:00', '5').ok)
  check('61-char label rejected', !validateSlotInput('a'.repeat(61), '09:00', '10:00', '5').ok)
  check('capacity-below-bookings warning triggers', capacityBelowBookings(5, 7))
  check('no warning when capacity >= bookings', !capacityBelowBookings(10, 7))
}

console.log('— order cutoff & owner phone (M6 §6) —')
{
  check('120 valid', validateOrderCutoff('120').ok && validateOrderCutoff('120').value === 120)
  check('empty clears cutoff (null)', validateOrderCutoff('').ok && validateOrderCutoff('').value === null)
  check('14 rejected (below minimum)', !validateOrderCutoff('14').ok)
  check(`${MIN_ORDER_CUTOFF_MINUTES} accepted (minimum)`, validateOrderCutoff(String(MIN_ORDER_CUTOFF_MINUTES)).ok)
  check(`${MAX_ORDER_CUTOFF_MINUTES + 1} rejected (above maximum)`, !validateOrderCutoff(String(MAX_ORDER_CUTOFF_MINUTES + 1)).ok)
  check('non-numeric rejected', !validateOrderCutoff('abc').ok)
  check('9876543210 valid display phone', validateOwnerDisplayPhone('9876543210').ok)
  check('98765 43210 valid (spaces stripped)', validateOwnerDisplayPhone('98765 43210').ok)
  check('+919876543210 valid', validateOwnerDisplayPhone('+919876543210').ok)
  check('empty clears phone', validateOwnerDisplayPhone('').ok)
  check('5-digit phone rejected', !validateOwnerDisplayPhone('12345').ok)
  check('letter phone rejected', !validateOwnerDisplayPhone('987654abcd').ok)
}

console.log('— delivery charges validation (FINAL corrections) —')
{
  check('8 valid fee', validateDeliveryFeeRate('8').ok && validateDeliveryFeeRate('8').value === 8)
  check('8.50 valid fee', validateDeliveryFeeRate('8.50').ok && validateDeliveryFeeRate('8.50').value === 8.5)
  check('0 valid (free delivery)', validateDeliveryFeeRate('0').ok && validateDeliveryFeeRate('0').value === 0)
  check('empty fee rejected', !validateDeliveryFeeRate('').ok)
  check('negative fee rejected', !validateDeliveryFeeRate('-2').ok)
  check('fee 501 rejected (above cap)', !validateDeliveryFeeRate('501').ok)
  check('3-decimal fee rejected', !validateDeliveryFeeRate('8.555').ok)
  check('letter fee rejected', !validateDeliveryFeeRate('eight').ok)
  check('30 valid radius', validateDeliveryRadius('30').ok && validateDeliveryRadius('30').value === 30)
  check('radius 1 accepted (minimum)', validateDeliveryRadius('1').ok)
  check('radius 101 rejected (above cap)', !validateDeliveryRadius('101').ok)
  check('radius 0 rejected', !validateDeliveryRadius('0').ok)
  check('decimal radius rejected', !validateDeliveryRadius('30.5').ok)
  check('empty radius rejected', !validateDeliveryRadius('').ok)
  check('letter radius rejected', !validateDeliveryRadius('thirty').ok)
}

console.log('— area validation (PINCODE FLOW — name + pincode + charge required) —')
{
  const ok = validateAreaInput('Narpoli', '421305', '40')
  check('area + pincode + charge accepted', ok.ok && ok.value?.pincode === '421305' && ok.value?.delivery_charge === 40)
  check('5-digit pincode rejected', !validateAreaInput('Kalyan', '42130', '40').ok)
  check('empty pincode rejected', !validateAreaInput('Kalyan', '', '40').ok)
  check('empty name rejected', !validateAreaInput('', '421301', '40').ok)
  check('missing charge rejected', !validateAreaInput('Kalyan', '421301', '').ok)
  check('negative charge rejected', !validateAreaInput('Kalyan', '421301', '-2').ok)
  check('charge above cap rejected', !validateAreaInput('Kalyan', '421301', '501').ok)
  check('zero charge valid (free delivery)', validateAreaInput('Kalyan', '421301', '0').ok)
  check('2-decimal charge valid', validateAreaInput('Kalyan', '421301', '49.50').value?.delivery_charge === 49.5)
}

console.log('— dashboard summary —')
{
  const s1 = summarizeTodayOrders([
    { total: 500, status: 'paid', payment_status: 'paid' },
    { total: 320.5, status: 'confirmed', payment_status: 'paid' },
    { total: 200, status: 'pending_payment', payment_status: 'unpaid' },
  ])
  check('counts all rows', s1.count === 3)
  check('revenue sums paid only', s1.paidRevenue === 820.5)
  check('pending count only pending_payment', s1.pendingCount === 1)
  const s2 = summarizeTodayOrders([])
  check('empty day → zeros', s2.count === 0 && s2.paidRevenue === 0 && s2.pendingCount === 0)
}

console.log('— "today" in the shop timezone —')
{
  // 2026-11-25 01:00 IST == 2026-11-24 19:30 UTC → IST date must be the 25th
  const d = new Date('2026-11-24T19:30:00Z')
  check('UTC 19:30 → IST date is next day (YYYY-MM-DD)', istDateString(d) === '2026-11-25')
  const d2 = new Date('2026-11-24T10:00:00Z') // 15:30 IST, same day
  check('UTC 10:00 → same IST date', istDateString(d2) === '2026-11-24')
}

console.log('— security invariants: store_settings whitelist —')
{
  check(
    'store writable columns EXCLUDE private origin + min order/prefix rules',
    JSON.stringify([...STORE_SETTINGS_WRITABLE_COLUMNS].sort()) ===
      JSON.stringify(
        ['is_open', 'order_cutoff_minutes', 'owner_display_phone', 'delivery_fee_rate_per_km', 'max_delivery_radius_km'].sort(),
      ),
  )
  check('min_order_g and order_prefix stay NOT writable',
    !STORE_SETTINGS_WRITABLE_COLUMNS.includes('min_order_g') && !STORE_SETTINGS_WRITABLE_COLUMNS.includes('order_prefix'))
}

// Source-level invariant checks: adminData.ts must never write payment or
// pricing columns, and must never select the private shop origin columns.
console.log('— security invariants: adminData.ts source audit —')
{
  const src = readFileSync(new URL('../src/lib/adminData.ts', import.meta.url), 'utf8')
  check('orders update payload touches ONLY status', /from\('orders'\)\s*\n\s*\.update\(\{ status: to \}\)/.test(src))
  check('no payment_status write in any .update() payload', !/update\(\{[^}]*payment_status/.test(src))
  check('no razorpay_payment_id write', !/update\(\{[^}]*razorpay_payment_id/.test(src))
  check('no total/subtotal/delivery_fee write', !/update\(\{[^}]*(subtotal|delivery_fee|total)\s*:/.test(src))
  check('products update only price_per_kg / is_active', !/from\('products'\)[\s\S]{0,200}update\(\{(?![^}]*\b(price_per_kg|is_active)\b)[^}]*\}\)/.test(src.replace(/\n/g, '\n')))
  const badProductWrite = /from\('products'\)[\s\S]{0,300}?\.update\(\{([^}]*)\}\)/g
  let m: RegExpExecArray | null
  let productWritesOk = true
  while ((m = badProductWrite.exec(src)) !== null) {
    const fields = m[1].split(',').map((s) => s.trim().split(':')[0].trim()).filter(Boolean)
    if (!fields.every((f) => f === 'price_per_kg' || f === 'is_active')) productWritesOk = false
  }
  check('every products .update() writes only whitelisted fields', productWritesOk)
  check(
    'store_settings select list has NO shop_address_private/shop_lat/shop_lng',
    !/select\([^)]*shop_(lat|lng|address_private)/.test(src),
  )
  check('no service-role key usage in admin frontend', !src.includes('SERVICE_ROLE') && !src.includes('service_role key used'))
  check('no demo data import (no fake data in admin)', !src.includes('demoData'))
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
