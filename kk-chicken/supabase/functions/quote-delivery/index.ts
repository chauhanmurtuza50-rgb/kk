// supabase/functions/quote-delivery/index.ts
// KK Chicken — delivery availability + charge check (guest, no account needed).
//
// PINCODE/AREA MODE (owner product decision — Maps-based verification removed):
//   1. best-effort per-IP rate limit (prevents pincode enumeration)
//   2. validate the 6-digit pincode format
//   3. look up the admin-configured delivery_areas row for that pincode:
//      ACTIVE + delivery_charge NOT NULL → servable with that exact charge
//      otherwise → area_unavailable (not orderable)
//
// Response NEVER contains secrets or private shop data (§4.1, §4.3).
// This response is for DISPLAY ONLY — create-order re-checks the area and
// re-prices the order server-side (§7). The client never sends a fee back.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { clientIp, errorResponse, json, preflight, rateLimited } from '../_lib/http.ts'
import { normalizePincode, selectDeliveryArea, type AreaRow } from '../_lib/rules.ts'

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

    // service-role client (delivery_areas has anon read for active rows, but
    // the authoritative lookup keeps the established service-role pattern)
    const admin = createClient(supabaseUrl, serviceKey)

    const pincodeRaw = (body as { pincode?: unknown }).pincode
    const pincode = normalizePincode(pincodeRaw)
    if (!pincode) return errorResponse('invalid_input', 400)

    const { data: rows, error: dbError } = await admin
      .from('delivery_areas')
      .select('id, area_name, pincode, is_active, delivery_charge')
      .eq('pincode', pincode)

    if (dbError) return errorResponse('quote_failed', 500)

    const area = selectDeliveryArea((rows ?? []) as AreaRow[], pincode)
    if (!area) {
      // unsupported pincode, disabled area, or charge not configured yet
      return json({
        ok: true,
        servable: false,
        reason: 'area_unavailable',
        delivery_fee: null,
        area_name: null,
        area_id: null,
        pincode,
      })
    }

    return json({
      ok: true,
      servable: true,
      delivery_fee: Number(area.delivery_charge),
      area_name: area.area_name,
      area_id: area.id,
      pincode,
    })
  } catch (_e) {
    return errorResponse('quote_failed', 500)
  }
})
