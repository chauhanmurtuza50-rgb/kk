-- =====================================================================
-- KK Chicken — PROPOSED migration 0005: admin order-update hardening
--
-- *** NOT APPLIED — REQUIRES OWNER APPROVAL — DO NOT RUN ***
--
-- This file is a PROPOSAL ONLY. It has NOT been executed against the live
-- Supabase project and MUST NOT be run without explicit owner approval.
--
-- WHY (M6 §5 — "Never allow an admin action to mark an unpaid order as paid"):
--   The admin panel ALREADY enforces this in application code (M6):
--     * 'paid' is not a legal admin status transition (rejected before any
--       DB call),
--     * admin code writes ONLY the orders.status column,
--     * payment_status / razorpay_* / money columns are never touched.
--   However, a holder of an ADMIN user token (authenticated role) could
--   still call the REST API directly and write those columns, because
--   orders_admin_update (0002) permits UPDATE on all columns for admins.
--   This proposal moves that guarantee INTO the database, so it holds even
--   against a rogue/misused admin token.
--
-- WHAT IT ADDS: one BEFORE UPDATE trigger on public.orders that, for every
-- NON-service-role session, blocks any change to:
--   payment_status, razorpay_order_id, razorpay_payment_id,
--   subtotal, delivery_fee, total, customer_* / delivery_* / money snapshot
--   columns (order items are snapshots and must never be rewritten).
--   Admin sessions may change ONLY status (and instructions, a benign
--   convenience). Service role (M3/M4 edge functions) is unaffected —
--   verify-payment / razorpay-webhook keep full write access.
--
-- IMPACT: additive only. No column changes, no data changes, no policy
-- changes. Nothing in the current code breaks: the admin panel writes
-- status only; the edge functions run as service_role and bypass the guard.
-- =====================================================================

create or replace function public.guard_admin_order_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  jwt_role text := coalesce(
    current_setting('request.jwt.claim.role', true), 'anon'
  );
begin
  -- Edge functions (M3/M4) run with service_role and must keep full access.
  if jwt_role = 'service_role' then
    return new;
  end if;

  -- Payment state can NEVER be changed by a client session — not even admin.
  if new.payment_status is distinct from old.payment_status
     or new.razorpay_order_id is distinct from old.razorpay_order_id
     or new.razorpay_payment_id is distinct from old.razorpay_payment_id then
    raise exception 'orders: payment columns are managed by payment verification only';
  end if;

  -- Money + snapshots are computed at order time by edge functions only.
  if new.subtotal is distinct from old.subtotal
     or new.delivery_fee is distinct from old.delivery_fee
     or new.total is distinct from old.total
     or new.customer_name is distinct from old.customer_name
     or new.customer_phone is distinct from old.customer_phone
     or new.delivery_address is distinct from old.delivery_address
     or new.delivery_date is distinct from old.delivery_date
     or new.delivery_slot_id is distinct from old.delivery_slot_id
     or new.delivery_distance_km is distinct from old.delivery_distance_km then
    raise exception 'orders: order snapshots and amounts are immutable from clients';
  end if;

  -- Admin sessions may change ONLY the fulfilment status (and instructions).
  if jwt_role = 'authenticated' then
    if new.status is distinct from old.status then
      if new.status = 'paid' then
        raise exception 'orders: status "paid" can only be set by payment verification';
      end if;
    end if;
    return new;
  end if;

  -- anon: RLS already blocks all updates; belt-and-braces rejection here.
  raise exception 'orders: updates are not permitted for this session';
end;
$$;

drop trigger if exists trg_orders_guard_admin_update on public.orders;
create trigger trg_orders_guard_admin_update
  before update on public.orders
  for each row execute function public.guard_admin_order_update();

-- Rollback (if ever needed):
--   drop trigger if exists public.trg_orders_guard_admin_update on public.orders;
--   drop function if exists public.guard_admin_order_update();
