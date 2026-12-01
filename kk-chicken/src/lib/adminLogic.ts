/**
 * M6 — Pure admin-panel logic (no I/O). Separated from adminData.ts the same
 * way the edge functions separate _lib/rules.ts from their handlers, so every
 * security-relevant rule is unit-testable (scripts/test-admin-logic.ts).
 *
 * INVARIANTS enforced here and by every caller:
 *  1. Admin order-status transitions NEVER enter 'paid' — only the M4
 *     verify-payment / razorpay-webhook atomic gate may set status='paid'.
 *  2. Admin code NEVER writes payment_status, razorpay_* columns, subtotal,
 *     delivery_fee or total (money + payment state belong to the edge fns).
 *  3. Price edits are validated (range, decimals) before any DB call.
 *  4. Slot edits are validated (times, capacity) before any DB call.
 *  5. store_settings writes touch ONLY whitelisted safe columns.
 */

import type { OrderStatus } from '@/types/domain'

// ---------------------------------------------------------------------------
// Order status transitions (M6 §5 — "valid transitions")
// ---------------------------------------------------------------------------
// The 'paid' state is entered ONLY by the Razorpay verification paths (M4).
// 'cancelled' is allowed from every active state; delivered/cancelled are
// terminal. pending_payment orders may be cancelled by the admin (M4 keeps
// them unpayable afterwards: create-razorpay-order / verify-payment gate on
// status='pending_payment' AND payment_status='unpaid').
// ---------------------------------------------------------------------------

export const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending_payment: ['cancelled'],
  paid: ['confirmed', 'cancelled'],
  confirmed: ['preparing', 'cancelled'],
  preparing: ['out_for_delivery', 'cancelled'],
  out_for_delivery: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
}

/** Statuses shown as "awaiting processing" on the dashboard */
export const AWAITING_PROCESSING_STATUSES: OrderStatus[] = ['paid', 'confirmed', 'preparing']

export function canTransitionOrderStatus(from: OrderStatus, to: OrderStatus): boolean {
  if (to === 'paid') return false // INVARIANT 1 — never, from any state
  return ORDER_STATUS_TRANSITIONS[from]?.includes(to) ?? false
}

/**
 * The exact payload admin code may write to an order: status and NOTHING
 * else (INVARIANT 2). updateOrderStatus() builds its DB call from this list.
 */
export const ADMIN_ORDER_WRITABLE_COLUMNS = ['status'] as const

// ---------------------------------------------------------------------------
// Price validation (M6 §3) — shared by the Products page and its tests.
// ---------------------------------------------------------------------------

export const MIN_PRICE_PER_KG = 1
export const MAX_PRICE_PER_KG = 10_000

export interface PriceValidation {
  ok: boolean
  /** validated value in rupees (2-decimal safe) when ok, else null */
  value: number | null
  error: string | null
}

/**
 * Parse & validate a per-kg price typed by the admin.
 * - accepts "400", "400.5", "400.50", leading/trailing spaces
 * - rejects non-numeric, <= 0, > 10000, more than 2 decimals
 */
export function validatePricePerKg(raw: string): PriceValidation {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: false, value: null, error: 'Enter a price.' }
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    return { ok: false, value: null, error: 'Use digits only, e.g. 400 or 400.50.' }
  }
  const value = Number(trimmed)
  if (!Number.isFinite(value)) {
    return { ok: false, value: null, error: 'Enter a valid number.' }
  }
  if (value < MIN_PRICE_PER_KG) {
    return { ok: false, value: null, error: `Price must be at least ₹${MIN_PRICE_PER_KG}/kg.` }
  }
  if (value > MAX_PRICE_PER_KG) {
    return { ok: false, value: null, error: `Price cannot exceed ₹${MAX_PRICE_PER_KG}/kg.` }
  }
  const decimals = trimmed.includes('.') ? trimmed.split('.')[1] : ''
  if (decimals.length > 2) {
    return { ok: false, value: null, error: 'Use at most 2 decimal places.' }
  }
  // normalize through string to avoid 400.305-style float drift
  return { ok: true, value: Math.round(value * 100) / 100, error: null }
}

/** true when the stored price is still the seed placeholder (owner not set) */
export function isPriceUnset(pricePerKg: number): boolean {
  return pricePerKg <= 0
}

// ---------------------------------------------------------------------------
// Slot validation (M6 §4)
// ---------------------------------------------------------------------------

export const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/
export const MIN_SLOT_CAPACITY = 1
export const MAX_SLOT_CAPACITY = 500
export const MAX_SLOT_LABEL_LENGTH = 60

export interface SlotInput {
  label: string
  start_time: string
  end_time: string
  max_orders: number
}

export interface SlotValidation {
  ok: boolean
  value: SlotInput | null
  error: string | null
}

/**
 * Validate a slot form. Structural rules mirror the DB constraints
 * (0001_schema.sql): end_time > start_time, max_orders > 0.
 */
export function validateSlotInput(
  labelRaw: string,
  startRaw: string,
  endRaw: string,
  capacityRaw: string,
): SlotValidation {
  const label = labelRaw.trim()
  if (!label) return { ok: false, value: null, error: 'Enter a slot name.' }
  if (label.length > MAX_SLOT_LABEL_LENGTH) {
    return { ok: false, value: null, error: `Slot name must be at most ${MAX_SLOT_LABEL_LENGTH} characters.` }
  }
  if (!TIME_PATTERN.test(startRaw.trim())) {
    return { ok: false, value: null, error: 'Start time must be HH:MM (24-hour).' }
  }
  if (!TIME_PATTERN.test(endRaw.trim())) {
    return { ok: false, value: null, error: 'End time must be HH:MM (24-hour).' }
  }
  const start = startRaw.trim()
  const end = endRaw.trim()
  if (end <= start) {
    return { ok: false, value: null, error: 'End time must be after the start time.' }
  }
  const capacity = Number(capacityRaw.trim())
  if (!Number.isInteger(capacity) || capacity < MIN_SLOT_CAPACITY || capacity > MAX_SLOT_CAPACITY) {
    return {
      ok: false,
      value: null,
      error: `Max orders must be a whole number between ${MIN_SLOT_CAPACITY} and ${MAX_SLOT_CAPACITY}.`,
    }
  }
  return { ok: true, value: { label, start_time: start, end_time: end, max_orders: capacity }, error: null }
}

/**
 * Guard for capacity edits: the new capacity may be lowered freely (it only
 * gates NEW bookings — create-order enforces per-slot daily capacity), but
 * the UI uses this to warn the admin when today's bookings already exceed it.
 */
export function capacityBelowBookings(newCapacity: number, bookedToday: number): boolean {
  return newCapacity < bookedToday
}

// ---------------------------------------------------------------------------
// "Today" in the shop's timezone (Asia/Kolkata) — dashboard + orders filters.
// en-CA yields YYYY-MM-DD deterministically.
// ---------------------------------------------------------------------------

export const SHOP_TIMEZONE = 'Asia/Kolkata'

export function istDateString(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: SHOP_TIMEZONE }).format(now)
}

// ---------------------------------------------------------------------------
// Dashboard grouping (M6 §2)
// ---------------------------------------------------------------------------

export interface TodaySummary {
  count: number
  paidRevenue: number
  pendingCount: number
}

/** Group today's fetched order rows into the overview numbers. */
export function summarizeTodayOrders(
  rows: { total: number; status: OrderStatus; payment_status: string }[],
): TodaySummary {
  let paidRevenue = 0
  let pendingCount = 0
  for (const row of rows) {
    if (row.payment_status === 'paid') paidRevenue += row.total
    if (row.status === 'pending_payment') pendingCount += 1
  }
  return { count: rows.length, paidRevenue: Math.round(paidRevenue * 100) / 100, pendingCount }
}

// ---------------------------------------------------------------------------
// store_settings write whitelist (M6 §6, extended by FINAL corrections) —
// INVARIANT 5. delivery_fee_rate_per_km and max_delivery_radius_km are now
// owner-editable (owner request: "change delivery charges and relevant
// delivery settings") — each write must pass validateDeliveryFeeRate /
// validateDeliveryRadius below, and every new order is still re-priced
// SERVER-SIDE by create-order/quote-delivery from these columns.
// min_order_g and order_prefix stay fixed (M3 business rules: 1 KG, "KK").
// The private origin columns (shop_address_private/shop_lat/shop_lng) are
// likewise excluded — never read, never written by the admin frontend.
// ---------------------------------------------------------------------------

export const STORE_SETTINGS_WRITABLE_COLUMNS = [
  'is_open',
  'order_cutoff_minutes',
  'owner_display_phone',
  'delivery_fee_rate_per_km',
  'max_delivery_radius_km',
] as const

export const MIN_ORDER_CUTOFF_MINUTES = 15
export const MAX_ORDER_CUTOFF_MINUTES = 720

export interface CutoffValidation {
  ok: boolean
  value: number | null
  error: string | null
}

/** Validate the order cutoff input; empty string clears it (allowed = NULL). */
export function validateOrderCutoff(raw: string): CutoffValidation {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: true, value: null, error: null } // clear
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, value: null, error: 'Enter whole minutes, or leave empty to disable.' }
  }
  const value = Number(trimmed)
  if (value < MIN_ORDER_CUTOFF_MINUTES || value > MAX_ORDER_CUTOFF_MINUTES) {
    return {
      ok: false,
      value: null,
      error: `Cutoff must be between ${MIN_ORDER_CUTOFF_MINUTES} and ${MAX_ORDER_CUTOFF_MINUTES} minutes.`,
    }
  }
  return { ok: true, value, error: null }
}

export const OWNER_PHONE_PATTERN = /^[6-9]\d{9}$/

export interface OwnerPhoneValidation {
  ok: boolean
  value: string | null
  error: string | null
}

/** Validate the optional display phone; empty string clears it. */
export function validateOwnerDisplayPhone(raw: string): OwnerPhoneValidation {
  const trimmed = raw.replace(/[\s-]/g, '')
  if (!trimmed) return { ok: true, value: null, error: null }
  if (!/^\+?\d{10,12}$/.test(trimmed) || !OWNER_PHONE_PATTERN.test(trimmed.replace(/^\+91/, ''))) {
    return { ok: false, value: null, error: 'Enter a valid 10-digit Indian mobile number.' }
  }
  return { ok: true, value: trimmed, error: null }
}

// ---------------------------------------------------------------------------
// Delivery charges (FINAL corrections — owner-editable, validated)
// ---------------------------------------------------------------------------

export const MIN_DELIVERY_FEE_PER_KM = 0
export const MAX_DELIVERY_FEE_PER_KM = 500
export const MIN_DELIVERY_RADIUS_KM = 1
export const MAX_DELIVERY_RADIUS_KM = 100

export interface DeliveryFeeRateValidation {
  ok: boolean
  value: number | null
  error: string | null
}

/**
 * Parse & validate the delivery fee per KM typed by the admin.
 * Accepts "0" (free delivery), "8", "8.5", "8.50"; rejects non-numeric,
 * negative, > 500, more than 2 decimals. create-order re-prices every order
 * server-side from this column, so a change affects NEW orders only.
 */
export function validateDeliveryFeeRate(raw: string): DeliveryFeeRateValidation {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: false, value: null, error: 'Enter the delivery fee per KM (0 for free).' }
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    return { ok: false, value: null, error: 'Use digits only, e.g. 8 or 8.50.' }
  }
  const value = Number(trimmed)
  if (!Number.isFinite(value)) return { ok: false, value: null, error: 'Enter a valid number.' }
  if (value < MIN_DELIVERY_FEE_PER_KM) {
    return { ok: false, value: null, error: 'The fee cannot be negative.' }
  }
  if (value > MAX_DELIVERY_FEE_PER_KM) {
    return {
      ok: false,
      value: null,
      error: `Fee cannot exceed ₹${MAX_DELIVERY_FEE_PER_KM} per KM.`,
    }
  }
  const decimals = trimmed.includes('.') ? trimmed.split('.')[1] : ''
  if (decimals.length > 2) {
    return { ok: false, value: null, error: 'Use at most 2 decimal places.' }
  }
  return { ok: true, value: Math.round(value * 100) / 100, error: null }
}

export interface DeliveryRadiusValidation {
  ok: boolean
  value: number | null
  error: string | null
}

/** Validate the max delivery radius (whole KM, 1–100). */
export function validateDeliveryRadius(raw: string): DeliveryRadiusValidation {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: false, value: null, error: 'Enter the maximum delivery radius in KM.' }
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, value: null, error: 'Use whole kilometres, e.g. 30.' }
  }
  const value = Number(trimmed)
  if (value < MIN_DELIVERY_RADIUS_KM || value > MAX_DELIVERY_RADIUS_KM) {
    return {
      ok: false,
      value: null,
      error: `Radius must be between ${MIN_DELIVERY_RADIUS_KM} and ${MAX_DELIVERY_RADIUS_KM} KM.`,
    }
  }
  return { ok: true, value, error: null }
}

// ---------------------------------------------------------------------------
// Delivery-area validation (PINCODE FLOW — areas ARE the coverage whitelist:
// an order is servable only when an ACTIVE area matches the customer pincode
// and the owner has configured its delivery_charge).
// ---------------------------------------------------------------------------

export const MAX_AREA_NAME_LENGTH = 80

/**
 * Parse & validate the admin-configured delivery charge (INR) for an area.
 * Same numeric rules as validateDeliveryFeeRate (0 allowed = free delivery,
 * max ₹500, at most 2 decimals) — the value is stored in
 * delivery_areas.delivery_charge and applied server-side at order time.
 */
export function validateAreaCharge(raw: string): DeliveryFeeRateValidation {
  const trimmed = raw.trim()
  if (!trimmed) {
    return { ok: false, value: null, error: 'Enter the delivery charge in ₹ (0 for free delivery).' }
  }
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    return { ok: false, value: null, error: 'Use digits only, e.g. 40 or 49.50.' }
  }
  const value = Number(trimmed)
  if (!Number.isFinite(value)) return { ok: false, value: null, error: 'Enter a valid number.' }
  if (value < MIN_DELIVERY_FEE_PER_KM) {
    return { ok: false, value: null, error: 'The charge cannot be negative.' }
  }
  if (value > MAX_DELIVERY_FEE_PER_KM) {
    return {
      ok: false,
      value: null,
      error: `Charge cannot exceed ₹${MAX_DELIVERY_FEE_PER_KM}.`,
    }
  }
  const decimals = trimmed.includes('.') ? trimmed.split('.')[1] : ''
  if (decimals.length > 2) {
    return { ok: false, value: null, error: 'Use at most 2 decimal places.' }
  }
  return { ok: true, value: Math.round(value * 100) / 100, error: null }
}

export function validateAreaInput(
  nameRaw: string,
  pincodeRaw: string,
  chargeRaw: string,
): {
  ok: boolean
  value: { area_name: string; pincode: string; delivery_charge: number } | null
  error: string | null
} {
  const area_name = nameRaw.trim()
  if (!area_name) return { ok: false, value: null, error: 'Enter an area name.' }
  if (area_name.length > MAX_AREA_NAME_LENGTH) {
    return { ok: false, value: null, error: `Area name must be at most ${MAX_AREA_NAME_LENGTH} characters.` }
  }
  const pincode = pincodeRaw.trim()
  if (!/^\d{6}$/.test(pincode)) {
    return { ok: false, value: null, error: 'Enter the 6-digit pincode this area covers.' }
  }
  const charge = validateAreaCharge(chargeRaw)
  if (!charge.ok || charge.value === null) {
    return { ok: false, value: null, error: charge.error }
  }
  return { ok: true, value: { area_name, pincode, delivery_charge: charge.value }, error: null }
}
