-- =====================================================================
-- KK Chicken — Migration 0003: Seed data
-- Architecture v3.1 §3.2/§3.3/§3.4/§3.5 + §10 placeholders.
--
-- PLACEHOLDER RULE (owner requirement: nothing invented):
--   * Product prices are seeded 0.00 = "owner has not set a real price yet"
--     (§10 <PRODUCT_PRICE_LEG>/<PRODUCT_PRICE_BREAST>). The owner sets real
--     prices in Admin > Products (M6) or via a direct SQL update.
--   * Slot times below are structural defaults for RLS testing — the owner
--     adjusts labels/times/capacity in Admin > Delivery (M6)
--     (§10 <SLOT TIMES>).
--   * Shop coordinates are NOT seeded (<SHOP_LAT>/<SHOP_LNG> — owner-only,
--     private; set in Admin > Settings, M6).
--   * No WhatsApp number, no pincodes, no credentials are invented here.
--
-- All inserts are idempotent (safe to re-run).
-- =====================================================================

-- ---------------------------------------------------------------------
-- store_settings — the SINGLETON private row (§3.5)
-- Rates below are the owner-confirmed business rules (v3): ₹8/KM,
-- 30.0 KM driving cap, 1000 g cart minimum, prefix "KK".
-- ---------------------------------------------------------------------
insert into public.store_settings (
  id,
  is_open,
  shop_address_private,
  delivery_fee_rate_per_km,
  max_delivery_radius_km,
  routing_provider,
  min_order_g,
  order_prefix
) values (
  1,
  true,
  'Global Complex, Bhiwandi',  -- PRIVATE — never exposed by any anon query (§4.1)
  8.00,
  30.0,
  'google_routes',
  1000,
  'KK'
)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- products — the 2 launch products (§3.2, §9)
-- price_per_kg = 0.00 is an explicit "not set" placeholder, NOT a real price.
-- ---------------------------------------------------------------------
insert into public.products (name, slug, description, price_per_kg, min_weight_g, step_g, max_weight_g, is_active, sort_order)
values
  ('Boneless Chicken Leg',
   'boneless-chicken-leg',
   'Fresh boneless chicken leg, cut to order and delivered the same day.',
   0.00,  -- <PRODUCT_PRICE_LEG> — OWNER SETS REAL PRICE (§10)
   500, 250, 5000, true, 1),
  ('Boneless Chicken Breast',
   'boneless-chicken-breast',
   'Fresh boneless chicken breast, cut to order and delivered the same day.',
   0.00,  -- <PRODUCT_PRICE_BREAST> — OWNER SETS REAL PRICE (§10)
   500, 250, 5000, true, 2)
on conflict (slug) do nothing;

-- ---------------------------------------------------------------------
-- delivery_areas — EXAMPLE areas only, NOT a whitelist (§3.3, §7)
-- Owner correction v3.2: Kalyan/Thane/Ghansoli are illustrations; admin may
-- add/remove freely. Eligibility ALWAYS comes from live Google driving
-- distance ≤ 30 KM, for ANY locality — listed or not.
-- pincode left NULL — owner adds real pincodes (<PINCODE> §10).
-- ---------------------------------------------------------------------
insert into public.delivery_areas (area_name, pincode, is_active, note)
values
  ('Kalyan',    null, true, null),
  ('Thane',     null, true, null),
  ('Ghansoli',  null, true, null)
on conflict (area_name, pincode) do nothing;

-- ---------------------------------------------------------------------
-- delivery_slots — structural defaults for RLS/capacity testing (§3.4)
-- Times/capacity are OWNER-ADJUSTABLE placeholders (§10 <SLOT TIMES>);
-- per-slot capacity IS enforced server-side at create-order (§7).
-- ---------------------------------------------------------------------
insert into public.delivery_slots (label, start_time, end_time, max_orders, is_active, sort_order)
values
  ('Morning (9 AM – 12 PM)',   '09:00', '12:00', 10, true, 1),
  ('Afternoon (12 PM – 4 PM)', '12:00', '16:00', 10, true, 2),
  ('Evening (4 PM – 7 PM)',    '16:00', '19:00', 10, true, 3)
on conflict do nothing;
