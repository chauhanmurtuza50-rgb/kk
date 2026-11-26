/**
 * M4 — Official Razorpay Checkout (browser side).
 *
 * Loads https://checkout.razorpay.com/v1/checkout.js (the official script,
 * no npm dependency) and wraps its callback API in a promise.
 *
 * SECURITY (§4.4):
 *  - the browser needs only the PUBLIC key id (VITE_RAZORPAY_KEY_ID — public
 *    by design, like the Supabase anon key). The KEY SECRET NEVER lives here;
 *    it exists only as an edge-function secret.
 *  - the amount shown/charged comes from the edge function's trusted total
 *    (orders.total in paise) — never from client math.
 *  - what the checkout returns (razorpay_payment_id + signature) is passed
 *    UNTOUCHED to the verify-payment edge function; this file makes NO
 *    decision about payment success.
 */

export interface RazorpayCheckoutSuccess {
  razorpay_order_id: string
  razorpay_payment_id: string
  razorpay_signature: string
}

export interface RazorpayOpenOptions {
  key: string
  order_id: string
  /** trusted server-side amount in PAISE */
  amount: number
  currency: string
  name: string
  description?: string
  prefill?: { name?: string; contact?: string }
  theme?: { color?: string }
}

interface RazorpayErrorResponse {
  error?: { code?: string; description?: string; source?: string }
}

interface RazorpayInstance {
  on(event: 'payment.failed', cb: (resp: RazorpayErrorResponse) => void): void
  on(event: 'modal.close', cb: () => void): void
  open(): void
}

type RazorpayConstructor = new (options: Record<string, unknown>) => RazorpayInstance

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor
  }
}

const CHECKOUT_SCRIPT_SRC = 'https://checkout.razorpay.com/v1/checkout.js'

/** true only when the PUBLIC key id is configured (placeholder counts as unset) */
export function isRazorpayConfigured(): boolean {
  return Boolean(import.meta.env.VITE_RAZORPAY_KEY_ID)
}

let loadPromise: Promise<void> | null = null

/** Inject the official checkout script exactly once. */
function loadCheckoutScript(): Promise<void> {
  if (window.Razorpay) return Promise.resolve()
  if (loadPromise) return loadPromise
  loadPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = CHECKOUT_SCRIPT_SRC
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => {
      loadPromise = null // allow a later retry
      reject(new Error('razorpay_script_failed'))
    }
    document.head.appendChild(script)
  })
  return loadPromise
}

export type CheckoutFailureReason = 'payment_dismissed' | 'payment_failed' | 'script_failed'

export class RazorpayCheckoutError extends Error {
  readonly reason: CheckoutFailureReason
  readonly detail: string | null
  constructor(reason: CheckoutFailureReason, detail: string | null = null) {
    super(reason)
    this.name = 'RazorpayCheckoutError'
    this.reason = reason
    this.detail = detail
  }
}

/**
 * Open the official Razorpay Checkout modal.
 *
 * Resolves ONLY with the checkout handler payload on a successful payment
 * (order id + payment id + signature) — which MUST be verified server-side
 * before anything is marked paid.
 *
 * Rejects with RazorpayCheckoutError on dismissal / failure / script load
 * problems. No money decision is made here.
 */
export async function openRazorpayCheckout(
  options: RazorpayOpenOptions,
): Promise<RazorpayCheckoutSuccess> {
  if (!isRazorpayConfigured()) {
    throw new RazorpayCheckoutError('script_failed', 'razorpay_key_id_missing')
  }
  await loadCheckoutScript()
  const Razorpay = window.Razorpay
  if (!Razorpay) {
    throw new RazorpayCheckoutError('script_failed', 'razorpay_object_missing')
  }

  return new Promise<RazorpayCheckoutSuccess>((resolve, reject) => {
    let settled = false

    const rzp = new Razorpay({
      ...options,
      // official success handler — fires only for payments Razorpay considers
      // successful; verification is still the server's job
      handler: (response: RazorpayCheckoutSuccess) => {
        if (settled) return
        settled = true
        resolve(response)
      },
    })

    rzp.on('payment.failed', (resp: RazorpayErrorResponse) => {
      if (settled) return
      settled = true
      reject(
        new RazorpayCheckoutError(
          'payment_failed',
          resp?.error?.description ?? resp?.error?.code ?? null,
        ),
      )
    })

    rzp.on('modal.close', () => {
      if (settled) return
      settled = true
      reject(new RazorpayCheckoutError('payment_dismissed'))
    })

    rzp.open()
  })
}
