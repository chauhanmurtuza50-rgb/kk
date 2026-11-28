/**
 * KK Chicken — shared Google client for edge functions (M3, §4.3).
 *
 * ALL Google API calls live here. The API key is an edge-function secret
 * (GOOGLE_MAPS_API_KEY) — it NEVER reaches the frontend. Shop coordinates
 * come from store_settings (private table) and are NEVER returned in any
 * response payload.
 *
 * APIs:
 *  - Geocoding API: forward (address → coordinates) and reverse (pin → address)
 *  - Routes API: computeRoutes, travelMode DRIVE, actual road distance only.
 *    Straight-line/Haversine distance is NEVER used anywhere in this project.
 */

import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  QUOTE_FAIL_TTL_MINUTES,
  QUOTE_OK_TTL_MINUTES,
  addressQuoteKey,
  deliveryFeeForDistance,
  isWithinRadius,
  pinQuoteKey,
} from './rules.ts'

export interface StoreSettings {
  shop_lat: number | null
  shop_lng: number | null
  delivery_fee_rate_per_km: number
  max_delivery_radius_km: number
  order_prefix: string
  is_open: boolean
}

export async function getStoreSettings(admin: SupabaseClient): Promise<StoreSettings | null> {
  const { data, error } = await admin
    .from('store_settings')
    .select(
      'shop_lat, shop_lng, delivery_fee_rate_per_km, max_delivery_radius_km, order_prefix, is_open',
    )
    .eq('id', 1)
    .maybeSingle()
  if (error || !data) return null
  return {
    shop_lat: data.shop_lat === null ? null : Number(data.shop_lat),
    shop_lng: data.shop_lng === null ? null : Number(data.shop_lng),
    delivery_fee_rate_per_km: Number(data.delivery_fee_rate_per_km),
    max_delivery_radius_km: Number(data.max_delivery_radius_km),
    order_prefix: data.order_prefix as string,
    is_open: Boolean(data.is_open),
  }
}

// ---------------------------------------------------------------------------
// Geocoding API
// ---------------------------------------------------------------------------
export interface GeocodeResult {
  lat: number
  lng: number
  place_id: string
  formatted_address: string
}

export async function geocodeAddress(
  parts: { house: string; street: string; landmark?: string; pincode: string },
  apiKey: string,
): Promise<GeocodeResult | null> {
  const query = [parts.house, parts.street, parts.landmark, parts.pincode]
    .filter(Boolean)
    .map((p) => (p ?? "").trim())
    .join(', ')
  const url = new URL('https://maps.googleapis.com/maps/api/geocode/json')
  url.searchParams.set('address', query)
  url.searchParams.set('region', 'in')
  url.searchParams.set('key', apiKey)
  const res = await fetch(url, { method: 'GET' })
  if (!res.ok) return null
  const data = await res.json()
  const first = data?.results?.[0]
  if (data?.status !== 'OK' || !first?.geometry?.location) return null
  return {
    lat: Number(first.geometry.location.lat),
    lng: Number(first.geometry.location.lng),
    place_id: String(first.place_id ?? ''),
    formatted_address: String(first.formatted_address ?? query),
  }
}

export async function reverseGeocode(
  lat: number,
  lng: number,
  apiKey: string,
): Promise<GeocodeResult | null> {
  const url = new URL('https://maps.googleapis.com/maps/api/geocode/json')
  url.searchParams.set('latlng', `${lat},${lng}`)
  url.searchParams.set('region', 'in')
  url.searchParams.set('key', apiKey)
  const res = await fetch(url, { method: 'GET' })
  if (!res.ok) return null
  const data = await res.json()
  const first = data?.results?.[0]
  if (data?.status !== 'OK' || !first) return null
  return {
    lat,
    lng,
    place_id: String(first.place_id ?? ''),
    formatted_address: String(first.formatted_address ?? ''),
  }
}

// ---------------------------------------------------------------------------
// Keyless OpenStreetMap fallbacks (PROD FIX).
//
// WHY: the customer map picker is already keyless (Leaflet + OSM tiles), but
// the quote pipeline used to HARD-depend on Google. When GOOGLE_MAPS_API_KEY
// is invalid/restricted for server-side calls (REQUEST_DENIED, API not
// enabled, referrer-restricted web key), EVERY pin was rejected as
// 'geocode_failed' — checkout became unusable although the pin is valid.
//
// FIX: Google stays FIRST (unchanged behaviour when the key works); these
// keyless OSM services are used only when the Google call fails. Delivery
// rules are untouched: OSRM returns ACTUAL road driving distance (never
// straight-line), the 30 km radius + ₹/km fee logic in rules.ts is unchanged.
// Nominatim usage policy: low volume + identifying User-Agent ( honoured).
// ---------------------------------------------------------------------------

const OSM_TIMEOUT_MS = 8_000
const OSM_UA = 'KK-Chicken-Delivery/1.0 (https://kk-chicken.vercel.app)'

/** Reverse geocode via OSM Nominatim — same shape as reverseGeocode(). */
export async function osmReverseGeocode(
  lat: number,
  lng: number,
): Promise<GeocodeResult | null> {
  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse')
    url.searchParams.set('format', 'jsonv2')
    url.searchParams.set('lat', String(lat))
    url.searchParams.set('lon', String(lng))
    url.searchParams.set('addressdetails', '0')
    const res = await fetch(url, {
      headers: { 'User-Agent': OSM_UA },
      signal: AbortSignal.timeout(OSM_TIMEOUT_MS),
    })
    if (!res.ok) return null
    const data = await res.json()
    const display = typeof data?.display_name === 'string' ? data.display_name : ''
    if (!display) return null
    return {
      lat,
      lng,
      place_id: `osm:${String(data.place_id ?? '0')}`,
      formatted_address: display,
    }
  } catch {
    return null
  }
}

/** Forward geocode via OSM Nominatim — same shape as geocodeAddress(). */
export async function osmGeocodeAddress(
  parts: { house: string; street: string; landmark?: string; pincode: string },
): Promise<GeocodeResult | null> {
  try {
    const query = [parts.house, parts.street, parts.landmark, parts.pincode]
      .filter(Boolean)
      .map((p) => (p ?? "").trim())
      .join(', ')
    const url = new URL('https://nominatim.openstreetmap.org/search')
    url.searchParams.set('q', query)
    url.searchParams.set('format', 'jsonv2')
    url.searchParams.set('limit', '1')
    url.searchParams.set('countrycodes', 'in')
    const res = await fetch(url, {
      headers: { 'User-Agent': OSM_UA },
      signal: AbortSignal.timeout(OSM_TIMEOUT_MS),
    })
    if (!res.ok) return null
    const data = await res.json()
    const first = Array.isArray(data) ? data[0] : null
    const lat = Number(first?.lat)
    const lng = Number(first?.lon)
    if (!first || !Number.isFinite(lat) || !Number.isFinite(lng)) return null
    return {
      lat,
      lng,
      place_id: `osm:${String(first.place_id ?? '0')}`,
      formatted_address: String(first.display_name ?? query),
    }
  } catch {
    return null
  }
}

/**
 * Actual road driving distance via OSRM (OpenStreetMap routing) — the keyless
 * counterpart of routesDrivingDistanceKm(). Same contract: metres → km, null
 * when no road route is found. NEVER straight-line.
 */
export async function osrmDrivingDistanceKm(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
): Promise<number | null> {
  try {
    const coords = `${origin.lng},${origin.lat};${destination.lng},${destination.lat}`
    const url = new URL(`https://router.project-osrm.org/route/v1/driving/${coords}`)
    url.searchParams.set('overview', 'false')
    const res = await fetch(url, { signal: AbortSignal.timeout(OSM_TIMEOUT_MS) })
    if (!res.ok) return null
    const data = await res.json()
    const meters = data?.routes?.[0]?.distance
    if (data?.code !== 'Ok' || typeof meters !== 'number' || meters <= 0) return null
    return Math.round((meters / 1000) * 100) / 100
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Routes API — DRIVE mode, actual road distance (NEVER straight-line, §4.2)
// ---------------------------------------------------------------------------
export async function routesDrivingDistanceKm(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
  apiKey: string,
): Promise<number | null> {
  const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': 'routes.distanceMeters',
    },
    body: JSON.stringify({
      origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
      destination: {
        location: { latLng: { latitude: destination.lat, longitude: destination.lng } },
      },
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_AWARE',
    }),
  })
  if (!res.ok) return null
  const data = await res.json()
  const meters = data?.routes?.[0]?.distanceMeters
  if (typeof meters !== 'number' || meters <= 0) return null
  return Math.round((meters / 1000) * 100) / 100
}

// ---------------------------------------------------------------------------
// resolveDelivery — geocode + route + fee with the delivery_quotes cache (§4.3)
// ---------------------------------------------------------------------------
export type QuoteStatus = 'ok' | 'geocode_failed' | 'route_not_found' | 'out_of_radius'

export interface DeliveryResolution {
  status: QuoteStatus
  distance_km: number | null
  delivery_fee: number | null
  lat: number | null
  lng: number | null
  place_id: string | null
  formatted_address: string | null
  /** true when served from the delivery_quotes cache (no Google call spent) */
  cached: boolean
}

interface QuoteInput {
  pin?: { lat: number; lng: number }
  address?: { house: string; street: string; landmark?: string; pincode: string }
}

async function readCache(
  admin: SupabaseClient,
  quoteKey: string,
): Promise<DeliveryResolution | null> {
  const { data } = await admin
    .from('delivery_quotes')
    .select('status, distance_km, delivery_fee, geocoded_lat, geocoded_lng, google_place_id, expires_at')
    .eq('quote_key', quoteKey)
    .maybeSingle()
  if (!data) return null
  const expired = data.expires_at ? new Date(String(data.expires_at)).getTime() <= Date.now() : true
  if (expired) return null
  return {
    status: data.status as QuoteStatus,
    distance_km: data.distance_km === null ? null : Number(data.distance_km),
    delivery_fee: data.delivery_fee === null ? null : Number(data.delivery_fee),
    lat: data.geocoded_lat === null ? null : Number(data.geocoded_lat),
    lng: data.geocoded_lng === null ? null : Number(data.geocoded_lng),
    place_id: data.google_place_id ?? null,
    formatted_address: null, // cache stores no address string — caller re-reverse-geocodes or omits
    cached: true,
  }
}

async function writeCache(
  admin: SupabaseClient,
  quoteKey: string,
  resolution: Omit<DeliveryResolution, 'cached'>,
): Promise<void> {
  const ttlMinutes =
    resolution.status === 'ok' ? QUOTE_OK_TTL_MINUTES : QUOTE_FAIL_TTL_MINUTES
  const expiresAt = new Date(Date.now() + ttlMinutes * 60_000).toISOString()
  await admin.from('delivery_quotes').upsert(
    {
      quote_key: quoteKey,
      geocoded_lat: resolution.lat,
      geocoded_lng: resolution.lng,
      google_place_id: resolution.place_id,
      distance_km: resolution.distance_km,
      delivery_fee: resolution.delivery_fee,
      status: resolution.status,
      expires_at: expiresAt,
    },
    { onConflict: 'quote_key' },
  )
}

/**
 * Full delivery resolution for a pin OR a typed address. Throws Error with a
 * machine-readable message on hard failures ('shop_origin_unset', 'no_api_key').
 */
export async function resolveDelivery(
  admin: SupabaseClient,
  apiKey: string,
  settings: StoreSettings,
  input: QuoteInput,
): Promise<DeliveryResolution> {
  if (!apiKey) throw new Error('no_api_key')
  if (settings.shop_lat == null || settings.shop_lng == null) {
    throw new Error('shop_origin_unset')
  }
  const origin = { lat: settings.shop_lat, lng: settings.shop_lng }

  // pin mode is authoritative and exact; address mode geocodes first
  let destination: { lat: number; lng: number }
  let placeId: string | null = null
  let formattedAddress: string | null = null
  let quoteKey: string

  if (input.pin) {
    destination = { lat: input.pin.lat, lng: input.pin.lng }
    quoteKey = pinQuoteKey(destination.lat, destination.lng)
    const cached = await readCache(admin, quoteKey)
    if (cached) {
      if (cached.status === 'ok' && cached.formatted_address === null) {
        // best-effort display address (cheap call only on cache hits without one)
        const rev = await reverseGeocode(destination.lat, destination.lng, apiKey)
        if (rev) formattedAddress = rev.formatted_address
      }
      return { ...cached, formatted_address: formattedAddress }
    }
    // PROD FIX: Google first, keyless OSM fallback — a broken/restricted API
    // key must no longer reject a valid Leaflet/OSM map pin.
    const rev =
      (await reverseGeocode(destination.lat, destination.lng, apiKey)) ??
      (await osmReverseGeocode(destination.lat, destination.lng))
    if (!rev) {
      const failure: Omit<DeliveryResolution, 'cached'> = {
        status: 'geocode_failed',
        distance_km: null,
        delivery_fee: null,
        lat: destination.lat,
        lng: destination.lng,
        place_id: null,
        formatted_address: null,
      }
      await writeCache(admin, quoteKey, failure)
      return { ...failure, cached: false }
    }
    placeId = rev.place_id
    formattedAddress = rev.formatted_address
  } else if (input.address) {
    quoteKey = await addressQuoteKey(input.address)
    const cached = await readCache(admin, quoteKey)
    if (cached) return { ...cached, formatted_address: cached.formatted_address }
    // PROD FIX: same Google-first + OSM-fallback contract as pin mode.
    const geo =
      (await geocodeAddress(input.address, apiKey)) ??
      (await osmGeocodeAddress(input.address))
    if (!geo) {
      const failure: Omit<DeliveryResolution, 'cached'> = {
        status: 'geocode_failed',
        distance_km: null,
        delivery_fee: null,
        lat: null,
        lng: null,
        place_id: null,
        formatted_address: null,
      }
      await writeCache(admin, quoteKey, failure)
      return { ...failure, cached: false }
    }
    destination = { lat: geo.lat, lng: geo.lng }
    placeId = geo.place_id
    formattedAddress = geo.formatted_address
  } else {
    throw new Error('invalid_input')
  }

  // PROD FIX: Google Routes first, keyless OSRM fallback — same actual-road
  // distance semantics, so the 30 km radius + ₹/km fee rules are untouched.
  const km =
    (await routesDrivingDistanceKm(origin, destination, apiKey)) ??
    (await osrmDrivingDistanceKm(origin, destination))
  if (km === null) {
    const failure: Omit<DeliveryResolution, 'cached'> = {
      status: 'route_not_found',
      distance_km: null,
      delivery_fee: null,
      lat: destination.lat,
      lng: destination.lng,
      place_id: placeId,
      formatted_address: formattedAddress,
    }
    await writeCache(admin, quoteKey, failure)
    return { ...failure, cached: false }
  }

  if (!isWithinRadius(km, settings.max_delivery_radius_km)) {
    const failure: Omit<DeliveryResolution, 'cached'> = {
      status: 'out_of_radius',
      distance_km: km,
      delivery_fee: null,
      lat: destination.lat,
      lng: destination.lng,
      place_id: placeId,
      formatted_address: formattedAddress,
    }
    await writeCache(admin, quoteKey, failure)
    return { ...failure, cached: false }
  }

  const ok: Omit<DeliveryResolution, 'cached'> = {
    status: 'ok',
    distance_km: km,
    delivery_fee: deliveryFeeForDistance(km, settings.delivery_fee_rate_per_km),
    lat: destination.lat,
    lng: destination.lng,
    place_id: placeId,
    formatted_address: formattedAddress,
  }
  await writeCache(admin, quoteKey, ok)
  return { ...ok, cached: false }
}
