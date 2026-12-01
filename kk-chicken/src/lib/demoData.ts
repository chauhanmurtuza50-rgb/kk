import type { DeliveryArea, DeliverySlot, Product } from '@/types/domain'

/**
 * DEMO DATA — sandbox UI verification ONLY (Architecture §12 precedent:
 * "clearly-flagged mock with the identical interface").
 *
 * Used only when Supabase env vars are not configured (owner has not yet
 * shared the safe-public URL + anon key). As soon as real credentials are
 * set in .env, every hook reads the REAL database and this file is dead code.
 *
 * Prices below are clearly-marked demo values, NOT real prices — the owner
 * sets real per-kg prices in their Supabase `products` table (§10).
 */

export const DEMO_PRODUCTS: Product[] = [
  {
    id: 'demo-leg',
    name: 'Boneless Chicken Leg',
    slug: 'boneless-chicken-leg',
    description: 'Fresh boneless chicken leg, cut to order and delivered the same day.',
    price_per_kg: 290.0, // DEMO price — real price comes from the owner's DB
    min_weight_g: 1000, // FINAL rule: per-product 1 KG minimum
    step_g: 250,
    max_weight_g: 30000, // FINAL rule: per-product 30 KG maximum
    image_url: null,
    is_active: true,
    stock_status: 'in_stock',
    sort_order: 1,
    created_at: '',
    updated_at: '',
  },
  {
    id: 'demo-breast',
    name: 'Boneless Chicken Breast',
    slug: 'boneless-chicken-breast',
    description: 'Fresh boneless chicken breast, cut to order and delivered the same day.',
    price_per_kg: 310.0, // DEMO price — real price comes from the owner's DB
    min_weight_g: 1000, // FINAL rule: per-product 1 KG minimum
    step_g: 250,
    max_weight_g: 30000, // FINAL rule: per-product 30 KG maximum
    image_url: null,
    is_active: true,
    stock_status: 'in_stock',
    sort_order: 2,
    created_at: '',
    updated_at: '',
  },
]

export const DEMO_AREAS: DeliveryArea[] = [
  // PINCODE FLOW: areas are the admin-configured coverage list. In preview
  // mode there is no backend, so these structural placeholders carry no
  // charges (delivery_charge: null = not orderable) — never fake prices.
  { id: 'demo-area-1', area_name: 'Kalyan', pincode: null, is_active: true, note: null, delivery_charge: null },
  { id: 'demo-area-2', area_name: 'Thane', pincode: null, is_active: true, note: null, delivery_charge: null },
]

/**
 * DEMO delivery slots — structural preview only (M3 checkout UI needs slot
 * markup before real credentials are configured). Real slots come from the
 * owner's `delivery_slots` table; these are replaced the moment .env is set.
 */
export const DEMO_SLOTS: DeliverySlot[] = [
  { id: 'demo-slot-1', label: 'Morning (9 AM – 12 PM)', start_time: '09:00', end_time: '12:00', max_orders: 10, is_active: true, sort_order: 1 },
  { id: 'demo-slot-2', label: 'Afternoon (12 PM – 4 PM)', start_time: '12:00', end_time: '16:00', max_orders: 10, is_active: true, sort_order: 2 },
  { id: 'demo-slot-3', label: 'Evening (4 PM – 7 PM)', start_time: '16:00', end_time: '19:00', max_orders: 10, is_active: true, sort_order: 3 },
]
