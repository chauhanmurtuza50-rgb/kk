-- =====================================================================
-- KK Chicken — Migration 0002: Row Level Security
-- Architecture v3.1 §4.1 policy matrix — authorization enforced IN THE
-- DATABASE, not just in the UI (§4.5).
--
-- Model:
--   * anon / authenticated (customers): read only the public display data
--     (active products, active slots, locality list, own profile row).
--     NO access whatsoever to orders, order_items, payments,
--     notification_logs, delivery_quotes, store_settings.
--   * admin: profiles.role = 'admin' (checked by is_admin(), below).
--   * service role (edge functions): Supabase service key has bypassrls —
--     full access by design, used only inside edge functions (§4.4).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Helper: is_admin() — SECURITY DEFINER so policies can check profiles
-- without recursive RLS on profiles itself (§4.1).
-- ---------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- ---------------------------------------------------------------------
-- Enable RLS everywhere (§3: "All tables have RLS enabled")
-- ---------------------------------------------------------------------
alter table public.profiles         enable row level security;
alter table public.products         enable row level security;
alter table public.delivery_areas   enable row level security;
alter table public.delivery_slots   enable row level security;
alter table public.store_settings   enable row level security;
alter table public.orders           enable row level security;
alter table public.delivery_quotes  enable row level security;
alter table public.order_items      enable row level security;
alter table public.payments         enable row level security;
alter table public.notification_logs enable row level security;

-- ---------------------------------------------------------------------
-- profiles — SELECT own row only; admin reads all (§4.1)
-- ---------------------------------------------------------------------
create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using (id = auth.uid());

create policy "profiles_admin_select_all"
  on public.profiles for select
  to authenticated
  using (public.is_admin());

-- Role promotion (staff -> admin) happens ONLY via SQL by the project
-- owner / service role — no client-writable policy exists on purpose.

-- ---------------------------------------------------------------------
-- products — anon: SELECT where is_active; admin: full CRUD (§4.1)
-- ---------------------------------------------------------------------
create policy "products_select_active"
  on public.products for select
  to anon, authenticated
  using (is_active);

create policy "products_admin_all"
  on public.products for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------
-- delivery_areas — anon: SELECT where is_active (locality names only);
-- admin: full CRUD (§4.1). Table carries no shop address/coordinates.
-- ---------------------------------------------------------------------
create policy "delivery_areas_select_active"
  on public.delivery_areas for select
  to anon, authenticated
  using (is_active);

create policy "delivery_areas_admin_all"
  on public.delivery_areas for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------
-- delivery_slots — anon: SELECT where is_active; admin: full CRUD (§4.1)
-- ---------------------------------------------------------------------
create policy "delivery_slots_select_active"
  on public.delivery_slots for select
  to anon, authenticated
  using (is_active);

create policy "delivery_slots_admin_all"
  on public.delivery_slots for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------
-- store_settings — NO anon/authenticated policy at all: not even SELECT
-- (§4.1). Holds the private routing origin. Admin: SELECT + UPDATE only.
-- ---------------------------------------------------------------------
create policy "store_settings_admin_select"
  on public.store_settings for select
  to authenticated
  using (public.is_admin());

create policy "store_settings_admin_update"
  on public.store_settings for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------
-- orders — NO direct customer access: created/read only via edge
-- functions (§4.1, §4.2). Admin: SELECT + status UPDATE.
-- ---------------------------------------------------------------------
create policy "orders_admin_select"
  on public.orders for select
  to authenticated
  using (public.is_admin());

create policy "orders_admin_update"
  on public.orders for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------
-- order_items — NO anon access; admin: SELECT (§4.1)
-- (rows are inserted only by the service role inside create-order)
-- ---------------------------------------------------------------------
create policy "order_items_admin_select"
  on public.order_items for select
  to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------
-- payments — NO anon access; admin: SELECT (§4.1)
-- (inserted only by verify-payment / razorpay-webhook service role)
-- ---------------------------------------------------------------------
create policy "payments_admin_select"
  on public.payments for select
  to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------
-- notification_logs — NO anon access; admin: SELECT (§4.1)
-- ---------------------------------------------------------------------
create policy "notification_logs_admin_select"
  on public.notification_logs for select
  to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------
-- delivery_quotes — NO anon access (cache may contain geocoded customer
-- points); admin: SELECT for audit (§4.1)
-- ---------------------------------------------------------------------
create policy "delivery_quotes_admin_select"
  on public.delivery_quotes for select
  to authenticated
  using (public.is_admin());

-- =====================================================================
-- End of RLS. Summary of what anon/authenticated can do:
--   readable:  active products, active slots, active localities, own profile
--   invisible: store_settings, orders, order_items, payments,
--              notification_logs, delivery_quotes (no policy = no rows,
--              even via direct API calls — §4.5)
-- =====================================================================
