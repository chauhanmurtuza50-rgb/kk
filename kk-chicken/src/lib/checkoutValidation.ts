/**
 * M3 checkout validation — PURE functions (no React, no DOM, no fetch).
 * Shared shape with the server re-validation in
 * supabase/functions/_lib/validate.ts — the server NEVER trusts this file;
 * it re-implements every rule (§4.2, §7).
 */

import { isValidIndianPhone, isValidPincode } from './validation'
import type { CheckoutAddress } from '@/types/domain'

/** FINAL owner weight rules (v4) — mirrored server-side */
export const MIN_PER_PRODUCT_G = 1000
export const MAX_PER_PRODUCT_G = 30000
export const MAX_CART_G = 30000
/** ₹ per actual driving kilometre */
export const DELIVERY_FEE_PER_KM = 8
/** maximum actual driving road distance */
export const MAX_DELIVERY_KM = 30

export interface FieldErrors {
  name?: string
  phone?: string
  house?: string
  street?: string
  landmark?: string
  pincode?: string
  pin?: string
  slot?: string
}

const NAME_REGEX = /^[a-zA-Z][a-zA-Z .'-]{1,59}$/

export function validateName(value: string): string | undefined {
  const name = value.trim()
  if (!name) return 'Full name is required.'
  if (!NAME_REGEX.test(name)) {
    return 'Enter a valid name (letters, spaces, dots, hyphens — 2 to 60 characters).'
  }
  return undefined
}

export function validatePhone(value: string): string | undefined {
  const phone = value.replace(/\s|-/g, '')
  if (!phone) return 'Mobile number is required.'
  if (!isValidIndianPhone(phone)) {
    return 'Enter a valid 10-digit Indian mobile number starting with 6-9.'
  }
  return undefined
}

export function validateHouse(value: string): string | undefined {
  const house = value.trim()
  if (!house) return 'House / building / flat details are required.'
  if (house.length < 2 || house.length > 120) {
    return 'House details must be 2 to 120 characters.'
  }
  return undefined
}

export function validateStreet(value: string): string | undefined {
  const street = value.trim()
  if (!street) return 'Street / area / locality is required.'
  if (street.length < 3 || street.length > 160) {
    return 'Street / area must be 3 to 160 characters.'
  }
  return undefined
}

export function validateLandmark(value: string): string | undefined {
  const landmark = value.trim()
  if (landmark.length > 100) return 'Landmark must be at most 100 characters.'
  return undefined
}

export function validatePincode(value: string): string | undefined {
  const pin = value.trim()
  if (!pin) return 'Pincode is required.'
  if (!isValidPincode(pin)) return 'Enter a valid 6-digit pincode.'
  return undefined
}

/** India bounding box — rejects pins dropped far outside the service country */
export function isWithinIndia(lat: number, lng: number): boolean {
  return lat >= 6 && lat <= 36 && lng >= 67 && lng <= 98
}

export function validatePin(
  pin: { lat: number; lng: number } | null,
): string | undefined {
  if (!pin) return 'Choose your delivery location on the map.'
  if (
    !Number.isFinite(pin.lat) ||
    !Number.isFinite(pin.lng) ||
    !isWithinIndia(pin.lat, pin.lng)
  ) {
    return 'Delivery location is outside our service country — pick the pin on the map again.'
  }
  return undefined
}

export function validateSlotId(slotId: string): string | undefined {
  if (!slotId) return 'Choose a delivery slot.'
  return undefined
}

export function trimAddress(a: CheckoutAddress): CheckoutAddress {
  return {
    house: a.house.trim(),
    street: a.street.trim(),
    landmark: a.landmark.trim(),
    pincode: a.pincode.trim(),
  }
}

/**
 * Compose the one-string delivery address persisted with the order.
 * (Pure display/audit — routing uses the pin coordinates.)
 */
export function composeDeliveryAddress(a: CheckoutAddress): string {
  const parts = [a.house, a.street]
  if (a.landmark) parts.push(`Landmark: ${a.landmark}`)
  parts.push(`PIN ${a.pincode}`)
  return parts.filter(Boolean).join(', ')
}

/**
 * Display-only fee estimate rule check (owner example):
 * 6.5 KM -> ₹52 and 7.3 KM -> ₹58 (round-half-up to the nearest rupee).
 * The client NEVER SENDS this number — the server recomputes it (§7).
 */
export function estimateDeliveryFee(distanceKm: number): number {
  return Math.round(distanceKm * DELIVERY_FEE_PER_KM)
}
