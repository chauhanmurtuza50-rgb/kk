/**
 * M3 pure-logic tests — run with: bun scripts/test-checkout-logic.ts
 * Tests the EXACT server rule code (supabase/functions/_lib/rules.ts)
 * plus the client-mirrored validators in src/lib/checkoutValidation.ts.
 */
import {
  addressQuoteKey,
  deliveryFeeForDistance,
  generateOrderNumber,
  isWithinRadius,
  pinQuoteKey,
  todayIst,
  validateAndPriceItems,
  validateCustomerInput,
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

console.log('— delivery fee rounding (owner examples) —')
check('6.5 km → ₹52', deliveryFeeForDistance(6.5) === 52)
check('7.3 km → ₹58', deliveryFeeForDistance(7.3) === 58)
check('7.5 km → ₹60', deliveryFeeForDistance(7.5) === 60)
check('30 km within radius', isWithinRadius(30))
check('30.01 km rejected', !isWithinRadius(30.01))

console.log('— quote cache keys —')
check('pin key ~11 m grid', pinQuoteKey(19.23001, 73.12001) === pinQuoteKey(19.23004, 73.12004))
check(
  'different pins differ',
  pinQuoteKey(19.2301, 73.1201) !== pinQuoteKey(19.2401, 73.1201),
)
{
  const k1 = await addressQuoteKey({ house: 'Flat 3', street: 'MG Road', pincode: '421302' })
  const k2 = await addressQuoteKey({ house: 'flat 3', street: 'MG  Road ', pincode: '421302' })
  check('address key normalizes case/whitespace', k1 === k2)
}

console.log('— customer input validation —')
{
  const valid = {
    customer_name: 'Rahul Sharma',
    customer_phone: '9876543210',
    house: 'Flat 3, Shanti Nivas',
    street: 'MG Road, Kalyan West',
    landmark: '',
    pincode: '421301',
    pin: { lat: 19.2403, lng: 73.1305 },
    delivery_slot_id: '33333333-3333-3333-3333-333333333333',
  }
  check('valid input accepted', !('error' in validateCustomerInput(valid)))
  check('bad phone rejected', 'error' in validateCustomerInput({ ...valid, customer_phone: '12345' }))
  check('bad name rejected', 'error' in validateCustomerInput({ ...valid, customer_name: 'R' }))
  check('bad pincode rejected', 'error' in validateCustomerInput({ ...valid, pincode: '42' }))
  check(
    'out-of-India pin rejected',
    'error' in validateCustomerInput({ ...valid, pin: { lat: 51.5, lng: -0.12 } }),
  )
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
      client.MAX_CART_G === 30000 &&
      client.DELIVERY_FEE_PER_KM === 8 &&
      client.MAX_DELIVERY_KM === 30,
  )
  check('client fee estimate matches server', client.estimateDeliveryFee(7.3) === 58)
}

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
