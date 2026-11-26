-- =====================================================================
-- KK Chicken — Migration 0001: Schema
-- Architecture v3.1 §3 (all 9 tables) — Supabase PostgreSQL
-- No shop coordinates, no secrets, no real prices in this file (§10).
-- Idempotent-friendly for a fresh project; applied via `supabase db push`.
-- =====================================================================

-- gen_random_uuid() (built-in in PG 13+; pgcrypto kept for sha256 usage
-- planned in the delivery_quotes address hashing at edge-function level)
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Common columns
-- ---------------------------------------------------------------------
-- created_at / updated_at: timestamptz, now() defaults; updated_at kept
-- current by trigger touch_updated_at() below.

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- §3.1 profiles — admin accounts (1:1 with auth.users)
-- ---------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text,
  phone       text,
  role        text not null default 'staff' check (role in ('admin', 'staff')),
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- §3.2 products
-- price_per_kg: OWNER SETS REAL PRICE — seeded 0.00 as explicit placeholder
-- (§10 <PRODUCT_PRICE_LEG>/<PRODUCT_PRICE_BREAST>); 0 means "not set yet".
-- ---------------------------------------------------------------------
create table public.products (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  slug          text not null unique,
  description   text,
  price_per_kg  numeric(10, 2) not null default 0.00 check (price_per_kg >= 0),
  min_weight_g  integer not null default 500 check (min_weight_g >= 500),
  step_g        integer not null default 250 check (step_g > 0),
  max_weight_g  integer not null default 5000 check (max_weight_g >= min_weight_g),
  image_url     text,
  is_active     boolean not null default true,
  stock_status  text not null default 'in_stock'
                check (stock_status in ('in_stock', 'low_stock', 'out_of_stock')),
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create trigger trg_products_updated_at
  before update on public.products
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- §3.3 delivery_areas — OPTIONAL display of EXAMPLE areas only.
-- v3 (owner correction v3.2): NOT a whitelist. Eligibility/fees come ONLY
-- from live Google driving distance <= 30 KM for ANY locality. Seed rows
-- (Kalyan/Thane/Ghansoli) are illustrations the admin may edit freely.
-- No shop address or coordinates here.
-- ---------------------------------------------------------------------
create table public.delivery_areas (
  id         uuid primary key default gen_random_uuid(),
  area_name  text not null,
  pincode    char(6) check (pincode ~ '^\d{6}$'),  -- optional <PINCODE> hint
  is_active  boolean not null default true,
  note       text,
  unique (area_name, pincode)
);

-- ---------------------------------------------------------------------
-- §3.4 delivery_slots
-- ---------------------------------------------------------------------
create table public.delivery_slots (
  id          uuid primary key default gen_random_uuid(),
  label       text not null,
  start_time  time not null,
  end_time    time not null,
  max_orders  integer not null check (max_orders > 0),  -- per-slot daily capacity, enforced server-side
  is_active   boolean not null default true,
  sort_order  integer not null default 0,
  check (end_time > start_time)
);

-- ---------------------------------------------------------------------
-- §3.5 store_settings — SINGLETON row (id = 1), FULLY PRIVATE (§4.1).
-- Holds the private routing origin (shop lat/lng) — zero anon policies.
-- shop_lat/shop_lng: <SHOP_LAT>/<SHOP_LNG> — owner sets via admin (M6); NULL until then.
-- order_cutoff_minutes: <ORDER CUTOFF> placeholder — owner decides; NULL until set.
-- ---------------------------------------------------------------------
create table public.store_settings (
  id                       integer primary key default 1 check (id = 1),
  is_open                  boolean not null default true,
  order_cutoff_minutes     integer check (order_cutoff_minutes > 0),
  shop_address_private     text,
  shop_lat                 numeric(10, 7),
  shop_lng                 numeric(10, 7),
  delivery_fee_rate_per_km numeric(10, 2) not null default 8.00,
  max_delivery_radius_km   numeric(5, 1) not null default 30.0 check (max_delivery_radius_km > 0),
  routing_provider         text not null default 'google_routes'
                           check (routing_provider in ('google_routes')),  -- v3 locked; no fallback provider
  owner_whatsapp_number    text,
  owner_display_phone      text,
  min_order_g              integer not null default 1000 check (min_order_g > 0),
  order_prefix             text not null default 'KK',
  updated_at               timestamptz not null default now()
);

create trigger trg_store_settings_updated_at
  before update on public.store_settings
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- §3.6 orders
-- Money + distance are computed ONLY in edge functions (§4.2); the client
-- never sends fees. delivery_distance_km is the Google Routes driving
-- distance from the private origin, persisted at order time.
-- ---------------------------------------------------------------------
create table public.orders (
  id                    uuid primary key default gen_random_uuid(),
  order_number          text unique,               -- generated at verify-payment
  customer_name         text not null,
  customer_phone        text not null check (customer_phone ~ '^[6-9]\d{9}$'),
  delivery_address      text not null,
  customer_lat          numeric(10, 7),            -- private: pin or geocoded point; audit trail only
  customer_lng          numeric(10, 7),
  location_source       text check (location_source in ('customer_pin', 'address_geocode')),
  area_id               uuid references public.delivery_areas (id),
  pincode               char(6) check (pincode ~ '^\d{6}$'),
  delivery_distance_km  numeric(6, 2),
  delivery_fee_source   text check (delivery_fee_source in ('google_routes'))
                        default 'google_routes',
  delivery_date         date not null,
  delivery_slot_id      uuid references public.delivery_slots (id),
  instructions          text,
  subtotal              numeric(10, 2) not null default 0 check (subtotal >= 0),
  delivery_fee          numeric(10, 2) not null default 0 check (delivery_fee >= 0),
  total                 numeric(10, 2) not null default 0 check (total >= 0),
  status                text not null default 'pending_payment' check (status in (
                          'pending_payment', 'paid', 'confirmed', 'preparing',
                          'out_for_delivery', 'delivered', 'cancelled')),
  payment_status        text not null default 'unpaid' check (payment_status in (
                          'unpaid', 'paid', 'failed', 'refunded')),
  razorpay_order_id     text,
  razorpay_payment_id   text,                      -- filled ONLY after HMAC verification (§4.2)
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create trigger trg_orders_updated_at
  before update on public.orders
  for each row execute function public.touch_updated_at();

create index idx_orders_status_date   on public.orders (status, delivery_date);
create index idx_orders_phone         on public.orders (customer_phone);
create index idx_orders_razorpay_oid  on public.orders (razorpay_order_id);

-- ---------------------------------------------------------------------
-- §3.7 delivery_quotes — cached geocode + route results (Google cost
-- control, §4.3). Failures cached too with shorter TTL. No anon policies.
-- ---------------------------------------------------------------------
create table public.delivery_quotes (
  id               uuid primary key default gen_random_uuid(),
  quote_key        text not null unique,          -- sha256(normalized address) | "pin:lat,lng" (~11 m grid)
  geocoded_lat     numeric(10, 7),
  geocoded_lng     numeric(10, 7),
  google_place_id  text,
  distance_km      numeric(6, 2),
  delivery_fee     numeric(10, 2),
  status           text not null check (status in (
                     'ok', 'geocode_failed', 'route_not_found', 'out_of_radius')),
  created_at       timestamptz not null default now(),
  expires_at       timestamptz not null
);

create index idx_quotes_expiry on public.delivery_quotes (expires_at);

-- ---------------------------------------------------------------------
-- §3.8 order_items — snapshots at purchase time
-- ---------------------------------------------------------------------
create table public.order_items (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.orders (id) on delete cascade,
  product_id    uuid references public.products (id),
  product_name  text not null,
  weight_g      integer not null check (weight_g >= 500),   -- per-item floor (§3.8)
  price_per_kg  numeric(10, 2) not null check (price_per_kg >= 0),
  line_total    numeric(10, 2) not null check (line_total >= 0)  -- server-computed
);

create index idx_order_items_order on public.order_items (order_id);

-- ---------------------------------------------------------------------
-- §3.9 payments — audit trail of every Razorpay event
-- ---------------------------------------------------------------------
create table public.payments (
  id                   uuid primary key default gen_random_uuid(),
  order_id             uuid references public.orders (id),
  razorpay_order_id    text,
  razorpay_payment_id  text,
  razorpay_signature   text,
  amount               numeric(10, 2),
  currency             text not null default 'INR',
  status               text,
  method               text,
  error_description    text,
  raw_event            jsonb,
  created_at           timestamptz not null default now()
);

create index idx_payments_order on public.payments (order_id);

-- ---------------------------------------------------------------------
-- §3.10 notification_logs — WhatsApp send attempts (retry/re-send, §6)
-- ---------------------------------------------------------------------
create table public.notification_logs (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid references public.orders (id),
  channel        text not null default 'whatsapp' check (channel in ('whatsapp')),
  recipient      text,
  template_name  text,
  status         text not null check (status in ('sent', 'failed')),
  error_message  text,
  payload        jsonb,
  created_at     timestamptz not null default now()
);

create index idx_notification_logs_order on public.notification_logs (order_id);
