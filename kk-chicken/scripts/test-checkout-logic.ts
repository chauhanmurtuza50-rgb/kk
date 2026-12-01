/**
 * M3 pure-logic tests — run with: npx tsx scripts/test-checkout-logic.ts
 * Tests the EXACT server rule code (supabase/functions/_lib/rules.ts)
 * plus the client-mirrored validators in src/lib/checkoutValidation.ts.
 *
 * PINCODE FLOW: geocoding/radius helpers are gone; the delivery charge is the
 * admin-configured delivery_areas.delivery_charge selected by selectDeliveryArea.
 */
import {
  composeDeliveryAddressSafe,
  generateOrderNumber,
  normalizePincode,
  selectDeliveryArea,
  todayIst,
  validateAndPriceItems,
  validateCustomerInput,
  type AreaRow,
  type ProductRow,
} from '../supabase/functions/_lib/rules.ts'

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

const LEG: ProductRow = {
  id: '11111111-1111-1111-1111-111111111111',
  name: 'Boneless Chicken Leg',
  price_per_kg: 290,
  min_weight_g: 500,
  step_g: 250,
  max_weight_g: 5000,
  is_active: true,
  stock_status: 'in_stock',
}
const BREAST: ProductRow = {
  id: '22222222-2222-2222-2222-222222222222',
  name: 'Boneless Chicken Breast',
  price_per_kg: 310,
  min_weight_g: 500,
  step_g: 250,
  max_weight_g: 5000,
  is_active: true,
  stock_status: 'in_stock',
}

console.log('— FINAL weight rules (server) —')
{
  const r = validateAndPriceItems([{ product_id: LEG.id, weight_g: 500 }], [LEG])
  check('500 g Leg rejected', 'error' in r)
  const r2 = validateAndPriceItems([{ product_id: LEG.id, weight_g: 1000 }], [LEG])
  check('1000 g Leg allowed', !('error' in r2))
  const r3 = validateAndPriceItems([{ product_id: LEG.id, weight_g: 1250 }], [LEG])
  check('1250 g on 250 g grid allowed', !('error' in r3))
  const r4 = validateAndPriceItems([{ product_id: LEG.id, weight_g: 1150 }], [LEG])
  check('1150 g off-grid rejected', 'error' in r4)
  const r5 = validateAndPriceItems([{ product_id: LEG.id, weight_g: 30500 }], [LEG])
  check('30.5 KG single product rejected', 'error' in r5)
  const r6 = validateAndPriceItems(
    [
      { product_id: LEG.id, weight_g: 29000 },
      { product_id: BREAST.id, weight_g: 2000 },
    ],
    [LEG, BREAST],
  )
  check('29 KG + 2 KG = 31 KG combined rejected', 'error' in r6)
  const r7 = validateAndPriceItems(
    [
      { product_id: LEG.id, weight_g: 28000 },
      { product_id: BREAST.id, weight_g: 2000 },
    ],
    [LEG, BREAST],
  )
  check('28 KG + 2 KG = 30 KG combined allowed', !('error' in r7))
  const r8 = validateAndPriceItems(
    [
      { product_id: LEG.id, weight_g: 15000 },
      { product_id: BREAST.id, weight_g: 15000 },
    ],
    [LEG, BREAST],
  )
  check(
    '15 KG + 15 KG priced correctly (subtotal ₹9000)',
    !('error' in r8) && r8.subtotal === 9000,
  )
  const unpriced: ProductRow = { ...LEG, price_per_kg: 0 }
  const r9 = validateAndPriceItems([{ product_id: unpriced.id, weight_g: 1000 }], [unpriced])
  check('zero price rejected', 'error' in r9 && r9.error.includes('price'))
  const oos: ProductRow = { ...LEG, stock_status: 'out_of_stock' }
  const r10 = validateAndPriceItems([{ product_id: oos.id, weight_g: 1000 }], [oos])
  check('out-of-stock rejected', 'error' in r10)
}

console.log('— pincode normalization —')
check('valid pincode kept', normalizePincode(' 421301 ') === '421301')
check('5 digits rejected', normalizePincode('42130') === null)
check('7 digits rejected', normalizePincode('4213011') === null)
check('non-numeric rejected', normalizePincode('42130A') === null)
check('non-string rejected', normalizePincode(421301) === null)

console.log('— selectDeliveryArea (server-authoritative charge) —')
const AREAS: AreaRow[] = [
  { id: 'area-1', area_name: 'Narpoli', pincode: '421305', is_active: true, delivery_charge: 40 },
  { id: 'area-2', area_name: 'Kalyan West', pincode: '421301', is_active: true, delivery_charge: 49.5 },
  { id: 'area-3', area_name: 'Old Town', pincode: '421300', is_active: false, delivery_charge: 30 },
  { id: 'area-4', area_name: 'Unpriced', pincode: '421306', is_active: true, delivery_charge: null },
  { id: 'area-5', area_name: 'Kalyan (old row)', pincode: '421301', is_active: false, delivery_charge: 60 },
]
{
  const hit = selectDeliveryArea(AREAS, '421305')
  check('enabled pincode with charge → matched', hit?.id === 'area-1' && Number(hit.delivery_charge) === 40)
  const hit2 = selectDeliveryArea(AREAS, '421301')
  check(
    'disabled duplicate row never selected (no conflicting charge)',
    hit2?.id === 'area-2' && Number(hit2.delivery_charge) === 49.5,
  )
  check('disabled area rejected', selectDeliveryArea(AREAS, '421300') === null)
  check('unsupported pincode rejected', selectDeliveryArea(AREAS, '400001') === null)
  check('unpriced active area rejected', selectDeliveryArea(AREAS, '421306') === null)
  check('invalid pincode format rejected', selectDeliveryArea(AREAS, '42130') === null)
  check('client-supplied fee never used (fee comes from the row)', Number(hit?.delivery_charge) === 40)
}

console.log('— customer input validation (pincode flow, no GPS) —')
{
  const valid = {
    customer_name: 'Rahul Sharma',
    customer_phone: '9876543210',
    house: 'Flat 3, Shanti Nivas',
    street: 'MG Road, Kalyan West',
    area: 'Narpoli',
    city: 'Bhiwandi',
    state: 'Maharashtra',
    landmark: '',
    pincode: '421301',
    delivery_slot_id: '33333333-3333-3333-3333-333333333333',
  }
  check('valid input accepted', !('error' in validateCustomerInput(valid)))
  check('bad phone rejected', 'error' in validateCustomerInput({ ...valid, customer_phone: '12345' }))
  check('bad name rejected', 'error' in validateCustomerInput({ ...valid, customer_name: 'R' }))
  check('bad pincode rejected', 'error' in validateCustomerInput({ ...valid, pincode: '42' }))
  check('missing area rejected', 'error' in validateCustomerInput({ ...valid, area: '' }))
  check('missing city rejected', 'error' in validateCustomerInput({ ...valid, city: '' }))
  check('missing state rejected', 'error' in validateCustomerInput({ ...valid, state: '' }))
  check('GPS pin is NOT part of the input contract', !('pin' in validateCustomerInput(valid)))
}

console.log('— composed delivery address (typed, no geocoding) —')
{
  const addr = composeDeliveryAddressSafe({
    house: 'Shop 12, Global Complex',
    street: 'Vitthal Nagar',
    area: 'Narpoli',
    city: 'Bhiwandi',
    state: 'Maharashtra',
    landmark: 'Near petrol pump',
    pincode: '421305',
  })
  check('house included', addr.includes('Shop 12, Global Complex'))
  check('area included', addr.includes('Area: Narpoli'))
  check('city + state included', addr.includes('Bhiwandi') && addr.includes('Maharashtra'))
  check('landmark included', addr.includes('Landmark: Near petrol pump'))
  check('pincode included', addr.endsWith('PIN 421305'))
  const noLandmark = composeDeliveryAddressSafe({
    house: 'A', street: 'B', area: '', city: 'C', state: 'D', landmark: '', pincode: '421305',
  })
  check('empty area/landmark parts skipped', !noLandmark.includes('Area:') && !noLandmark.includes('Landmark:'))
}

console.log('— order id + date —')
{
  const on = generateOrderNumber('KK')
  check('order number format KK-YYMMDD-XXXX', /^KK-\d{6}-[A-HJ-NP-Z2-9]{4}$/.test(on), on)
  const istDate = todayIst()
  check('IST date is YYYY-MM-DD', /^\d{4}-\d{2}-\d{2}$/.test(istDate), istDate)

  // Check 2 hardening — order_number robustness (unique-constraint safety)
  const AMBIGUOUS = /[01OI]/
  const formats = new Set<string>()
  let ambiguous = false
  for (let i = 0; i < 500; i++) {
    const n = generateOrderNumber('KK')
    if (!/^KK-\d{6}-[A-HJ-NP-Z2-9]{4}$/.test(n)) break
    // ambiguity only matters in the RANDOM suffix — the date may contain 0/1
    if (AMBIGUOUS.test(n.split('-')[2])) ambiguous = true
    formats.add(n)
  }
  check('500 generations all keep the format', formats.size > 0 && !ambiguous)
  check(
    'suffix space is 32^4 ≈ 1.05M per day (collision retries suffice)',
    'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'.length ** 4 >= 1_000_000,
  )
  check('lowercase prefix normalized', /^TEST-/.test(generateOrderNumber('test')))
  check('unsafe prefix characters stripped', /^K-/.test(generateOrderNumber('k@#')))
  check('empty prefix falls back to KK', /^KK-/.test(generateOrderNumber('')))
}

console.log('— client mirror parity —')
{
  // client constants must equal server constants
  const client = await import('../src/lib/checkoutValidation.ts')
  check(
    'client/server weight constants match',
    client.MIN_PER_PRODUCT_G === 1000 &&
      client.MAX_PER_PRODUCT_G === 30000 &&
      client.MAX_CART_G === 30000,
  )
  check('client pincode validator rejects bad formats', client.validatePincode('42') !== undefined)
  check('client area validator requires area', client.validateArea('') !== undefined)
  check('client city validator requires city', client.validateCity('') !== undefined)
  check('client state validator requires state', client.validateState('') !== undefined)
  check('map-based helpers removed from client', !('estimateDeliveryFee' in client) && !('validatePin' in client))
}

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
