/**
 * Domain types (Architecture §9 types/).
 * Hand-written to match the migration SQL exactly (supabase/migrations/0001_schema.sql).
 * A generated `Database.ts` (supabase gen types) replaces/augments this in M1b
 * once the real project exists.
 *
 * NOTE: no type ever carries shop coordinates or secrets — those live only in
 * `store_settings` (private) and edge-function secrets (§4).
 */

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock'

export interface Product {
  id: string
  name: string
  slug: string
  description: string | null
  /** OWNER SETS REAL PRICE — placeholder in seed (§3.2, §10) */
  price_per_kg: number
  min_weight_g: number
  step_g: number
  max_weight_g: number
  image_url: string | null
  is_active: boolean
  stock_status: StockStatus
  sort_order: number
  created_at: string
  updated_at: string
}

export interface DeliveryArea {
  id: string
  area_name: string
  pincode: string | null
  is_active: boolean
  note: string | null
  /** admin-configured INR charge; NULL = not priced yet → area not orderable */
  delivery_charge: number | null
}

export interface DeliverySlot {
  id: string
  label: string
  start_time: string
  end_time: string
  max_orders: number
  is_active: boolean
  sort_order: number
}

export type OrderStatus =
  | 'pending_payment'
  | 'paid'
  | 'confirmed'
  | 'preparing'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled'

export type PaymentStatus = 'unpaid' | 'paid' | 'failed' | 'refunded'

export type LocationSource = 'customer_pin' | 'address_geocode' | 'pincode_area'

/** Response shape of the `quote-delivery` edge function (§4.2) — nothing more */
export interface DeliveryQuote {
  servable: boolean
  distance_km: number
  delivery_fee: number
  map_center: { lat: number; lng: number }
}

/**
 * M3 — Checkout types. The client NEVER sends prices, fees or distances:
 * items are { product_id, weight_g } only; the server re-prices everything
 * authoritatively (§4.2).
 */

/**
 * Customer delivery address, per-order (no customer profile is created).
 * PINCODE FLOW: fully typed by the customer — no GPS, no map interaction.
 */
export interface CheckoutAddress {
  /** House / Building / Flat */
  house: string
  /** Building / Street */
  street: string
  /** Area / Locality */
  area: string
  city: string
  state: string
  /** Landmark (optional) */
  landmark: string
  pincode: string
}

export interface QuoteDeliveryRequest {
  /** the customer's 6-digit pincode — coverage + charge come from delivery_areas */
  pincode: string
}

export interface QuoteDeliveryResponse {
  ok: boolean
  /** false = backend reported a hard failure (see reason) */
  servable: boolean
  reason?: 'area_unavailable' | 'rate_limited' | 'invalid_input' | 'quote_failed'
  /** null unless servable — client displays, never sends back */
  delivery_fee: number | null
  /** admin-configured area that covers this pincode (display only) */
  area_name: string | null
  area_id: string | null
  /** normalized pincode echoed back */
  pincode: string
}

export interface CreateOrderRequest {
  customer_name: string
  customer_phone: string
  address: CheckoutAddress
  delivery_slot_id: string
  /** only product ids + weights; NO prices, NO fees (server re-computes) */
  items: { product_id: string; weight_g: number }[]
}

export interface OrderReceipt {
  order_id: string
  order_number: string
  subtotal: number
  delivery_fee: number
  total: number
  /** admin-configured area that covers the order pincode (pincode flow) */
  delivery_area_name?: string
  /** legacy Google-flow distance (null for pincode-flow orders) */
  delivery_distance_km: number | null
  delivery_date: string
  slot_label: string
  /** true when the create-order Telegram owner notification succeeded */
  owner_notified?: boolean
  /** server-normalized items with prices, for the receipt display */
  items: { product_name: string; weight_g: number; price_per_kg: number; line_total: number }[]
  /** M4 — set true ONLY after server-side Razorpay signature verification */
  payment_verified?: boolean
  /** M4 — present only when payment_verified is true */
  razorpay_payment_id?: string
}

/**
 * Manual PhonePe QR flow — payment-status poll response. The Order ID is
 * included ONLY after the owner's admin approval; before that it is null.
 */
export interface PaymentStatusResponse {
  order_id: string
  payment_status: 'paid' | 'unpaid'
  order_number: string | null
}

// ---------------------------------------------------------------------------
// M4 — Razorpay payment types. The client NEVER sends an amount: it sends
// only the internal order number; the server returns the trusted amount in
// paise read from orders.total (§4.2).
// ---------------------------------------------------------------------------

export interface CreateRazorpayOrderRequest {
  /** internal KK Chicken order id (KK-YYMMDD-XXXX) — the ONLY client input */
  order_number: string
}

export interface RazorpaySession {
  ok: boolean
  order_number: string
  razorpay_order_id: string
  /** trusted server-side amount (orders.total) in paise */
  amount_paise: number
  currency: string
  /** true when an existing Razorpay order was reused (idempotent retry) */
  reused?: boolean
}

// ---------------------------------------------------------------------------
// M6 — Admin panel types. The admin UI runs on the SAME anon-key client as
// the storefront: every privileged query is authorized SERVER-SIDE by the
// existing is_admin() RLS policies (migration 0002) using the signed-in
// admin's own JWT. No service-role key ever reaches the frontend (§4.4).
// ---------------------------------------------------------------------------

/** Row of profiles — role gate is checked server-side by is_admin() */
export interface AdminProfile {
  id: string
  full_name: string | null
  phone: string | null
  role: 'admin' | 'staff'
  created_at: string
}

/**
 * orders row as the admin sees it. NOTE: admin code NEVER writes
 * payment_status, razorpay_payment_id, razorpay_order_id, subtotal,
 * delivery_fee or total — those are owned by the M3/M4 edge functions.
 */
export interface AdminOrderRow {
  id: string
  order_number: string | null
  customer_name: string
  customer_phone: string
  delivery_address: string
  /** exact delivery pin stored at order creation (audit/delivery use) */
  customer_lat: number | null
  customer_lng: number | null
  pincode: string | null
  instructions: string | null
  delivery_date: string
  delivery_slot_id: string | null
  subtotal: number
  delivery_fee: number
  total: number
  status: OrderStatus
  payment_status: PaymentStatus
  razorpay_order_id: string | null
  razorpay_payment_id: string | null
  created_at: string
  updated_at: string
}

/** order_items row inside the admin order detail */
export interface AdminOrderItemRow {
  id: string
  product_name: string
  weight_g: number
  price_per_kg: number
  line_total: number
}

/** payments audit row (created by M4 edge functions, admin read-only) */
export interface AdminPaymentRow {
  id: string
  razorpay_order_id: string | null
  razorpay_payment_id: string | null
  amount: number | null
  currency: string
  status: string | null
  method: string | null
  error_description: string | null
  created_at: string
}

/** order detail = order + embedded items + slot + payment audit rows */
export interface AdminOrderDetail extends AdminOrderRow {
  items: AdminOrderItemRow[]
  slot: { label: string; start_time: string; end_time: string } | null
  payments: AdminPaymentRow[]
}

/** Dashboard counters (real Supabase counts, no mock data) */
export interface DashboardStats {
  totalOrders: number
  pendingPayment: number
  paid: number
  awaitingProcessing: number
  completed: number
  cancelled: number
}

/** One row of "today's order overview" */
export interface TodayOrderRow {
  id: string
  order_number: string | null
  customer_name: string
  total: number
  status: OrderStatus
  payment_status: PaymentStatus
  slot_label: string | null
}

/**
 * store_settings — SAFE columns only. The private origin columns
 * (shop_address_private, shop_lat, shop_lng) are deliberately NOT part of
 * this type and never selected by the admin frontend (M6 §6).
 */
export interface StoreSettingsSafe {
  is_open: boolean
  order_cutoff_minutes: number | null
  delivery_fee_rate_per_km: number
  max_delivery_radius_km: number
  routing_provider: string
  min_order_g: number
  order_prefix: string
  owner_display_phone: string | null
  updated_at: string
}

/** Count of orders booked against a slot for a given delivery date */
export interface SlotBookingCount {
  delivery_slot_id: string
  count: number
}

export interface VerifyPaymentRequest {
  razorpay_order_id: string
  razorpay_payment_id: string
  razorpay_signature: string
}

export interface VerifyPaymentResponse {
  ok: boolean
  /** true ONLY after server-side HMAC verification + atomic state transition */
  payment_verified: boolean
  order_number?: string
  razorpay_payment_id?: string
  /** true when this was an idempotent replay of an already-verified payment */
  idempotent?: boolean
}
