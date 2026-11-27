/**
 * Typed client wrappers for the M3 Supabase Edge Functions (§4.2, §4.4).
 *
 * - Only the SAFE-PUBLIC anon key is used (supabaseClient).
 * - The client NEVER sends prices, fees or distances.
 * - Responses are trusted for DISPLAY only — create-order re-validates and
 *   re-prices everything server-side (§7).
 */

import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient'
import type {
  CreateOrderRequest,
  CreateRazorpayOrderRequest,
  OrderReceipt,
  PaymentStatusResponse,
  QuoteDeliveryRequest,
  QuoteDeliveryResponse,
  RazorpaySession,
  VerifyPaymentRequest,
  VerifyPaymentResponse,
} from '@/types/domain'

/** Raised when the backend itself failed or is not configured yet. */
export class EdgeFunctionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EdgeFunctionError'
  }
}

/** Raised when the edge function answered with a defined refusal (e.g. out of radius). */
export interface QuoteResult {
  quote: QuoteDeliveryResponse | null
  /** user-friendly message for hard failures (network, config, non-JSON) */
  errorMessage: string | null
}

export async function quoteDelivery(req: QuoteDeliveryRequest): Promise<QuoteResult> {
  if (!isSupabaseConfigured) {
    return {
      quote: null,
      errorMessage: null, // caller shows the demo-mode notice instead
    }
  }
  const { data, error } = await supabase.functions.invoke('quote-delivery', {
    body: req,
  })
  if (error) {
    // FunctionsError carries the function's error message when it returned 4xx
    return { quote: null, errorMessage: friendlyQuoteError(error.message) }
  }
  return { quote: data as QuoteDeliveryResponse, errorMessage: null }
}

function friendlyQuoteError(raw: string | undefined): string {
  const msg = raw ?? ''
  if (msg.includes('shop_origin_unset')) {
    return 'Delivery verification is not ready yet — the shop origin still has to be configured. Please try again later.'
  }
  if (msg.includes('rate_limited')) {
    return 'Too many verification attempts — please wait a minute and try again.'
  }
  if (msg.includes('geocode_failed')) {
    return 'We could not recognise that location — please pick the pin on the map.'
  }
  if (msg.includes('route_not_found')) {
    return 'No driving route was found to that location — please adjust the pin or address.'
  }
  return 'Delivery check failed — please check your connection and try again.'
}

export interface CreateOrderResult {
  receipt: OrderReceipt | null
  errorMessage: string | null
}

export async function createOrder(req: CreateOrderRequest): Promise<CreateOrderResult> {
  if (!isSupabaseConfigured) {
    return { receipt: null, errorMessage: null } // demo mode — caller handles
  }
  const { data, error } = await supabase.functions.invoke('create-order', {
    body: req,
  })
  if (error) {
    return { receipt: null, errorMessage: friendlyOrderError(error.message) }
  }
  return { receipt: data as OrderReceipt, errorMessage: null }
}

function friendlyOrderError(raw: string | undefined): string {
  const msg = raw ?? ''
  if (msg.includes('out_of_radius')) {
    return 'This address is beyond our 30 KM delivery range.'
  }
  if (msg.includes('geocode_failed') || msg.includes('route_not_found')) {
    return 'We could not verify delivery to that location — please adjust the pin.'
  }
  if (msg.includes('slot_unavailable')) {
    return 'That delivery slot just filled up — please pick another slot.'
  }
  if (msg.includes('invalid_items') || msg.includes('product_unavailable')) {
    return 'Your cart no longer matches what is available — please review your cart.'
  }
  if (msg.includes('shop_origin_unset')) {
    return 'Ordering is not ready yet — the shop origin still has to be configured.'
  }
  return 'Could not place the order — please try again in a moment.'
}

// ---------------------------------------------------------------------------
// Manual PhonePe QR flow — payment-status polling.
// The payment page calls this while the owner verifies the actual payment in
// PhonePe and approves it in the admin panel. Requires the order UUID (only
// the order's creator has it) + the exact customer phone; returns the minimal
// verdict only. The Order ID is revealed solely after the paid flip.
// ---------------------------------------------------------------------------

export interface PaymentStatusResult {
  status: PaymentStatusResponse | null
  errorMessage: string | null
}

export async function checkPaymentStatus(
  orderId: string,
  customerPhone: string,
): Promise<PaymentStatusResult> {
  if (!isSupabaseConfigured) {
    return { status: null, errorMessage: null } // demo mode — caller handles
  }
  const { data, error } = await supabase.functions.invoke('payment-status', {
    body: { order_id: orderId, customer_phone: customerPhone },
  })
  if (error) {
    return { status: null, errorMessage: error.message ?? 'status_check_failed' }
  }
  return { status: data as PaymentStatusResponse, errorMessage: null }
}

// ---------------------------------------------------------------------------
// M4 — Razorpay payment flow (create → checkout → verify).
// The client sends ONLY the internal order number; the amount comes back
// from the trusted server-side total in paise and is passed to the Razorpay
// Checkout UI untouched. Verification happens server-side (HMAC signature);
// nothing here decides payment success.
// ---------------------------------------------------------------------------

export interface RazorpaySessionResult {
  session: RazorpaySession | null
  errorMessage: string | null
}

export async function startRazorpayPayment(
  req: CreateRazorpayOrderRequest,
): Promise<RazorpaySessionResult> {
  if (!isSupabaseConfigured) {
    return { session: null, errorMessage: null } // demo mode — caller handles
  }
  const { data, error } = await supabase.functions.invoke('create-razorpay-order', {
    body: req,
  })
  if (error) {
    return { session: null, errorMessage: friendlyPaymentError(error.message) }
  }
  return { session: data as RazorpaySession, errorMessage: null }
}

export interface VerifyPaymentResult {
  result: VerifyPaymentResponse | null
  errorMessage: string | null
}

export async function verifyRazorpayPayment(req: VerifyPaymentRequest): Promise<VerifyPaymentResult> {
  if (!isSupabaseConfigured) {
    return { result: null, errorMessage: null } // demo mode — caller handles
  }
  const { data, error } = await supabase.functions.invoke('verify-payment', {
    body: req,
  })
  if (error) {
    return { result: null, errorMessage: friendlyPaymentError(error.message) }
  }
  return { result: data as VerifyPaymentResponse, errorMessage: null }
}

function friendlyPaymentError(raw: string | undefined): string {
  const msg = raw ?? ''
  if (msg.includes('razorpay_not_configured')) {
    return 'Online payment is not enabled yet — our team will contact you to confirm this order.'
  }
  if (msg.includes('razorpay_auth_failed')) {
    return 'The payment gateway rejected our credentials — please contact us if you were charged.'
  }
  if (msg.includes('invalid_signature')) {
    return 'We could not verify your payment — if money left your account it will be auto-refunded by your bank. Please contact us before retrying.'
  }
  if (msg.includes('payment_not_captured')) {
    return 'The payment did not complete (it was not captured) — your order stays unpaid. You can retry the payment.'
  }
  if (msg.includes('payment_amount_mismatch') || msg.includes('payment_order_mismatch')) {
    return 'Payment details did not match this order — nothing was marked paid. Please contact us if you were charged.'
  }
  if (msg.includes('duplicate_payment')) {
    return 'This order is already paid — no extra payment was accepted. Please contact us if you were charged twice.'
  }
  if (msg.includes('order_not_payable') || msg.includes('order_not_found')) {
    return 'This order can no longer be paid online — please place a new order or contact us.'
  }
  if (msg.includes('rate_limited')) {
    return 'Too many payment attempts — please wait a minute and try again.'
  }
  if (msg.includes('order_invalid_amount')) {
    return 'This order has an invalid amount — please contact us. Nothing was charged.'
  }
  return 'The payment could not be processed — please try again in a moment.'
}
