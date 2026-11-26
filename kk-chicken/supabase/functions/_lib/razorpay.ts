/**
 * KK Chicken — shared Razorpay helpers for edge functions (M4, §4.2).
 *
 * Pure TypeScript (no Deno-only APIs): crypto.subtle and fetch exist in both
 * Deno and Node 18+, so the logic is testable with tsx/bun
 * (scripts/test-payment-logic.ts) exactly like _lib/rules.ts.
 *
 * SECURITY MODEL (§7 — the browser is NEVER trusted):
 *  - RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET / RAZORPAY_WEBHOOK_SECRET are
 *    edge-function SECRETS. The key id is safe-public; the secrets NEVER
 *    reach the frontend, responses or source control.
 *  - Amounts come ONLY from the trusted server-side order total
 *    (orders.total, computed by create-order) converted to paise here.
 *    An amount sent by the browser is never used for money.
 *  - Payment success requires HMAC-SHA256 signature verification with a
 *    constant-time comparison — a failed/invalid signature can never mark
 *    an order paid.
 *  - Idempotency: a pure state machine (decidePaymentTransition) decides
 *    every transition; the DB gate is a conditional UPDATE on
 *    status='pending_payment' (atomic under concurrency).
 */

// ---------------------------------------------------------------------------
// Configuration (read by the edge functions, injected into these helpers)
// ---------------------------------------------------------------------------
export interface RazorpayCredentials {
  key_id: string
  key_secret: string
}

/** per-IP best-effort rate limits for the two checkout-facing endpoints */
export const PAYMENT_RATE_LIMIT = 10
export const PAYMENT_RATE_WINDOW_MS = 60_000

// ---------------------------------------------------------------------------
// Money — the ONLY conversion between the server total (rupees) and paise
// ---------------------------------------------------------------------------

/**
 * Trusted rupee total → integer paise (Razorpay API unit).
 * Returns null for anything that is not a finite, positive amount — callers
 * must refuse the payment on null (never guess an amount).
 */
export function amountToPaise(totalRupees: number): number | null {
  if (typeof totalRupees !== 'number' || !Number.isFinite(totalRupees) || totalRupees <= 0) {
    return null
  }
  return Math.round(totalRupees * 100)
}

// ---------------------------------------------------------------------------
// Identifier / signature format validation (reject garbage before any I/O)
// ---------------------------------------------------------------------------
export function isValidRazorpayOrderId(id: unknown): id is string {
  return typeof id === 'string' && /^order_[A-Za-z0-9]{8,}$/.test(id)
}

export function isValidRazorpayPaymentId(id: unknown): id is string {
  return typeof id === 'string' && /^pay_[A-Za-z0-9]{8,}$/.test(id)
}

/** Razorpay checkout signature = 64 hex chars (SHA-256 digest) */
export function isValidSignatureHex(sig: unknown): sig is string {
  return typeof sig === 'string' && /^[0-9a-fA-F]{64}$/.test(sig)
}

/** internal KK Chicken order number, e.g. KK-241124-7F3K (prefix is configurable) */
export function isValidOrderNumber(n: unknown): n is string {
  return typeof n === 'string' && /^[A-Za-z0-9-]{5,40}$/.test(n) && n.includes('-')
}

// ---------------------------------------------------------------------------
// HMAC-SHA256 + constant-time comparison (Web Crypto — Deno & Node 18+)
// ---------------------------------------------------------------------------

export async function hmacSha256Hex(message: string, secret: string): Promise<string> {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const digest = await crypto.subtle.sign('HMAC', key, encoder.encode(message))
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

/** length-independent, early-exit-free comparison (no timing leak) */
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  const max = Math.max(a.length, b.length)
  let diff = a.length === b.length ? 0 : 1 // length differs → still scan
  for (let i = 0; i < max; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  }
  return diff === 0
}

/**
 * Official Razorpay Checkout verification:
 *   expected = HMAC_SHA256("<razorpay_order_id>|<razorpay_payment_id>", KEY_SECRET)
 */
export async function verifyCheckoutSignature(
  razorpayOrderId: string,
  razorpayPaymentId: string,
  signature: string,
  keySecret: string,
): Promise<boolean> {
  const expected = await hmacSha256Hex(`${razorpayOrderId}|${razorpayPaymentId}`, keySecret)
  return timingSafeEqualHex(expected, signature.toLowerCase())
}

/** Official Razorpay webhook verification: HMAC over the RAW request body */
export async function verifyWebhookSignature(
  rawBody: string,
  signature: string,
  webhookSecret: string,
): Promise<boolean> {
  const expected = await hmacSha256Hex(rawBody, webhookSecret)
  return timingSafeEqualHex(expected, signature.toLowerCase())
}

// ---------------------------------------------------------------------------
// Razorpay REST API (official server-side flows; Basic auth = key_id:key_secret)
// ---------------------------------------------------------------------------
const RAZORPAY_API_BASE = 'https://api.razorpay.com/v1'

function basicAuthHeader(creds: RazorpayCredentials): string {
  const encoded = btoa(`${creds.key_id}:${creds.key_secret}`)
  return `Basic ${encoded}`
}

export class RazorpayApiError extends Error {
  readonly kind: 'auth_failed' | 'api_error' | 'network_error'
  readonly status: number | null
  constructor(kind: RazorpayApiError['kind'], message: string, status: number | null = null) {
    super(message)
    this.name = 'RazorpayApiError'
    this.kind = kind
    this.status = status
  }
}

export interface RazorpayOrder {
  id: string
  amount: number // paise
  currency: string
  receipt?: string
  status?: string
}

/**
 * Official server-side order creation (POST /v1/orders).
 * amount is in PAISE and comes exclusively from the trusted order total.
 */
export async function createRazorpayOrderApi(
  creds: RazorpayCredentials,
  params: { amount_paise: number; currency: string; receipt: string; notes?: Record<string, string> },
): Promise<RazorpayOrder> {
  let res: Response
  try {
    res = await fetch(`${RAZORPAY_API_BASE}/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: basicAuthHeader(creds),
      },
      body: JSON.stringify({
        amount: params.amount_paise,
        currency: params.currency,
        receipt: params.receipt,
        notes: params.notes ?? {},
      }),
    })
  } catch (_e) {
    throw new RazorpayApiError('network_error', 'razorpay_orders_unreachable')
  }
  if (res.status === 401) {
    throw new RazorpayApiError('auth_failed', 'razorpay_auth_failed', 401)
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || !data?.id) {
    throw new RazorpayApiError('api_error', 'razorpay_orders_failed', res.status)
  }
  return {
    id: String(data.id),
    amount: Number(data.amount),
    currency: String(data.currency ?? params.currency),
    receipt: data.receipt ? String(data.receipt) : undefined,
    status: data.status ? String(data.status) : undefined,
  }
}

export interface RazorpayPaymentEntity {
  id: string
  order_id: string
  amount: number // paise
  currency: string
  status: string // 'captured' | 'authorized' | 'failed' | 'refunded' | ...
  method?: string
  error_description?: string
}

/** GET /v1/payments/:id — best-effort cross-check of the browser's claim */
export async function fetchRazorpayPaymentApi(
  creds: RazorpayCredentials,
  paymentId: string,
): Promise<RazorpayPaymentEntity> {
  let res: Response
  try {
    res = await fetch(`${RAZORPAY_API_BASE}/payments/${encodeURIComponent(paymentId)}`, {
      method: 'GET',
      headers: { Authorization: basicAuthHeader(creds) },
    })
  } catch (_e) {
    throw new RazorpayApiError('network_error', 'razorpay_payments_unreachable')
  }
  if (res.status === 401) {
    throw new RazorpayApiError('auth_failed', 'razorpay_auth_failed', 401)
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || !data?.id) {
    throw new RazorpayApiError('api_error', 'razorpay_payments_failed', res.status)
  }
  return {
    id: String(data.id),
    order_id: String(data.order_id ?? ''),
    amount: Number(data.amount),
    currency: String(data.currency ?? 'INR'),
    status: String(data.status ?? ''),
    method: data.method ? String(data.method) : undefined,
    error_description: data.error_description ? String(data.error_description) : undefined,
  }
}

// ---------------------------------------------------------------------------
// Payment transition state machine (PURE — the heart of M4 idempotency)
//
// Both verify-payment and razorpay-webhook MUST go through this before any
// DB write. Combined with the conditional UPDATE on status='pending_payment'
// it guarantees:
//   - a payment can mark an order paid EXACTLY once;
//   - repeated verification of the same payment = idempotent success;
//   - a DIFFERENT payment arriving for an already-paid order is flagged for
//     refund/audit — never silently accepted;
//   - failed/cancelled/invalid-signature/incomplete payments never mark paid.
// ---------------------------------------------------------------------------

export interface OrderPaymentState {
  status: string
  payment_status: string
  razorpay_payment_id: string | null
}

export type PaymentTransition =
  | { action: 'mark_paid' } // order is pending_payment+unpaid → safe to mark paid
  | { action: 'already_paid'; paymentId: string | null } // same payment already processed → idempotent success
  | { action: 'duplicate_payment'; existingPaymentId: string } // a DIFFERENT payment for a paid order → audit/refund
  | { action: 'not_pending' } // cancelled/confirmed/etc. — never touched by payment code

export function decidePaymentTransition(
  order: OrderPaymentState,
  incomingPaymentId: string,
): PaymentTransition {
  const isPaid = order.status === 'paid' || order.payment_status === 'paid'
  if (isPaid) {
    if (order.razorpay_payment_id === incomingPaymentId) {
      return { action: 'already_paid', paymentId: incomingPaymentId }
    }
    return {
      action: 'duplicate_payment',
      existingPaymentId: order.razorpay_payment_id ?? 'unknown',
    }
  }
  if (order.status !== 'pending_payment') {
    return { action: 'not_pending' }
  }
  return { action: 'mark_paid' }
}

/**
 * Extra guard for the mark_paid path: the fetched Razorpay payment entity
 * (if the API cross-check succeeded) must describe a captured payment of the
 * expected amount for the expected razorpay order.
 * Returns a machine-readable refusal reason, or null when acceptable.
 */
export function paymentEntityMismatch(
  entity: RazorpayPaymentEntity | null,
  expected: { razorpay_order_id: string; amount_paise: number },
): 'payment_not_captured' | 'payment_amount_mismatch' | 'payment_order_mismatch' | null {
  if (!entity) return null // cross-check unavailable — signature is authoritative
  if (entity.order_id !== expected.razorpay_order_id) return 'payment_order_mismatch'
  if (entity.amount !== expected.amount_paise) return 'payment_amount_mismatch'
  if (entity.status !== 'captured') return 'payment_not_captured'
  return null
}
