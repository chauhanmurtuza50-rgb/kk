/**
 * M3 checkout validation — PURE functions (no React, no DOM, no fetch).
 * Mirrored by the server re-validation in
 * supabase/functions/_lib/rules.ts — the server NEVER trusts this file;
 * it re-implements every rule (§4.2, §7).
 *
 * PINCODE FLOW (owner product decision): no GPS, no map, no geocoding —
 * the customer types the full address; the delivery charge comes from the
 * admin-configured delivery_areas row for the pincode (server-side).
 */

import { isValidIndianPhone, isValidPincode } from './validation'
import type { CheckoutAddress } from '@/types/domain'

/** FINAL owner weight rules (v4) — mirrored server-side */
export const MIN_PER_PRODUCT_G = 1000
export const MAX_PER_PRODUCT_G = 30000
export const MAX_CART_G = 30000

export interface FieldErrors {
  name?: string
  phone?: string
  house?: string
  street?: string
  area?: string
  city?: string
  state?: string
  landmark?: string
  pincode?: string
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

/** Area / locality — required in the pincode flow (letters, digits, common punctuation) */
export function validateArea(value: string): string | undefined {
  const area = value.trim()
  if (!area) return 'Area / locality is required.'
  if (!/^[a-zA-Z0-9][a-zA-Z0-9 .,&()\/-]{1,79}$/.test(area)) {
    return 'Enter a valid area / locality (2 to 80 characters).'
  }
  return undefined
}

export function validateCity(value: string): string | undefined {
  const city = value.trim()
  if (!city) return 'City is required.'
  if (!/^[a-zA-Z][a-zA-Z .'-]{1,49}$/.test(city)) {
    return 'Enter a valid city name (2 to 50 characters).'
  }
  return undefined
}

export function validateState(value: string): string | undefined {
  const state = value.trim()
  if (!state) return 'State is required.'
  if (!/^[a-zA-Z][a-zA-Z .'-]{1,49}$/.test(state)) {
    return 'Enter a valid state name (2 to 50 characters).'
  }
  return undefined
}

export function validatePincode(value: string): string | undefined {
  const pin = value.trim()
  if (!pin) return 'Pincode is required.'
  if (!isValidPincode(pin)) return 'Enter a valid 6-digit pincode.'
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
    area: a.area.trim(),
    city: a.city.trim(),
    state: a.state.trim(),
    landmark: a.landmark.trim(),
    pincode: a.pincode.trim(),
  }
}
