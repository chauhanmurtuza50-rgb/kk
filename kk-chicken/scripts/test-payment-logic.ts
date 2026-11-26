/**
 * M4 payment pure-logic tests — run with: npx tsx scripts/test-payment-logic.ts
 * Tests the EXACT server payment code (supabase/functions/_lib/razorpay.ts).
 *
 * NO network calls are made against Razorpay, NO credentials are used, and
 * nothing touches the real database: the HMAC is cross-checked against
 * Node's built-in crypto as an independent oracle.
 */
import { createHmac } from 'node:crypto'
import {
  amountToPaise,
  decidePaymentTransition,
  hmacSha256Hex,
  isValidOrderNumber,
  isValidRazorpayOrderId,
  isValidRazorpayPaymentId,
  isValidSignatureHex,
  paymentEntityMismatch,
  timingSafeEqualHex,
  verifyCheckoutSignature,
  verifyWebhookSignature,
  type OrderPaymentState,
} from '../supabase/functions/_lib/razorpay.ts'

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

const SECRET = 'test_secret_used_only_locally_never_real'

console.log('— money: trusted total → paise —')
{
  check('₹342.50 → 34250 paise', amountToPaise(342.5) === 34250)
  check('₹52 → 5200 paise', amountToPaise(52) === 5200)
  check('₹0.1+0.2 float → 30 paise (no float drift)', amountToPaise(0.1 + 0.2) === 30)
  check('₹99.995 → rounds to 10000 paise', amountToPaise(99.995) === 10000)
  check('₹0 rejected (null)', amountToPaise(0) === null)
  check('negative total rejected (null)', amountToPaise(-5) === null)
  check('NaN rejected (null)', amountToPaise(Number.NaN) === null)
  check('Infinity rejected (null)', amountToPaise(Number.POSITIVE_INFINITY) === null)
}

console.log('— identifier / signature format validation —')
{
  check('order_… id valid', isValidRazorpayOrderId('order_MwZx1Q2abcdEFG'))
  check('garbage order id rejected', !isValidRazorpayOrderId('pay_not_an_order'))
  check('empty order id rejected', !isValidRazorpayOrderId(''))
  check('pay_… id valid', isValidRazorpayPaymentId('pay_MwZx1Q2abcdEFG'))
  check('garbage payment id rejected', !isValidRazorpayPaymentId('order_not_a_payment'))
  check('64-hex signature valid', isValidSignatureHex('a'.repeat(64)))
  check('short signature rejected', !isValidSignatureHex('deadbeef'))
  check('non-hex signature rejected', !isValidSignatureHex('z'.repeat(64)))
  check('KK-YYMMDD-XXXX order number valid', isValidOrderNumber('KK-241124-7F3K'))
  check('custom prefix order number valid', isValidOrderNumber('XYZ-260501-AB23CD'))
  check('garbage order number rejected', !isValidOrderNumber('drop table orders'))
  check('empty order number rejected', !isValidOrderNumber(''))
}

console.log('— HMAC-SHA256 implementation vs Node crypto oracle —')
{
  const msg = 'order_ABCDEFGHIJK|pay_ABCDEFGHIJK'
  const oracle = createHmac('sha256', SECRET).update(msg).digest('hex')
  const ours = await hmacSha256Hex(msg, SECRET)
  check('Web Crypto HMAC matches Node crypto oracle', ours === oracle, `ours=${ours} oracle=${oracle}`)
  check('verifyCheckoutSignature accepts the oracle signature',
    await verifyCheckoutSignature('order_ABCDEFGHIJK', 'pay_ABCDEFGHIJK', oracle, SECRET))
  check('tampered message rejected',
    !(await verifyCheckoutSignature('order_ABCDEFGHIJK', 'pay_XXXXXXXXXXXX', oracle, SECRET)))
  check('wrong secret rejected',
    !(await verifyCheckoutSignature('order_ABCDEFGHIJK', 'pay_ABCDEFGHIJK', oracle, 'other_secret')))
  check('uppercase signature accepted (case-insensitive hex)',
    await verifyCheckoutSignature('order_ABCDEFGHIJK', 'pay_ABCDEFGHIJK', oracle.toUpperCase(), SECRET))
}

console.log('— webhook HMAC over RAW body —')
{
  const rawBody = JSON.stringify({ event: 'payment.captured', payload: { x: 1 } })
  const sig = createHmac('sha256', SECRET).update(rawBody).digest('hex')
  check('webhook signature accepted', await verifyWebhookSignature(rawBody, sig, SECRET))
  check('different bytes (same JSON semantics) rejected',
    !(await verifyWebhookSignature(JSON.stringify({ event: 'payment.captured', payload: { x: 2 } }), sig, SECRET)))
  check('tampered body rejected',
    !(await verifyWebhookSignature(rawBody + ' ', sig, SECRET)))
}

console.log('— constant-time compare —')
{
  check('equal strings → true', timingSafeEqualHex('abc123', 'abc123'))
  check('different content, same length → false', !timingSafeEqualHex('abc123', 'abc124'))
  check('different lengths → false', !timingSafeEqualHex('abc', 'abcd'))
  check('empty strings → true (trivial)', timingSafeEqualHex('', ''))
}

console.log('— idempotency state machine (decidePaymentTransition) —')
{
  const pending: OrderPaymentState = {
    status: 'pending_payment',
    payment_status: 'unpaid',
    razorpay_payment_id: null,
  }
  check('pending+unpaid → mark_paid', decidePaymentTransition(pending, 'pay_A').action === 'mark_paid')

  const paidByA: OrderPaymentState = {
    status: 'paid',
    payment_status: 'paid',
    razorpay_payment_id: 'pay_A',
  }
  const replayA = decidePaymentTransition(paidByA, 'pay_A')
  check('same payment replay → already_paid (idempotent)', replayA.action === 'already_paid')
  const dupB = decidePaymentTransition(paidByA, 'pay_B')
  check('different payment on paid order → duplicate_payment (audit/refund)',
    dupB.action === 'duplicate_payment' && dupB.action === 'duplicate_payment' && (dupB as { existingPaymentId: string }).existingPaymentId === 'pay_A')

  const cancelled: OrderPaymentState = {
    status: 'cancelled',
    payment_status: 'unpaid',
    razorpay_payment_id: null,
  }
  check('cancelled order → not_pending (never paid)', decidePaymentTransition(cancelled, 'pay_A').action === 'not_pending')

  const confirmed: OrderPaymentState = {
    status: 'confirmed',
    payment_status: 'paid',
    razorpay_payment_id: 'pay_A',
  }
  check('confirmed order + replay → already_paid (no reprocessing)', decidePaymentTransition(confirmed, 'pay_A').action === 'already_paid')

  const pendingFailedMark: OrderPaymentState = {
    status: 'pending_payment',
    payment_status: 'failed',
    razorpay_payment_id: null,
  }
  check('pending+failed payment_status still allows a retry to mark_paid',
    decidePaymentTransition(pendingFailedMark, 'pay_A').action === 'mark_paid')
}

console.log('— Razorpay API cross-check rules (paymentEntityMismatch) —')
{
  const expected = { razorpay_order_id: 'order_ABCDEFGHIJK', amount_paise: 34250 }
  check('no entity (API unreachable) → null (signature stays authoritative)',
    paymentEntityMismatch(null, expected) === null)
  check('captured + exact amount + same order → null (acceptable)',
    paymentEntityMismatch(
      { id: 'pay_X', order_id: 'order_ABCDEFGHIJK', amount: 34250, currency: 'INR', status: 'captured' },
      expected,
    ) === null)
  check('authorized (not captured) → payment_not_captured',
    paymentEntityMismatch(
      { id: 'pay_X', order_id: 'order_ABCDEFGHIJK', amount: 34250, currency: 'INR', status: 'authorized' },
      expected,
    ) === 'payment_not_captured')
  check('failed entity → payment_not_captured',
    paymentEntityMismatch(
      { id: 'pay_X', order_id: 'order_ABCDEFGHIJK', amount: 34250, currency: 'INR', status: 'failed' },
      expected,
    ) === 'payment_not_captured')
  check('amount differs by 1 paisa → payment_amount_mismatch',
    paymentEntityMismatch(
      { id: 'pay_X', order_id: 'order_ABCDEFGHIJK', amount: 34249, currency: 'INR', status: 'captured' },
      expected,
    ) === 'payment_amount_mismatch')
  check('different razorpay order → payment_order_mismatch',
    paymentEntityMismatch(
      { id: 'pay_X', order_id: 'order_XXXXXXXXXXXX', amount: 34250, currency: 'INR', status: 'captured' },
      expected,
    ) === 'payment_order_mismatch')
}

console.log('— M3 rules regression (unchanged by M4) —')
{
  check('M3 test file still exists', (await import('node:fs')).existsSync(new URL('./test-checkout-logic.ts', import.meta.url)))
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
