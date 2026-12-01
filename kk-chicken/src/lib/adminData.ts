/**
 * M6 — Admin data-access layer (Supabase queries under the admin's OWN JWT).
 *
 * SECURITY MODEL (M6 §7):
 *  - This layer uses the SAME anon-key client as the storefront
 *    (src/lib/supabaseClient.ts). Authorization is enforced SERVER-SIDE by
 *    the existing RLS policies (migration 0002): every privileged statement
 *    only succeeds because the signed-in user's profile has role='admin'
 *    (is_admin()). Hiding routes in the UI is convenience, not security.
 *  - NO service-role key, NO edge secrets here — the admin frontend only
 *    ever talks to Postgres through RLS with the admin's own session.
 *  - Writes below are deliberately minimal and column-restricted:
 *      orders          → status ONLY (conditional on the current status;
 *                        payment_status / razorpay_* / totals never written)
 *      products        → price_per_kg OR is_active
 *      delivery_slots  → label/times/capacity/is_active/sort_order
 *      delivery_areas  → area_name/pincode/is_active/note/delivery_charge
 *                        (pincode coverage + admin-configured charge; delete
 *                        blocked by FK when orders reference the area)
 *      store_settings  → is_open/order_cutoff_minutes/owner_display_phone/
 *                        delivery_fee_rate_per_km/max_delivery_radius_km
 *                        (whitelist in adminLogic.STORE_SETTINGS_WRITABLE_COLUMNS;
 *                        private origin columns never selected or written)
 *  - No demo fallback: when Supabase is not configured every function fails
 *    loudly so the admin panel can NEVER show fake data (M6 §8).
 */

import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient'
import {
  ADMIN_ORDER_WRITABLE_COLUMNS,
  istDateString,
  ORDER_STATUS_TRANSITIONS,
  canTransitionOrderStatus,
} from '@/lib/adminLogic'
import type {
  AdminOrderDetail,
  AdminOrderRow,
  AdminProfile,
  DashboardStats,
  DeliveryArea,
  DeliverySlot,
  OrderStatus,
  Product,
  SlotBookingCount,
  StoreSettingsSafe,
  TodayOrderRow,
} from '@/types/domain'

/** Uniform result type for every admin call */
export type AdminResult<T> = { ok: true; data: T } | { ok: false; error: string }

function dbError(context: string, error: { message: string } | null): string {
  if (!error) return `${context} failed.`
  const msg = error.message ?? ''
  if (msg.includes('JWT') || msg.includes('permission') || msg.includes('row-level security')) {
    return 'You are not authorized to perform this action with your current account.'
  }
  return `${context} failed: ${msg}`
}

// ---------------------------------------------------------------------------
// Admin identity (profiles — RLS: own row via authenticated session)
// ---------------------------------------------------------------------------

/**
 * Fetch the signed-in user's profile. RLS guarantees this is either the
 * caller's OWN row or nothing — role data can never be spoofed from here.
 */
export async function fetchMyProfile(): Promise<AdminResult<AdminProfile | null>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  const { data: userData } = await supabase.auth.getUser()
  if (!userData?.user) return { ok: true, data: null }
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, phone, role, created_at')
    .eq('id', userData.user.id)
    .maybeSingle()
  if (error) return { ok: false, error: dbError('Loading your profile', error) }
  return { ok: true, data: (data as AdminProfile | null) }
}

// ---------------------------------------------------------------------------
// Dashboard (M6 §2 — real counts, no mock data)
// ---------------------------------------------------------------------------

async function countOrders(filters: Record<string, unknown>): Promise<AdminResult<number>> {
  let query = supabase.from('orders').select('id', { count: 'exact', head: true })
  for (const [col, val] of Object.entries(filters)) {
    query = Array.isArray(val) ? query.in(col, val as string[]) : query.eq(col, val as string)
  }
  const { count, error } = await query
  if (error) return { ok: false, error: dbError('Loading dashboard counters', error) }
  return { ok: true, data: count ?? 0 }
}

export async function fetchDashboardStats(): Promise<AdminResult<DashboardStats>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  const counts: AdminResult<number>[] = await Promise.all([
    countOrders({}),
    countOrders({ status: 'pending_payment' }),
    countOrders({ payment_status: 'paid' }),
    countOrders({ status: 'paid' }),
    countOrders({ status: 'confirmed' }),
    countOrders({ status: 'preparing' }),
    countOrders({ status: 'delivered' }),
    countOrders({ status: 'cancelled' }),
  ])
  const numbers: number[] = []
  for (const r of counts) {
    if (!r.ok) return { ok: false, error: r.error }
    numbers.push(r.data)
  }
  const [total, pending, paid, paidStatus, confirmed, preparing, completed, cancelled] = numbers
  return {
    ok: true,
    data: {
      totalOrders: total,
      pendingPayment: pending,
      paid,
      awaitingProcessing: paidStatus + confirmed + preparing,
      completed,
      cancelled,
    },
  }
}

/** Today's orders (delivery_date = today in Asia/Kolkata) with slot labels. */
export async function fetchTodayOrders(): Promise<AdminResult<TodayOrderRow[]>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  const today = istDateString()
  const { data, error } = await supabase
    .from('orders')
    .select(
      'id, order_number, customer_name, total, status, payment_status, delivery_slot_id, delivery_slots(label)',
    )
    .eq('delivery_date', today)
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) return { ok: false, error: dbError('Loading today’s orders', error) }
  const rows = (data ?? []) as unknown as (TodayOrderRow & {
    delivery_slots: { label: string } | null
  })[]
  return {
    ok: true,
    data: rows.map(({ delivery_slots, ...row }) => ({
      ...row,
      slot_label: delivery_slots?.label ?? null,
    })),
  }
}

// ---------------------------------------------------------------------------
// Products (M6 §3) — admin sees ALL rows (RLS: products_admin_all)
// ---------------------------------------------------------------------------

export async function fetchAdminProducts(): Promise<AdminResult<Product[]>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  const { data, error } = await supabase
    .from('products')
    .select('*')
    .order('sort_order')
  if (error) return { ok: false, error: dbError('Loading products', error) }
  return { ok: true, data: (data ?? []) as Product[] }
}

export async function updateProductPrice(id: string, pricePerKg: number): Promise<AdminResult<Product>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  // Column-restricted write: price_per_kg only.
  const { data, error } = await supabase
    .from('products')
    .update({ price_per_kg: pricePerKg })
    .eq('id', id)
    .select('*')
    .single()
  if (error) return { ok: false, error: dbError('Saving the price', error) }
  return { ok: true, data: data as Product }
}

export async function updateProductActive(id: string, isActive: boolean): Promise<AdminResult<Product>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  const { data, error } = await supabase
    .from('products')
    .update({ is_active: isActive })
    .eq('id', id)
    .select('*')
    .single()
  if (error) return { ok: false, error: dbError('Changing availability', error) }
  return { ok: true, data: data as Product }
}

// ---------------------------------------------------------------------------
// Delivery slots (M6 §4) — admin sees ALL rows (RLS: delivery_slots_admin_all)
// ---------------------------------------------------------------------------

export async function fetchAdminSlots(): Promise<AdminResult<DeliverySlot[]>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  const { data, error } = await supabase
    .from('delivery_slots')
    .select('*')
    .order('sort_order')
    .order('start_time')
  if (error) return { ok: false, error: dbError('Loading delivery slots', error) }
  return { ok: true, data: (data ?? []) as DeliverySlot[] }
}

export async function createSlot(input: {
  label: string
  start_time: string
  end_time: string
  max_orders: number
  sort_order: number
}): Promise<AdminResult<DeliverySlot>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  const { data, error } = await supabase
    .from('delivery_slots')
    .insert({ ...input, is_active: true })
    .select('*')
    .single()
  if (error) return { ok: false, error: dbError('Adding the slot', error) }
  return { ok: true, data: data as DeliverySlot }
}

export async function updateSlot(
  id: string,
  patch: Partial<Pick<DeliverySlot, 'label' | 'start_time' | 'end_time' | 'max_orders' | 'is_active' | 'sort_order'>>,
): Promise<AdminResult<DeliverySlot>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  // Row edit only — the id is stable, so existing bookings keep pointing at
  // the same slot (bookings are never orphaned by an edit).
  const { data, error } = await supabase
    .from('delivery_slots')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single()
  if (error) return { ok: false, error: dbError('Saving the slot', error) }
  return { ok: true, data: data as DeliverySlot }
}

/**
 * Booked orders per slot for a delivery date (non-cancelled). Used to warn
 * before capacity reductions / disabling — NOT to block safe edits.
 */
export async function fetchSlotBookings(date: string): Promise<AdminResult<SlotBookingCount[]>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  const { data, error } = await supabase
    .from('orders')
    .select('delivery_slot_id, status')
    .eq('delivery_date', date)
    .neq('status', 'cancelled')
    .not('delivery_slot_id', 'is', null)
  if (error) return { ok: false, error: dbError('Loading slot bookings', error) }
  const rows = (data ?? []) as { delivery_slot_id: string | null }[]
  const counts = new Map<string, number>()
  for (const row of rows) {
    if (row.delivery_slot_id) counts.set(row.delivery_slot_id, (counts.get(row.delivery_slot_id) ?? 0) + 1)
  }
  return {
    ok: true,
    data: [...counts.entries()].map(([delivery_slot_id, count]) => ({ delivery_slot_id, count })),
  }
}

// ---------------------------------------------------------------------------
// Delivery areas (M6 §6) — supported safely: the table is an owner-curated
// DISPLAY list (v3.2: never a whitelist; eligibility = live Google distance).
// ---------------------------------------------------------------------------

export async function fetchAdminAreas(): Promise<AdminResult<DeliveryArea[]>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  const { data, error } = await supabase
    .from('delivery_areas')
    .select('*')
    .order('area_name')
  if (error) return { ok: false, error: dbError('Loading delivery areas', error) }
  return { ok: true, data: (data ?? []) as DeliveryArea[] }
}

export async function createArea(
  areaName: string,
  pincode: string,
  deliveryCharge: number,
): Promise<AdminResult<DeliveryArea>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  const { data, error } = await supabase
    .from('delivery_areas')
    .insert({ area_name: areaName, pincode, delivery_charge: deliveryCharge, is_active: true })
    .select('*')
    .single()
  if (error) return { ok: false, error: dbError('Adding the area', error) }
  return { ok: true, data: data as DeliveryArea }
}

export async function updateArea(
  id: string,
  patch: Partial<Pick<DeliveryArea, 'area_name' | 'pincode' | 'is_active' | 'note' | 'delivery_charge'>>,
): Promise<AdminResult<DeliveryArea>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  const { data, error } = await supabase
    .from('delivery_areas')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single()
  if (error) return { ok: false, error: dbError('Saving the area', error) }
  return { ok: true, data: data as DeliveryArea }
}

/**
 * Delete an area row. SAFE by design: orders reference delivery_areas via the
 * area_id FK (ON DELETE nothing), so an area with past orders CANNOT be
 * deleted — Postgres rejects it and the owner is told to disable it instead.
 * Historical orders and addresses are never damaged.
 */
export async function deleteArea(id: string): Promise<AdminResult<true>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  const { error } = await supabase.from('delivery_areas').delete().eq('id', id)
  if (error) {
    if (error.code === '23503' || error.message.includes('foreign key')) {
      return {
        ok: false,
        error:
          'This area has past orders, so it cannot be deleted. Disable it instead — history stays intact.',
      }
    }
    return { ok: false, error: dbError('Deleting the area', error) }
  }
  return { ok: true, data: true }
}

// ---------------------------------------------------------------------------
// Orders (M6 §5) — admin SELECT (orders_admin_select) + restricted UPDATE
// (orders_admin_update). Status transitions are guarded TWICE: in adminLogic
// (canTransitionOrderStatus) and again by the conditional UPDATE below,
// which only matches rows still in a legal source state.
// ---------------------------------------------------------------------------

export interface AdminOrderFilters {
  status?: OrderStatus
  /** YYYY-MM-DD; omitted = all dates */
  deliveryDate?: string
}

export interface AdminOrderPage {
  rows: AdminOrderRow[]
  /** true when more pages may exist */
  hasMore: boolean
}

const ORDERS_PAGE_SIZE = 25

const ORDER_LIST_COLUMNS =
  'id, order_number, customer_name, customer_phone, delivery_address, customer_lat, customer_lng, ' +
  'pincode, instructions, ' +
  'delivery_date, delivery_slot_id, subtotal, delivery_fee, total, status, payment_status, ' +
  'razorpay_order_id, razorpay_payment_id, created_at, updated_at'

export async function fetchAdminOrders(
  filters: AdminOrderFilters,
  page: number,
): Promise<AdminResult<AdminOrderPage>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  let query = supabase
    .from('orders')
    .select(ORDER_LIST_COLUMNS)
    .order('created_at', { ascending: false })
    .range(page * ORDERS_PAGE_SIZE, page * ORDERS_PAGE_SIZE + ORDERS_PAGE_SIZE) // one extra row = hasMore probe
  if (filters.status) query = query.eq('status', filters.status)
  if (filters.deliveryDate) query = query.eq('delivery_date', filters.deliveryDate)
  const { data, error } = await query
  if (error) return { ok: false, error: dbError('Loading orders', error) }
  const rows = (data ?? []) as unknown as AdminOrderRow[]
  return { ok: true, data: { rows: rows.slice(0, ORDERS_PAGE_SIZE), hasMore: rows.length > ORDERS_PAGE_SIZE } }
}

/**
 * Order detail: order + items + slot + payment audit rows. Embeds use the
 * FK relationships from 0001_schema.sql; each embed passes its own RLS
 * policy (order_items/payments admin SELECT, delivery_slots admin ALL).
 */
export async function fetchAdminOrderDetail(orderId: string): Promise<AdminResult<AdminOrderDetail>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  const { data, error } = await supabase
    .from('orders')
    .select(
      `${ORDER_LIST_COLUMNS},
       order_items(id, product_name, weight_g, price_per_kg, line_total),
       delivery_slots(label, start_time, end_time),
       payments(id, razorpay_order_id, razorpay_payment_id, amount, currency, status, method, error_description, created_at)`,
    )
    .eq('id', orderId)
    .maybeSingle()
  if (error) return { ok: false, error: dbError('Loading the order', error) }
  if (!data) return { ok: false, error: 'Order not found (or your account cannot view it).' }
  const row = data as unknown as {
    order_items: AdminOrderDetail['items']
    delivery_slots: AdminOrderDetail['slot']
    payments: AdminOrderDetail['payments']
  } & AdminOrderRow
  return {
    ok: true,
    data: {
      ...row,
      items: row.order_items ?? [],
      slot: row.delivery_slots ?? null,
      payments: row.payments ?? [],
    },
  }
}

export type OrderUpdateOutcome =
  | { ok: true; order: AdminOrderRow }
  | { ok: false; error: string; conflict?: boolean }

/**
 * Update an order's fulfilment status.
 *
 * INVARIANTS (test-asserted in scripts/test-admin-logic.ts):
 *  - to === 'paid' is rejected BEFORE any DB call (only Razorpay verification
 *    may mark an order paid — M4 owns that transition).
 *  - The UPDATE is conditional on the CURRENT status (`in (fromStates)`), so
 *    a concurrent change turns this into a conflict instead of an overwrite.
 *  - Only `status` is written (ADMIN_ORDER_WRITABLE_COLUMNS) — never
 *    payment_status or any Razorpay column, so an unpaid order can NEVER be
 *    marked paid by an admin action.
 */
export async function updateOrderStatus(orderId: string, to: OrderStatus): Promise<OrderUpdateOutcome> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  if (to === 'paid') {
    return {
      ok: false,
      error: 'An order can never be marked paid manually — payment state is set only by Razorpay verification.',
    }
  }
  // Fetch current status first (read is admin-RLS-guarded), then build the
  // conditional update.
  const { data: current, error: readError } = await supabase
    .from('orders')
    .select(ORDER_LIST_COLUMNS)
    .eq('id', orderId)
    .maybeSingle()
  if (readError) return { ok: false, error: dbError('Loading the order', readError) }
  if (!current) return { ok: false, error: 'Order not found (or your account cannot view it).', conflict: true }

  const from = (current as unknown as { status: OrderStatus }).status
  if (!canTransitionOrderStatus(from, to)) {
    return {
      ok: false,
      error: `Cannot move an order from “${from}” to “${to}”.`,
      conflict: true,
    }
  }

  // Conditional UPDATE: matches only while the row is STILL in the verified
  // source state — a concurrent status change (another admin, or the M4
  // payment flow) yields 0 rows → conflict, never an overwrite.
  const { data, error } = await supabase
    .from('orders')
    .update({ status: to })
    .eq('id', orderId)
    .eq('status', from)
    .select(ORDER_LIST_COLUMNS)
    .single()
  if (error) {
    // Postgres returns PGRST116 (0 rows) when the conditional update matched
    // nothing — i.e. the status changed concurrently.
    if (error.message?.includes('PGRST116') || error.code === 'PGRST116') {
      return {
        ok: false,
        error: 'The order status was just changed by someone else — reload and try again.',
        conflict: true,
      }
    }
    return { ok: false, error: dbError('Updating the order', error) }
  }
  return { ok: true, order: data as unknown as AdminOrderRow }
}

// ---------------------------------------------------------------------------
// Store settings (M6 §6) — admin SELECT/UPDATE policies exist (0002). The
// select below uses an EXPLICIT SAFE COLUMN LIST: the private origin columns
// (shop_address_private, shop_lat, shop_lng) are never read by the admin
// frontend, so they can never leak into the browser.
// ---------------------------------------------------------------------------

const STORE_SETTINGS_SAFE_COLUMNS =
  'is_open, order_cutoff_minutes, delivery_fee_rate_per_km, max_delivery_radius_km, ' +
  'routing_provider, min_order_g, order_prefix, owner_display_phone, updated_at'

export async function fetchStoreSettings(): Promise<AdminResult<StoreSettingsSafe>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  const { data, error } = await supabase
    .from('store_settings')
    .select(STORE_SETTINGS_SAFE_COLUMNS)
    .eq('id', 1)
    .maybeSingle()
  if (error) return { ok: false, error: dbError('Loading store settings', error) }
  if (!data) return { ok: false, error: 'Store settings row not found.' }
  return { ok: true, data: data as unknown as StoreSettingsSafe }
}

export async function updateStoreSettings(
  patch: Partial<
    Pick<
      StoreSettingsSafe,
      | 'is_open'
      | 'order_cutoff_minutes'
      | 'owner_display_phone'
      | 'delivery_fee_rate_per_km'
      | 'max_delivery_radius_km'
    >
  >,
): Promise<AdminResult<StoreSettingsSafe>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Supabase is not configured.' }
  // Runtime whitelist assert — defence in depth on top of the typed caller.
  // delivery_fee_rate_per_km + max_delivery_radius_km were opened up for the
  // owner (FINAL corrections: "change delivery charges and relevant delivery
  // settings") — every write still passes a validator first.
  const allowed: ReadonlySet<string> = new Set([
    'is_open',
    'order_cutoff_minutes',
    'owner_display_phone',
    'delivery_fee_rate_per_km',
    'max_delivery_radius_km',
  ])
  for (const key of Object.keys(patch)) {
    if (!allowed.has(key)) {
      return { ok: false, error: `Column “${key}” is not editable in the admin panel.` }
    }
  }
  const { data, error } = await supabase
    .from('store_settings')
    .update(patch)
    .eq('id', 1)
    .select(STORE_SETTINGS_SAFE_COLUMNS)
    .single()
  if (error) return { ok: false, error: dbError('Saving store settings', error) }
  return { ok: true, data: data as unknown as StoreSettingsSafe }
}

// Re-exported for pages that need the transition map.
export { ADMIN_ORDER_WRITABLE_COLUMNS, ORDER_STATUS_TRANSITIONS, canTransitionOrderStatus }
