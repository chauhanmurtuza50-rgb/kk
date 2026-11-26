/**
 * Client-side validation helpers (Architecture §4.5, §9 lib/).
 * These are UX conveniences ONLY — every rule is re-enforced server-side in
 * the edge functions; the client is never trusted (§4.2).
 */

/** 10-digit Indian mobile: starts 6-9 (§4.5) */
export const PHONE_REGEX = /^[6-9]\d{9}$/

export function isValidIndianPhone(phone: string): boolean {
  return PHONE_REGEX.test(phone.trim())
}

/** 6-digit Indian pincode */
export const PINCODE_REGEX = /^\d{6}$/

export function isValidPincode(pincode: string): boolean {
  return PINCODE_REGEX.test(pincode.trim())
}

/**
 * Snap a requested weight to the product's step grid and clamp to
 * [min_weight_g, max_weight_g]. Mirrors the server rule (§4.5: weights
 * snapped to step_g) so the cart shows what the server will actually accept.
 */
export function snapWeight(
  requestedG: number,
  stepG: number,
  minWeightG: number,
  maxWeightG: number,
): number {
  const safeStep = stepG > 0 ? stepG : 250
  const snapped = Math.round(requestedG / safeStep) * safeStep
  return Math.min(maxWeightG, Math.max(minWeightG, snapped))
}

/** Address length cap (§4.5 input validation) — UI-side pre-check */
export const ADDRESS_MAX_LENGTH = 500

export function isValidAddress(address: string): boolean {
  const trimmed = address.trim()
  return trimmed.length >= 10 && trimmed.length <= ADDRESS_MAX_LENGTH
}
