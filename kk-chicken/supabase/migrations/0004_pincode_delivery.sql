-- =====================================================================
-- KK Chicken — Migration 0004: pincode/area-based delivery charges
--
-- Product decision (owner, final): Google Maps delivery verification is
-- REPLACED by an admin-configured AREA/PINCODE delivery-charge system.
--
-- This migration is ADDITIVE ONLY:
--   - no column is dropped, no row is modified, no historical order or
--     customer address is touched;
--   - the two orders CHECK constraints are widened (old values stay legal);
--   - the unique partial index prevents conflicting ACTIVE charges for the
--     same pincode (existing rows have NULL pincodes, so nothing conflicts).
--
-- Charge semantics: delivery_areas.delivery_charge is NULL until the owner
-- sets it in Admin → Delivery. NULL (or inactive) = area not orderable.
-- No charge is ever hardcoded here — owner-configured values only.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. delivery_areas.delivery_charge — admin-configured INR amount (§4)
-- ---------------------------------------------------------------------
alter table public.delivery_areas
  add column if not exists delivery_charge numeric(10, 2)
  check (delivery_charge is null or delivery_charge >= 0);

-- ---------------------------------------------------------------------
-- 2. Guard: the same pincode can have only ONE active delivery charge.
--    Prevents accidental conflicting charges from duplicate rows.
--    (Partial + WHERE pincode IS NOT NULL: the seeded example rows with
--    NULL pincodes are unaffected.)
-- ---------------------------------------------------------------------
create unique index if not exists delivery_areas_one_active_charge_per_pincode
  on public.delivery_areas (pincode)
  where is_active = true and pincode is not null;

-- ---------------------------------------------------------------------
-- 3. orders.location_source / orders.delivery_fee_source — widen the
--    allowed values for the new pincode-based flow. Old orders keep their
--    'customer_pin' / 'address_geocode' / 'google_routes' values.
-- ---------------------------------------------------------------------
alter table public.orders drop constraint if exists orders_location_source_check;
alter table public.orders add constraint orders_location_source_check
  check (location_source in ('customer_pin', 'address_geocode', 'pincode_area'));

alter table public.orders drop constraint if exists orders_delivery_fee_source_check;
alter table public.orders add constraint orders_delivery_fee_source_check
  check (delivery_fee_source in ('google_routes', 'delivery_area'));
