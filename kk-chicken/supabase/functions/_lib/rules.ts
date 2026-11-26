/**
 * KK Chicken — shared business rules for edge functions (M3).
 * PURE TypeScript: no Deno APIs, no fetch, no DOM — testable with bun/node
 * (scripts/test-checkout-logic.ts) and importable from Deno edge functions.
 *
 * Server-side authority: the browser sends only product ids + weights +
 * contact/address fields; ALL pricing, weight validation and fees are
 * computed here (§4.2, §7).
 */

// ---------------------------------------------------------------------------
// FINAL owner weight rules (v4) — mirrors src/lib/checkoutValidation.ts
// ---------------------------------------------------------------------------
export const MIN_PER_PRODUCT_G = 1000
export const MAX_PER_PRODUCT_G = 30000
export const MAX_CART_G = 30000

// ---------------------------------------------------------------------------
// Delivery business rules (owner-confirmed, stored in store_settings as data;
// these constants are the fallback/validation bounds)
// ---------------------------------------------------------------------------
export const DELIVERY_FEE_PER_KM = 8
export const MAX_DELIVERY_KM = 30
/** cache TTL for successful quotes */
export const QUOTE_OK_TTL_MINUTES = 30
/** cache TTL for failed quotes (Google cost control, shorter) */
export const QUOTE_FAIL_TTL_MINUTES = 5
/** best-effort per-IP rate limit (quote endpoint) */
export const QUOTE_RATE_LIMIT = 12
export const QUOTE_RATE_WINDOW_MS = 60_000

export interface ValidatedItem {
  product_id: string
  product_name: string
  weight_g: number
  price_per_kg: number
  line_total: number
}

export interface ProductRow {
  id: string
  name: string
  price_per_kg: number
  min_weight_g: number
  step_g: number
  max_weight_g: number
  is_active: boolean
  stock_status: string
}

/**
 * Authoritative cart validation + pricing (FINAL rules v4):
 *  - every selected product: weight snapped to the step grid, 1000–30000 g;
 *  - combined cart ≤ 30000 g;
 *  - product active, priced (> 0) and in stock;
 *  - prices come ONLY from the DB rows passed in.
 * Returns a message string on the first violation, or null when valid.
 */
export function validateAndPriceItems(
  items: { product_id: string; weight_g: number }[],
  products: ProductRow[],
): { items: ValidatedItem[]; subtotal: number } | { error: string } {
  if (!Array.isArray(items) || items.length === 0) {
    return { error: 'invalid_items: cart is empty' }
  }
  if (items.length > 5) {
    return { error: 'invalid_items: too many items' }
  }
  const seen = new Set<string>()
  const validated: ValidatedItem[] = []
  let subtotal = 0

  for (const item of items) {
    if (!item || typeof item.product_id !== 'string' || typeof item.weight_g !== 'number') {
      return { error: 'invalid_items: malformed item' }
    }
    if (seen.has(item.product_id)) {
      return { error: 'invalid_items: duplicate product' }
    }
    seen.add(item.product_id)

    const product = products.find((p) => p.id === item.product_id)
    if (!product) return { error: 'product_unavailable: unknown product' }
    if (!product.is_active) return { error: 'product_unavailable: inactive' }
    if (!(product.price_per_kg > 0)) return { error: 'product_unavailable: price not set' }
    if (product.stock_status === 'out_of_stock') {
      return { error: 'product_unavailable: out of stock' }
    }

    const step = product.step_g > 0 ? product.step_g : 250
    // snap to the step grid (server decides the final weight)
    const snapped = Math.round(item.weight_g / step) * step
    if (snapped !== item.weight_g) {
      return { error: `invalid_items: weight not on ${step} g grid for ${product.name}` }
    }
    // FINAL rules: per-product window [1 KG, 30 KG] — DB columns are advisory
    if (item.weight_g < MIN_PER_PRODUCT_G || item.weight_g > MAX_PER_PRODUCT_G) {
      return {
        error: `invalid_items: ${product.name} must be between 1 KG and 30 KG`,
      }
    }

    // line_total = (₹ per kg) × (grams) / 1000, rounded to the paisa
    const line_total = Math.round((product.price_per_kg * item.weight_g) / 10) / 100
    subtotal += line_total
    validated.push({
      product_id: product.id,
      product_name: product.name,
      weight_g: item.weight_g,
      price_per_kg: product.price_per_kg,
      line_total,
    })
  }

  const totalWeight = validated.reduce((sum, i) => sum + i.weight_g, 0)
  if (totalWeight > MAX_CART_G) {
    return { error: 'invalid_items: combined cart exceeds 30 KG' }
  }
  return { items: validated, subtotal: Math.round(subtotal * 100) / 100 }
}

/** ₹ per actual driving km, rounded to the nearest rupee (6.5 km → ₹52, 7.3 km → ₹58) */
export function deliveryFeeForDistance(distanceKm: number, ratePerKm = DELIVERY_FEE_PER_KM): number {
  return Math.round(distanceKm * ratePerKm)
}

/** > 30 KM actual driving distance is rejected (FINAL rule) */
export function isWithinRadius(distanceKm: number, maxKm = MAX_DELIVERY_KM): boolean {
  return distanceKm <= maxKm
}

// ---------------------------------------------------------------------------
// Quote cache key (delivery_quotes.quote_key, §3.7):
//   pin mode:    "pin:<lat>,<lng>" on a ~11 m grid (4 decimal places)
//   address mode: sha256 of the normalized address string
// ---------------------------------------------------------------------------
export function pinQuoteKey(lat: number, lng: number): string {
  return `pin:${lat.toFixed(4)},${lng.toFixed(4)}`
}

export function normalizeAddressParts(parts: {
  house: string
  street: string
  landmark?: string
  pincode: string
}): string {
  return [parts.house, parts.street, parts.landmark ?? '', parts.pincode]
    .map((p) => (p ?? '').toLowerCase().replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('|')
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export async function addressQuoteKey(parts: {
  house: string
  street: string
  landmark?: string
  pincode: string
}): Promise<string> {
  return `addr:${await sha256Hex(normalizeAddressParts(parts))}`
}

// ---------------------------------------------------------------------------
// Customer input validation (server-side re-check of every field, §7)
// ---------------------------------------------------------------------------
const NAME_REGEX = /^[a-zA-Z][a-zA-Z .'-]{1,59}$/
const PHONE_REGEX = /^[6-9]\d{9}$/
const PINCODE_REGEX = /^\d{6}$/

export interface CustomerInput {
  customer_name: string
  customer_phone: string
  house: string
  street: string
  landmark: string
  pincode: string
  pin: { lat: number; lng: number }
  delivery_slot_id: string
}

export function validateCustomerInput(
  body: unknown,
): { input: CustomerInput } | { error: string } {
  if (typeof body !== 'object' || body === null) return { error: 'invalid_input: body' }
  const b = body as Record<string, unknown>

  const name = typeof b.customer_name === 'string' ? b.customer_name.trim() : ''
  if (!NAME_REGEX.test(name)) return { error: 'invalid_input: name' }

  const phone = typeof b.customer_phone === 'string' ? b.customer_phone.replace(/[\s-]/g, '') : ''
  if (!PHONE_REGEX.test(phone)) return { error: 'invalid_input: phone' }

  const house = typeof b.house === 'string' ? b.house.trim() : ''
  if (house.length < 2 || house.length > 120) return { error: 'invalid_input: house' }

  const street = typeof b.street === 'string' ? b.street.trim() : ''
  if (street.length < 3 || street.length > 160) return { error: 'invalid_input: street' }

  const landmark = typeof b.landmark === 'string' ? b.landmark.trim() : ''
  if (landmark.length > 100) return { error: 'invalid_input: landmark' }

  const pincode = typeof b.pincode === 'string' ? b.pincode.trim() : ''
  if (!PINCODE_REGEX.test(pincode)) return { error: 'invalid_input: pincode' }

  const pin = b.pin as { lat: number; lng: number } | undefined
  if (
    !pin ||
    typeof pin.lat !== 'number' ||
    typeof pin.lng !== 'number' ||
    !Number.isFinite(pin.lat) ||
    !Number.isFinite(pin.lng) ||
    pin.lat < 6 ||
    pin.lat > 36 ||
    pin.lng < 67 ||
    pin.lng > 98
  ) {
    return { error: 'invalid_input: pin' }
  }

  const slot = typeof b.delivery_slot_id === 'string' ? b.delivery_slot_id : ''
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slot)) {
    return { error: 'invalid_input: slot' }
  }

  return {
    input: {
      customer_name: name,
      customer_phone: phone,
      house,
      street,
      landmark,
      pincode,
      pin: { lat: pin.lat, lng: pin.lng },
      delivery_slot_id: slot,
    },
  }
}

// ---------------------------------------------------------------------------
// Internal Order ID — human-friendly reference generated for EVERY order
// (owner rule §1). Format: <prefix>-<YYMMDD>-<4 random A-Z0-9>, e.g.
// KK-241124-7F3K. Uniqueness enforced by the UNIQUE column + retry loop in
// create-order.
// ---------------------------------------------------------------------------
export function generateOrderNumber(prefix: string, now = new Date()): string {
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000) // UTC+5:30 (IST)
  const yy = String(ist.getUTCFullYear()).slice(-2)
  const mm = String(ist.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(ist.getUTCDate()).padStart(2, '0')
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // no ambiguous 0/O/1/I
  let suffix = ''
  for (let i = 0; i < 4; i++) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)]
  }
  const safePrefix = (prefix || 'KK').replace(/[^A-Za-z0-9-]/g, '').slice(0, 6) || 'KK'
  return `${safePrefix.toUpperCase()}-${yy}${mm}${dd}-${suffix}`
}

/** today's date (YYYY-MM-DD) in IST — same-day delivery business rule */
export function todayIst(now = new Date()): string {
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000)
  return ist.toISOString().slice(0, 10)
}

/**
 * One-string delivery address persisted with the order: typed parts plus the
 * Google-resolved formatted address (audit display only — routing uses the
 * pin coordinates).
 */
export function composeDeliveryAddressSafe(parts: {
  house: string
  street: string
  landmark: string
  pincode: string
  formatted: string | null
}): string {
  const typed = [
    parts.house,
    parts.street,
    parts.landmark ? `Landmark: ${parts.landmark}` : '',
    `PIN ${parts.pincode}`,
  ]
    .filter(Boolean)
    .join(', ')
  return parts.formatted ? `${typed} (${parts.formatted})` : typed
}
