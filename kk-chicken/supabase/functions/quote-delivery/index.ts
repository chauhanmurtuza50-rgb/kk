// supabase/functions/quote-delivery/index.ts
// KK Chicken — M3: delivery availability check (guest, no account needed).
//
// Flow (§4.2, §4.3):
//   1. best-effort per-IP rate limit (Google cost control)
//   2. pin (preferred) or typed address
//   3. Google Geocoding (validate/resolve the location)
//   4. Google Routes API, DRIVE mode → ACTUAL driving distance
//   5. ₹8 per actual road kilometre (rounded to nearest rupee), ≤ 30 KM
//   6. result cached in delivery_quotes (failures too, shorter TTL)
//
// Response NEVER contains shop coordinates or the API key (§4.1, §4.3).
// This response is for DISPLAY ONLY — create-order re-runs the whole
// resolution server-side and re-prices authoritatively (§7).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { clientIp, errorResponse, json, preflight, rateLimited } from '../_lib/http.ts'
import { getStoreSettings, resolveDelivery } from '../_lib/google.ts'

Deno.serve(async (req: Request) => {
  const pre = preflight(req)
  if (pre) return pre

  try {
    if (rateLimited(clientIp(req))) {
      return errorResponse('rate_limited', 429)
    }

    const body = await req.json().catch(() => null)
    if (typeof body !== 'object' || body === null) {
      return errorResponse('invalid_input', 400)
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const apiKey = Deno.env.get('GOOGLE_MAPS_API_KEY') ?? ''

    // service-role client (bypasses RLS for store_settings / delivery_quotes,
    // both of which have NO anon policies — §4.1)
    const admin = createClient(supabaseUrl, serviceKey)

    const settings = await getStoreSettings(admin)
    if (!settings) return errorResponse('settings_unavailable', 503)

    const b = body as { pin?: { lat: number; lng: number }; address?: Record<string, string> }

    // basic shape checks before touching Google
    const hasPin =
      b.pin &&
      typeof b.pin.lat === 'number' &&
      typeof b.pin.lng === 'number' &&
      Number.isFinite(b.pin.lat) &&
      Number.isFinite(b.pin.lng) &&
      b.pin.lat >= 6 &&
      b.pin.lat <= 36 &&
      b.pin.lng >= 67 &&
      b.pin.lng <= 98
    const addr = b.address
    const hasAddress =
      addr &&
      typeof addr.house === 'string' &&
      typeof addr.street === 'string' &&
      typeof addr.pincode === 'string'
    if (!hasPin && !hasAddress) return errorResponse('invalid_input', 400)

    let resolution
    try {
      resolution = await resolveDelivery(admin, apiKey, settings, {
        pin: hasPin ? b.pin : undefined,
        address: hasAddress
          ? {
              house: String(addr.house),
              street: String(addr.street),
              landmark: String(addr.landmark ?? ''),
              pincode: String(addr.pincode),
            }
          : undefined,
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (msg === 'shop_origin_unset') return errorResponse('shop_origin_unset', 503)
      if (msg === 'no_api_key') return errorResponse('google_not_configured', 503)
      return errorResponse('quote_failed', 500)
    }

    return json({
      ok: resolution.status === 'ok',
      servable: resolution.status === 'ok',
      reason: resolution.status === 'ok' ? undefined : resolution.status,
      distance_km: resolution.distance_km,
      delivery_fee: resolution.delivery_fee,
      location:
        resolution.lat !== null && resolution.lng !== null
          ? { lat: resolution.lat, lng: resolution.lng }
          : null,
      formatted_address: resolution.formatted_address,
    })
  } catch (_e) {
    return errorResponse('quote_failed', 500)
  }
})
