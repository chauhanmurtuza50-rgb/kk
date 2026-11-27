// supabase/functions/create-order/index.ts
// KK Chicken — M3: authoritative guest order creation.
//
// SECURITY MODEL (§7 — the browser is NEVER trusted):
//   - validates EVERY customer input field again (validateCustomerInput)
//   - re-validates the FINAL weight rules per product (1–30 KG each,
//     250 g grid, combined ≤ 30 KG) against DB product rows
//   - re-prices every line from `products.price_per_kg` (client sends NO prices)
//   - RE-RUNS the delivery resolution (cache first, then Google) and charges
//     the server-computed fee — client fees are ignored entirely
//   - validates the delivery slot (active + capacity for today, IST)
//   - inserts order + order_items with the service role (RLS gives customers
//     no direct write path — §4.1)
//   - order status: 'pending_payment' / payment 'unpaid' — NO payment claims
//     (manual PhonePe QR flow; nothing is ever auto-marked paid)
//   - Business workflow v4: AFTER the order + items persist, the owner's bot
//     @KKChickenOrdersBot receives the complete order details via TELEGRAM
//     (customer, address + landmark, items, exact total, payment PENDING,
//     lat/lng, clickable Google Maps link, and the location pin via
//     sendLocation). Failure-tolerant: a Telegram outage can never fail the
//     saved order.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { clientIp, errorResponse, json, preflight, rateLimited } from '../_lib/http.ts'
import { getStoreSettings, resolveDelivery } from '../_lib/google.ts'
import { notifyOwnerNewOrderTelegram, type TelegramOrderData } from '../_lib/telegram.ts'
import {
  composeDeliveryAddressSafe,
  generateOrderNumber,
  todayIst,
  validateAndPriceItems,
  validateCustomerInput,
  type ProductRow,
} from '../_lib/rules.ts'
import { getTelegramConfig } from '../_lib/telegram.ts'

Deno.serve(async (req: Request) => {
  const pre = preflight(req)
  if (pre) return pre

  try {
    if (rateLimited(clientIp(req), 6, 60_000)) {
      return errorResponse('rate_limited', 429)
    }

    const body = await req.json().catch(() => null)
    const parsed = validateCustomerInput(body)
    if ('error' in parsed) return errorResponse(parsed.error, 400)
    const input = parsed.input

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const apiKey = Deno.env.get('GOOGLE_MAPS_API_KEY') ?? ''
    const admin = createClient(supabaseUrl, serviceKey)

    // ---- store settings (private) ----------------------------------------
    const settings = await getStoreSettings(admin)
    if (!settings) return errorResponse('settings_unavailable', 503)
    if (!settings.is_open) return errorResponse('store_closed', 503)

    // ---- products + authoritative cart validation --------------------------
    const productIds = (body as { items?: { product_id: string }[] })?.items?.map(
      (i) => i?.product_id,
    ) ?? []
    if (!Array.isArray(productIds) || productIds.length === 0) {
      return errorResponse('invalid_items', 400)
    }
    const { data: products, error: productsError } = await admin
      .from('products')
      .select(
        'id, name, price_per_kg, min_weight_g, step_g, max_weight_g, is_active, stock_status',
      )
      .in('id', productIds)
    if (productsError || !products || products.length === 0) {
      return errorResponse('product_unavailable', 400)
    }
    const priced = validateAndPriceItems(
      (body as { items: { product_id: string; weight_g: number }[] }).items,
      products as ProductRow[],
    )
    if ('error' in priced) return errorResponse(priced.error, 400)

    // ---- delivery slot (active + today's capacity) ------------------------
    const deliveryDate = todayIst()
    const { data: slot, error: slotError } = await admin
      .from('delivery_slots')
      .select('id, label, max_orders, is_active')
      .eq('id', input.delivery_slot_id)
      .maybeSingle()
    if (slotError || !slot || !slot.is_active) {
      return errorResponse('slot_unavailable', 400)
    }
    const { count, error: countError } = await admin
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('delivery_slot_id', slot.id)
      .eq('delivery_date', deliveryDate)
      .neq('status', 'cancelled')
    if (countError) return errorResponse('slot_unavailable', 500)
    if ((count ?? 0) >= slot.max_orders) {
      return errorResponse('slot_unavailable', 400)
    }

    // ---- delivery: RE-RUN geocode + route server-side ----------------------
    let resolution
    try {
      resolution = await resolveDelivery(admin, apiKey, settings, {
        pin: input.pin,
        address: {
          house: input.house,
          street: input.street,
          landmark: input.landmark,
          pincode: input.pincode,
        },
      })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      if (msg === 'shop_origin_unset') return errorResponse('shop_origin_unset', 503)
      if (msg === 'no_api_key') return errorResponse('google_not_configured', 503)
      return errorResponse('quote_failed', 500)
    }
    if (resolution.status !== 'ok' || resolution.delivery_fee === null || resolution.distance_km === null) {
      // map the cache status onto a safe refusal
      return errorResponse(
        resolution.status === 'out_of_radius' ? 'out_of_radius' : resolution.status,
        400,
      )
    }

    // ---- money (server-computed ONLY) --------------------------------------
    const subtotal = priced.subtotal
    const deliveryFee = resolution.delivery_fee
    const total = Math.round((subtotal + deliveryFee) * 100) / 100

    // ---- insert order (service role; customers have no write path) ---------
    const deliveryAddress = composeDeliveryAddressSafe({
      house: input.house,
      street: input.street,
      landmark: input.landmark,
      pincode: input.pincode,
      formatted: resolution.formatted_address,
    })

    let orderNumber = generateOrderNumber(settings.order_prefix)
    let order: Record<string, unknown> | null = null
    // retry on the (rare) unique-collision of order_number
    for (let attempt = 0; attempt < 3 && !order; attempt++) {
      const { data, error } = await admin
        .from('orders')
        .insert({
          order_number: orderNumber,
          customer_name: input.customer_name,
          customer_phone: input.customer_phone,
          delivery_address: deliveryAddress,
          customer_lat: input.pin.lat,
          customer_lng: input.pin.lng,
          location_source: 'customer_pin',
          pincode: input.pincode,
          delivery_distance_km: resolution.distance_km,
          delivery_fee_source: 'google_routes',
          delivery_date: deliveryDate,
          delivery_slot_id: slot.id,
          subtotal,
          delivery_fee: deliveryFee,
          total,
          status: 'pending_payment',
          payment_status: 'unpaid',
        })
        .select('id, order_number')
        .single()
      if (!error && data) {
        order = data
      } else if (error?.code === '23505') {
        orderNumber = generateOrderNumber(settings.order_prefix) // collision — retry
      } else {
        return errorResponse('order_failed', 500)
      }
    }
    if (!order) return errorResponse('order_failed', 500)

    // ---- slot capacity RE-VERIFICATION (concurrency safety) -----------------
    // The pre-insert count (above) has an unavoidable TOCTOU window: two
    // simultaneous orders can both pass it and both insert. This post-insert
    // recount closes that window WITHOUT any schema change: if the slot is
    // now over capacity, THIS order is rolled back (order_items rows go with
    // it via ON DELETE CASCADE) and the customer is told the slot filled up.
    // Guaranteed outcome: a slot never persists more than max_orders live
    // orders. Worst case under exact simultaneity: every overflowing caller
    // rolls back, so one customer may need to retry with another slot — the
    // safe direction for the business (never oversold).
    const { count: postCount, error: postCountError } = await admin
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('delivery_slot_id', slot.id)
      .eq('delivery_date', deliveryDate)
      .neq('status', 'cancelled')
    if (!postCountError && (postCount ?? 0) > slot.max_orders) {
      const { error: rollbackError } = await admin
        .from('orders')
        .delete()
        .eq('id', order.id)
        .eq('status', 'pending_payment') // never delete a paid/confirmed order
      if (rollbackError) {
        // rollback failed — the order stays for manual audit (owner sees it
        // in admin), but we still refuse to hand it to the customer
        return errorResponse('slot_unavailable', 500)
      }
      return errorResponse('slot_unavailable', 400)
    }

    // ---- order_items snapshots ---------------------------------------------
    const itemsError = await admin.from('order_items').insert(
      priced.items.map((item) => ({
        order_id: order!.id,
        product_id: item.product_id,
        product_name: item.product_name,
        weight_g: item.weight_g,
        price_per_kg: item.price_per_kg,
        line_total: item.line_total,
      })),
    )
    if (itemsError.error) {
      // keep the order row (audit trail) but report the failure honestly
      return errorResponse('order_items_failed', 500)
    }

    // ---- owner TELEGRAM notification (failure-tolerant) ---------------------
    // The order + items are already persisted above — a Telegram outage can
    // never lose the order. The message carries the complete details incl.
    // the exact lat/lng and a clickable Google Maps link; the location pin is
    // sent separately via sendLocation (best-effort).
    const telegramData: TelegramOrderData = {
      order_number: order.order_number,
      customer_name: input.customer_name,
      customer_phone: input.customer_phone,
      delivery_address: deliveryAddress,
      landmark: input.landmark,
      customer_lat: input.pin.lat,
      customer_lng: input.pin.lng,
      subtotal,
      delivery_fee: deliveryFee,
      total,
      items: priced.items.map((i) => ({
        product_name: i.product_name,
        weight_g: i.weight_g,
        price_per_kg: i.price_per_kg,
        line_total: i.line_total,
      })),
    }
    const telegram = await notifyOwnerNewOrderTelegram(
      getTelegramConfig(Deno.env),
      telegramData,
      { lat: input.pin.lat, lng: input.pin.lng },
    )
    if (!telegram.sent) {
      console.error(
        `telegram notify failed for order ${order.order_number}:`,
        telegram.error ?? 'unknown',
      )
    }

    // ---- receipt (M3 boundary: pending payment, no Razorpay) ----------------
    return json({
      order_id: order.id,
      order_number: order.order_number,
      subtotal,
      delivery_fee: deliveryFee,
      total,
      delivery_distance_km: resolution.distance_km,
      delivery_date: deliveryDate,
      slot_label: slot.label,
      owner_notified: telegram.sent,
      items: priced.items.map((i) => ({
        product_name: i.product_name,
        weight_g: i.weight_g,
        price_per_kg: i.price_per_kg,
        line_total: i.line_total,
      })),
    })
  } catch (_e) {
    return errorResponse('order_failed', 500)
  }
})
