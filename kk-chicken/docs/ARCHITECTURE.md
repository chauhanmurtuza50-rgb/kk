# KK Chicken — Architecture & Development Plan

> Status: **v3.2 — OWNER REQUIREMENT CORRECTION APPLIED (delivery areas are examples, NOT a whitelist). M1a approved & delivered; M1b RLS tests pending owner execution; M2 approved to start.**
> Business: Fresh raw chicken (boneless leg / boneless breast) home delivery from **Global Complex, Bhiwandi, Maharashtra, India** (address stored PRIVATELY only).
> Constraint: The shop's exact address, GPS coordinates and the Google API key must NEVER appear on the public website or in frontend code.
>
> **v3.2 change log (owner final requirement correction — delivery areas):**
> 1. **No fixed locality list.** Kalyan, Thane and Ghansoli were **examples only** — they are NOT a whitelist, NOT eligibility rules, and NOT a required list. **ANY locality is servable if its actual driving road distance from the private Global Complex origin is ≤ 30 KM** (Google Routes API, backend-only, never straight-line). The `delivery_areas` table is now an **optional, admin-curated display of example areas** ("e.g. Kalyan, Thane, Ghansoli…") — it must never imply that unlisted areas are excluded, and eligibility NEVER reads this table. Storefront messaging leads with "We deliver within 30 KM by road" and shows example areas only as illustrations.
> 2. Order rules re-confirmed unchanged: **1 KG minimum applies to the COMBINED cart** (any mix, e.g. 500 g + 500 g), 250 g quantity increments, 500 g per-product floor; 1.5 KG / 2 KG+ allowed; combined carts below 1 KG are blocked.
>
> **v3.1 change log (owner clarifications applied — no business rules changed):**
> 1. **Supabase dependency made explicit:** a real Supabase project (URL + anon key + service role) is required **BEFORE M1 starts** — migrations and RLS are applied and tested against the real project from day one. No mock database for schema/RLS. See §11 (M1) and §12.
> 2. **Map-pin location picker added to checkout:** customers can optionally drop an exact pin on a map (Leaflet + OpenStreetMap — open-source, **no API key in the frontend**) alongside full address + pincode, so Google Routes computes distance from a precise point. Pin coordinates are used only server-side. See §1, §4.3, §7, §9.
>
> **v3 change log (owner requirements applied):**
> 1. Distance engine switched from per-area stored distances (Option A) to **live Google Maps Platform routing** (Option B): **Geocoding API** converts the customer's delivery address to coordinates; **Routes API (Compute Routes, driving mode)** computes the actual road distance from the private Global Complex origin.
> 2. Fee = **₹8 × actual driving road distance**; eligibility capped at **30 KM driving distance** — orders beyond 30 KM are **rejected**.
> 3. Distance + fee are computed **only inside Supabase Edge Functions** (never in the browser, never Haversine/straight-line).
> 4. Google API key stored **only** in Supabase Edge Function secrets; shop coordinates only in the private `store_settings` row.
> 5. Unavailable routes / invalid addresses are handled safely with clear customer-facing errors — no fallback to straight-line distance.
> 6. Calculated `delivery_distance_km` and `delivery_fee` are **persisted on the order record** for audit.
> 7. v2 items still in force: 1 KG combinable cart minimum, 500 g per-item floor, Razorpay server-side verification, WhatsApp Cloud API notification, admin dashboard, RLS everywhere.

---

## 1. Scope & Guiding Rules

| Rule | Implementation |
|---|---|
| Products at launch | Exactly 2: **Boneless Chicken Leg**, **Boneless Chicken Breast** |
| Minimum weight per product | 500 g per product selection (weight selector floor) |
| Minimum total cart weight | **1 KG (1000 g) across the whole cart** — Leg and Breast can be combined to reach it; enforced in cart UI and again server-side |
| Custom weight | Customer picks weight per product; price = weight × price-per-kg |
| Multiple items | Full cart supporting both products |
| Delivery radius | Maximum **30 KM actual driving road distance** from the shop, computed live via Google Maps Routes API on the backend; orders beyond 30 KM are **rejected at `create-order`** (server-side, never client-side) |
| Delivery charge | **₹8 per KM × actual driving road distance** returned by Google Routes API for the customer's geocoded address (e.g. 6.5 KM = ₹52; fee = round(distance_km × 8) to the nearest rupee). Rate stored in private settings so it can change without code changes |
| Distance engine | **Google Maps Platform, backend-only**: Geocoding API (address → coordinates) + Routes API Compute Routes (private origin → customer coordinates, driving). **No Haversine / straight-line fallback ever.** Computed exclusively in Edge Functions; the calculated distance and fee are saved on the order record |
| Location pin at checkout | Customer enters full address + pincode and can **optionally drop an exact pin on a map** (recommended — improves distance accuracy). Map = Leaflet + OpenStreetMap tiles (open-source, zero cost, **no API key in the frontend**). Pin coordinates are sent to the backend and used as the Routes destination; when no pin is set, the address is geocoded server-side as today. The map shows only the customer's own surroundings — the shop is never plotted |
| Payment | Razorpay (online only); order is NOT confirmed until **server-side** signature verification passes |
| Order notification | Owner's WhatsApp via WhatsApp Business **Cloud API** (Meta), triggered automatically after payment verification |
| Address privacy | Shop location = **"Global Complex, Bhiwandi"** + GPS coordinates, stored ONLY in the private `store_settings` row (anon has no access at all). Public site never shows the shop address, coordinates, or a map pinpointing the shop. The customer is shown only the fee for their **own** address |
| Delivery area model | **No whitelist.** Any address within **≤ 30 KM actual driving road distance** (Google Routes, backend) is eligible; beyond is rejected. Any locality names shown on the site are **examples only** and never act as an eligibility filter |
| No invented secrets | All keys, phone numbers, prices, fees are `<PLACEHOLDERS>` listed in §10 |
| Design | Premium, modern, mobile-first, responsive, Android-friendly (large touch targets ≥44px, sticky bottom cart bar) |

---

## 2. System Architecture

```
                        ┌─────────────────────────────┐
                        │   Customer (mobile browser) │
                        └──────────────┬──────────────┘
                                       │ HTTPS
                        ┌──────────────▼──────────────┐
                        │  React + Vite + Tailwind SPA │
                        │  (static hosting / CDN)      │
                        │  - Catalog & weight selector │
                        │  - Cart (client state)       │
                        │  - Checkout forms            │
                        │  - Map pin picker (Leaflet + │
                        │    OpenStreetMap, no key)    │
                        │  - Razorpay Checkout.js      │
                        └───┬───────────────┬─────────┘
        public anon key     │               │  key_id only (public)
        (read catalog)      │               │
                  ┌─────────▼──────┐   ┌────▼───────────────────────┐
                  │ Supabase Auth  │   │  Supabase Edge Functions    │
                  │ (admin login)  │   │  (service-role, secrets)    │
                  └────────────────┘   │  ├─ quote-delivery          │
                                       │  │   ├ geocode address      │──► Google Geocoding API
                                       │  │   ├ compute road dist    │──► Google Routes API
                                       │  │   └ returns fee (cached, │     (keys in edge secrets
                                       │  │     rate-limited)        │      — NEVER in frontend)
                                       │  ├─ create-order            │
                                       │  │   ├ validates cart server-side
                                       │  │   ├ re-runs geocode + route (authoritative)
                                       │  │   ├ rejects > 30 KM driving dist
                                       │  │   ├ saves distance_km + fee on order
                                       │  │   ├ creates Razorpay order │──► Razorpay API
                                       │  │   └ inserts pending order
                                       │  ├─ verify-payment           │
                                       │  │   ├ HMAC signature check  │◄─ Razorpay
                                       │  │   ├ marks order PAID       │
                                       │  │   └ triggers WhatsApp      │──► WhatsApp Cloud API
                                       │  ├─ razorpay-webhook (backup)│◄─ Razorpay webhook
                                       │  └─ rate-limited, no CORS *  │
                  ┌────────────────────▼─────────────────────┐
                  │  Supabase PostgreSQL + Row Level Security │
                  │  products / orders / slots / areas /      │
                  │  settings(private shop address,           │
                  │  coordinates, ₹8/km rate) / logs          │
                  └───────────────────────────────────────────┘
```

Key principle: **the client never computes money**. Prices, delivery fees, totals, stock, slot availability and order status are all decided server-side. The browser only *displays*.

---

## 3. Database Schema (Supabase PostgreSQL)

All tables have RLS enabled (policies in §4).

### 3.1 `profiles` — admin accounts
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | → `auth.users.id` |
| full_name | text | |
| phone | text | |
| role | text | `'admin'` \| `'staff'`, default `'staff'` |
| created_at | timestamptz | |

### 3.2 `products`
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| name | text | "Boneless Chicken Leg" / "Boneless Chicken Breast" |
| slug | text unique | `boneless-chicken-leg` |
| description | text | |
| price_per_kg | numeric(10,2) | **placeholder — owner sets real price** |
| min_weight_g | int | default `500` (per-product floor) |
| step_g | int | default `250` (weight increment — default adopted, §12) |
| max_weight_g | int | default `5000` |
| image_url | text | storage path |
| is_active | boolean | default true |
| stock_status | text | `'in_stock'` \| `'low_stock'` \| `'out_of_stock'` |
| sort_order | int | |
| created_at / updated_at | timestamptz | |

### 3.3 `delivery_areas` (public-readable OPTIONAL display of example areas — NOT a whitelist; NO shop address, NO shop coordinates, NO fee source)
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| area_name | text | seed rows are **examples only** (Kalyan, Thane, Ghansoli were owner's examples); admin may add/remove freely — this list NEVER gates eligibility |
| pincode | char(6) | optional `<PINCODE>` — used only as a hint for the address form's pincode field |
| is_active | boolean | controls whether the locality appears in the public "We deliver to" list |
| note | text | optional, e.g. "selected societies only" |

**This table never drives eligibility or fees.** With live Google routing, whether an address is servable and what the fee is are decided at quote/order time by the **actual driving distance ≤ 30 KM** — for ANY locality, listed or not. This table is only an optional, admin-curated "for example: Kalyan, Thane, Ghansoli…" display. No distance or fee column exists here. **Storefront rule (v3.2): eligibility messaging must never imply a closed list of areas.**

### 3.4 `delivery_slots`
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| label | text | "Morning (9 AM – 12 PM)" |
| start_time / end_time | time | |
| max_orders | int | per-slot daily capacity (enforced server-side, per §12 defaults) |
| is_active | boolean | |
| sort_order | int | |

### 3.5 `store_settings` — SINGLETON row, fully private
| Column | Type | Notes |
|---|---|---|
| id | int PK | always 1 |
| is_open | boolean | store open/closed toggle |
| order_cutoff_minutes | int | minutes before slot when ordering closes (per §12 defaults) |
| shop_address_private | text | **"Global Complex, Bhiwandi"** — set by owner, **never exposed publicly** |
| shop_lat / shop_lng | numeric | `<SHOP_LAT>` / `<SHOP_LNG>` — required for the 30 KM radius + distance model; owner provides exact pin-drop coordinates in admin; **never exposed publicly** |
| delivery_fee_rate_per_km | numeric(10,2) | **8.00** — the ₹8/KM rate; admin-editable without code changes |
| max_delivery_radius_km | numeric(5,1) | **30.0** — hard cap on **driving distance** returned by Google Routes API; orders beyond are rejected |
| routing_provider | text | `'google_routes'` (v3 locked; no straight-line fallback provider exists) |
| owner_whatsapp_number | text | `<OWNER WHATSAPP NUMBER>` |
| owner_display_phone | text | optional public contact — placeholder, blank until owner provides |
| min_order_g | int | **1000** (1 KG total cart minimum; products may be combined) |
| order_prefix | text | "KK" → order numbers like `KK-2601-0042` |
| updated_at | timestamptz | |

### 3.6 `orders`
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| order_number | text unique | generated in verify-payment step |
| customer_name | text | |
| customer_phone | text | 10-digit Indian mobile, validated |
| delivery_address | text | customer's full address (as typed) |
| customer_lat / customer_lng | numeric | **delivery-point coordinates** — the customer's dropped map pin when provided, otherwise the Geocoding API result for their address; stored for the route audit trail; treated as private (only returned to admins / the customer's own order lookup) |
| location_source | text | `'customer_pin'` \| `'address_geocode'` — records how the delivery point was determined |
| area_id | uuid → delivery_areas | optional link to the matched locality (display only) |
| pincode | char(6) | |
| delivery_distance_km | numeric(6,2) | **actual driving distance from Global Complex, returned by Google Routes API and persisted here at order time** |
| delivery_fee_source | text | `'google_routes'` — audit trail of how the fee was computed (v3: always this value; the fee is NEVER accepted from the client) |
| delivery_date | date | restricted to allowed window |
| delivery_slot_id | uuid → delivery_slots | |
| instructions | text | optional |
| subtotal / delivery_fee / total | numeric(10,2) | computed server-side; `delivery_fee = round(delivery_distance_km × rate)` |
| status | text | `pending_payment → paid → confirmed → preparing → out_for_delivery → delivered` (+ `cancelled`) |
| payment_status | text | `unpaid` \| `paid` \| `failed` \| `refunded` |
| razorpay_order_id | text | |
| razorpay_payment_id | text | filled only after verification |
| created_at / updated_at | timestamptz | |

### 3.7 `delivery_quotes` — cached geocode + route results (cost control for Google API usage)
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| quote_key | text unique | for address quotes: SHA-256 of the normalized (trimmed, lowercased, pincode-appended) address; for pin quotes: the pin coordinates rounded to 4 decimals (~11 m grid) as `pin:lat,lng` |
| geocoded_lat / geocoded_lng | numeric | customer-side coordinates from Geocoding API |
| google_place_id | text | Geocoding API place_id for re-validation |
| distance_km | numeric(6,2) | driving distance from Routes API |
| delivery_fee | numeric(10,2) | `round(distance_km × rate)` at quote time |
| status | text | `'ok'` \| `'geocode_failed'` \| `'route_not_found'` \| `'out_of_radius'` — failures are cached too, with a shorter TTL |
| created_at / expires_at | timestamptz | TTL (e.g. 24 h) so rate changes and road changes re-quote |

### 3.8 `order_items`
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| order_id | uuid → orders (cascade delete) | |
| product_id | uuid → products | |
| product_name | text | snapshot at purchase time |
| weight_g | int | check `>= 500` |
| price_per_kg | numeric | snapshot at purchase time |
| line_total | numeric | server-computed |

### 3.9 `payments` — audit trail of every Razorpay event
| Column | Type |
|---|---|
| id, order_id, razorpay_order_id, razorpay_payment_id, razorpay_signature | uuid / text |
| amount, currency (default INR), status, method | numeric / text |
| error_description | text |
| raw_event | jsonb |
| created_at | timestamptz |

### 3.10 `notification_logs`
| Column | Type |
|---|---|
| id, order_id | uuid |
| channel | `'whatsapp'` |
| recipient, template_name | text |
| status | `'sent'` \| `'failed'` |
| error_message | text |
| payload | jsonb |
| created_at | timestamptz |

---

## 4. Security Plan (defense in depth)

### 4.1 Row Level Security policies
| Table | anon / customer role | admin (role='admin' in profiles) | service role (edge functions) |
|---|---|---|---|
| products | SELECT where `is_active` | full CRUD | full |
| delivery_areas | SELECT where `is_active` (locality names only) | full CRUD | full |
| delivery_quotes | **NO access** | SELECT (audit) | full |
| delivery_slots | SELECT where `is_active` | full CRUD | full |
| store_settings | **NO access** (not even SELECT) | SELECT + UPDATE | full |
| orders | **NO direct access** — created/read only via edge functions; later a customer lookup is done via an edge function that checks phone + order number | SELECT + status UPDATE | full |
| order_items | **NO direct access** | SELECT | full |
| payments | **NO access** | SELECT | full |
| notification_logs | **NO access** | SELECT | full |
| profiles | SELECT own row only | SELECT all | full |

Helper: `create function is_admin() returns boolean language sql security definer stable` — checks `profiles.role` for `auth.uid()`. All admin policies call it, so authorization is enforced **in the database**, not just in the UI.

### 4.2 Payment & delivery-fee security (the critical part)
1. **`quote-delivery` edge function** (used during checkout for display): accepts either a full address (+ pincode) or a customer-dropped pin (lat/lng). Address path: normalizes + hashes it, checks the `delivery_quotes` cache (TTL 24 h) to avoid repeat Google API charges; on a miss it calls **Geocoding API** (address → coordinates) and **Routes API Compute Routes** (driving distance from the private Global Complex origin). Pin path: validates the coordinates (numeric, inside the India bounding box, and — when the address also geocoded successfully — within 5 KM of the geocoded point as an anti-abuse sanity check; this check is neither fee nor eligibility math, so it does not violate the no-straight-line rule) and routes from the pin. Computes `fee = round(distance_km × rate)`, caches the result and returns only `{ servable, distance_km, delivery_fee, map_center }` — never shop coordinates, never raw Google payloads. Rate-limited per IP/phone to prevent API-cost abuse.
2. **`create-order` edge function** (authoritative, ignores everything the client sent except the raw inputs — cart items, address, pincode, optional pin coordinates): re-prices the entire cart from the DB, validates **total cart weight ≥ 1000 g (1 KG, combinable across both products)** and each item ≥ 500 g, **re-runs geocode + route itself** using the pin coordinates when provided (else the geocoded address; cache or fresh — the client's quoted fee is never trusted), **rejects driving distance > 30 KM**, recomputes the fee server-side, checks slot/date availability and store `is_open`, **persists `customer_lat/lng`, `location_source`, `delivery_distance_km`, `delivery_fee` and `delivery_fee_source='google_routes'` on the order**, then creates a Razorpay order via Razorpay REST API and inserts the `pending_payment` order.
3. Customer pays via Razorpay Checkout.js using **only the public `RAZORPAY_KEY_ID`**.
4. `verify-payment` edge function computes `HMAC_SHA256(razorpay_order_id + "|" + razorpay_payment_id, RAZORPAY_KEY_SECRET)` and compares with the returned signature in constant time. Only on a match: mark `payment_status='paid'`, `status='confirmed'`, generate order number, log to `payments`. Idempotent — re-verification of the same payment cannot double-confirm or double-notify.
5. `razorpay-webhook` edge function independently verifies `x-razorpay-signature` (webhook secret) on `payment.captured` — a safety net if the customer closes the browser after paying.

### 4.3 Google Maps Platform usage rules (v3)
- **Backend-only**: both Geocoding API and Routes API are called exclusively from Edge Functions. The frontend never loads a Google SDK, never holds a Google key, and never computes distance.
- **Key hygiene**: one `<GOOGLE_MAPS_API_KEY>` stored as a Supabase Edge Function secret, restricted in Google Cloud Console to **Geocoding API + Routes API only** (no Maps JavaScript/Static APIs), with billing and quota alerts enabled.
- **No Haversine / straight-line fallback ever** — if Geocoding or Routes fails or returns no route, the flow returns a safe error; it does NOT approximate distance to keep the order alive (owner requirement #10).
- **Safe failure handling**: Geocoding `ZERO_RESULTS` → "We couldn't locate that address — please add a landmark or nearby pincode"; Routes `NOT_FOUND` / zero route → "No driving route found to your address"; Google outage/timeout (one retry, then fail) → "Delivery availability temporarily unavailable, please try again"; distance > 30 KM → clear "outside our delivery zone" message. None of these reveal the shop's location.
- **Cost control**: `delivery_quotes` cache (24 h TTL) keyed by normalized address hash (or ~11 m pin grid), quote endpoint rate-limited, and the quote UI only triggers after the customer enters a complete address — so an out-of-radius address never reaches Razorpay order creation.
- **Map-pin picker rules**: the checkout map uses **Leaflet + OpenStreetMap tiles** — open-source, free, and requiring **no API key and no Google SDK in the frontend**, so the “no Google key in frontend code” rule is preserved. The map centers on the customer’s own geocoded address (returned as `map_center` by `quote-delivery`); the shop is never plotted or hinted at. Pin coordinates are treated like any other client input: validated server-side, never trusted for fees, and re-routed authoritatively by `create-order`.

### 4.4 Secrets management
- Edge function secrets (never in frontend, never in git): `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `GOOGLE_MAPS_API_KEY`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `OWNER_WHATSAPP_NUMBER`.
- Frontend `.env` only: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_RAZORPAY_KEY_ID` (all safe-public — no Google key here).

### 4.5 Other hardening
- Input validation on every edge function (phone regex `^[6-9]\d{9}$`, address length caps, weight steps snapped to `step_g`, date/slot whitelist from DB).
- Rate limiting on `create-order` **and `quote-delivery`** per IP/phone (the latter protects Google API spend).
- CORS restricted to the site's own domain; no wildcard.
- Shop address ("Global Complex, Bhiwandi"), GPS coordinates and Google keys are excluded from every public query and edge-function response; `store_settings` and `delivery_quotes` have zero anon policies, so even direct API calls against them return nothing. Customers see only the fee for **their own** address — never the shop's location, and no map/route drawing that would reveal it.
- Radius integrity: even if a tampered request fabricates a distance or fee, `create-order` re-runs geocode + route server-side and rejects anything over 30 KM driving distance.
- Admin routes guarded in UI + backed by RLS (UI guard is convenience; the DB is the real gate).
- Razorpay/WhatsApp/Google/Supabase keys are ROTATED if ever exposed; placeholders make it impossible to accidentally ship a real key.

---

## 5. Order & Payment Flow (sequence)

```
Customer                Edge Functions                 Google Maps           Razorpay / WhatsApp
   │  cart + full address     │                            │                     │
   ├─ POST quote-delivery ───►│ geocode + route (or cache)─┤                     │
   │◄─ fee + servable +       │                            │                     │
   │   map_center ────────────┤                            │                     │
   ├─ (optional) drop exact   │                            │                     │
   │  pin on Leaflet/OSM map, │                            │                     │
   │  re-quote with pin ─────►│ route from pin (or cache) ─┤                     │
   ├─ select date/slot        │                            │                     │
   ├─ POST create-order ─────►│ validate + re-price        │                     │
   │  (+ pin if set)          ├─ re-run geocode + route ──►│                     │
   │                          ├─ reject if > 30 KM          │                     │
   │                          ├─ save point + distance + fee│                     │
   │                          ├─ POST /orders ─────────────┼────────────────────►│ Razorpay
   │◄─ razorpay_order_id ─────┤◄─ order id ─────────────────┘                     │
   ├─ open Razorpay Checkout (pay)                                               │
   ├─ POST verify-payment ───►│ HMAC verify                                       │
   │                          ├─ order → PAID/CONFIRMED                           │
   │                          ├─ insert payments log                              │
   │                          ├─ send template msg ──────────────────────────────►│ → owner phone
   │◄─ order success page ────┤                                                   │
   └─ (webhook backup: razorpay-webhook → same verification path)
```

Order is visible to the admin dashboard as `paid/confirmed` **only after** step "HMAC verify" succeeds.

---

## 6. WhatsApp Business Cloud API Integration

- Mode: **business-initiated template message** (required, since the owner has no prior conversation with the number). Template `<ORDER_NOTIFICATION_TEMPLATE>` must be submitted in Meta Business Manager and approved — placeholders: `{{1}} order number, {{2}} customer name, {{3}} items+weights, {{4}} total, {{5}} delivery date & slot, {{6}} address`.
- Sent by `verify-payment` (fire-and-forget with retry) to `store_settings.owner_whatsapp_number`.
- Every attempt logged in `notification_logs` with Meta's message id or error, so failures are visible in admin and re-sendable with one click.
- Language: template locale `<en>` (per §12 defaults; hi/mr possible later).

---

## 7. Delivery Logic (v3: live Google routing, 30 KM driving cap, ₹8/KM fee, 1 KG cart minimum)

- **Distance pipeline (all server-side, Google Maps Platform)**:
  1. Customer enters full delivery address (+ pincode) at checkout and may **optionally drop an exact pin on the map** (Leaflet + OpenStreetMap, no key) — recommended for accuracy; the pin is always optional so the flow works for customers who skip it.
  2. Edge function `quote-delivery`: **pin provided** → validates the coordinates and uses them directly as the route destination; **no pin** → normalizes + hashes the address → checks the `delivery_quotes` cache → on a miss calls **Geocoding API** to resolve the address to coordinates. Either way it returns the customer-facing `map_center` (their own geocoded point) so the map opens in the right neighbourhood.
  3. Calls **Routes API `computeRoutes`** (travel mode `DRIVE`) with origin = the **private** Global Complex coordinates from `store_settings` and destination = the pin (or geocoded) customer coordinates → returns the **actual driving distance in KM**.
  4. Fee = `round(distance_km × store_settings.delivery_fee_rate_per_km)` (rate = ₹8.00). Example: 6.5 KM → **₹52**. Result cached in `delivery_quotes` (24 h TTL) and returned to the UI for display only.
- **Eligibility**: driving distance ≤ `max_delivery_radius_km` (**30.0**) → servable; > 30 KM → order rejected with a clear "outside our delivery zone" message. **No Haversine/straight-line calculation is used anywhere** for eligibility or fees.
- **Authoritative re-check**: `create-order` re-runs the geocode + route itself (using the dropped pin when provided) and ignores any client-sent distance/fee; the persisted `customer_lat/lng`, `location_source`, `delivery_distance_km` and `delivery_fee` on the order always come from the backend computation.
- **Failure handling (never approximates)**: invalid address (Geocoding `ZERO_RESULTS`) → prompt for landmark/pincode; no driving route (`NOT_FOUND`) → "no route found" message; Google outage/timeout → one retry, then "temporarily unavailable — please try again". In every failure case the order is simply not created; nothing is exposed about the shop.
- **1 KG cart minimum**: the cart bar shows total weight and nudges to 1 KG ("Add 500 g more to reach 1 kg"); checkout is blocked below 1000 g in the UI **and** re-checked server-side. Both products may be combined (e.g. 500 g Leg + 500 g Breast).
- **Example areas, NOT a whitelist (v3.2)**: `delivery_areas` rows (seeded examples: Kalyan, Thane, Ghansoli) are displayed only as illustrations — e.g. "We deliver within 30 KM by road · for example Kalyan, Thane, Ghansoli…". **Any** locality whose computed driving distance is ≤ 30 KM is servable, whether listed or not; any address over 30 KM is rejected. Eligibility never reads this table.
- **Dates**: allowed window = today+n … today+m (defaults: next-day start, 3 days ahead), skipping closed days.
- **Slots**: active slots shown for the chosen date; per-slot `max_orders` capacity enforced server-side at create-order time.
- **Open/closed**: if `store_settings.is_open = false`, ordering UI shows a banner and `create-order` rejects.
- All money (subtotal, delivery fee, total) is computed server-side; the client only displays.

---

## 8. Admin Dashboard (private, role-gated)

| Screen | Capabilities |
|---|---|
| Login | Supabase Auth email+password; only `profiles.role='admin'` gets in |
| Dashboard | Today's orders, revenue, pending payments, WhatsApp failures |
| Orders | List/filter by status & date; view items; **see saved `delivery_distance_km` and delivery fee**; update status (preparing → out for delivery → delivered); mark payment refunded/cancelled; re-send WhatsApp notification |
| Products | Edit name, description, **price per kg**, stock status, image, active toggle (weight rules locked to ≥500 g per item) |
| Delivery | CRUD the optional "example areas" display list (name, pincode, note) — illustrations only, never eligibility; CRUD slots + capacity; cutoff time. Note: eligibility and fees come from live Google routing over the full 30 KM radius — no manual distances to maintain |
| Settings | Store open/closed toggle; **private shop location: "Global Complex, Bhiwandi" + GPS coordinates** (only screen where it appears); **delivery fee rate ₹8/KM**; **max driving radius 30 KM**; **min cart weight 1 KG**; Google API usage/quota health indicator; owner WhatsApp number; order prefix |

---

## 9. Project Folder Structure

```
kk-chicken/
├── index.html
├── package.json                 # react, react-router, @supabase/supabase-js, razorpay checkout, tailwind
├── vite.config.ts
├── tailwind.config.js           # premium theme: warm reds/charcoal, mobile-first
├── .env.example                 # VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY / VITE_RAZORPAY_KEY_ID  (placeholders)
├── src/
│   ├── main.tsx / App.tsx / routes.tsx
│   ├── lib/                     # supabaseClient.ts, money.ts (₹, kg formatting), validation.ts
│   ├── types/                   # Database.ts (generated), domain.ts
│   ├── context/CartContext.tsx  # cart with per-item weight
│   ├── hooks/                   # useProducts, useAreas, useSlots, useStoreStatus, useAdmin
│   ├── components/
│   │   ├── ui/                  # Button, Input, Sheet, Stepper, Toast…
│   │   ├── layout/              # Header, MobileNav, Footer (NO address anywhere)
│   │   ├── shop/                # ProductCard, WeightSelector, CartBar, CartDrawer
│   │   └── checkout/            # AddressForm, MapPinPicker (Leaflet + OSM, no key), DeliveryQuoteCard (calls quote-delivery fn), SlotPicker, PayButton
│   └── pages/
│       ├── Home.tsx             # hero + open/closed banner + both products
│       ├── Checkout.tsx
│       ├── OrderSuccess.tsx     # shows order number + summary after verification
│       ├── TrackOrder.tsx       # lookup by phone + order number (via edge fn)
│       └── admin/
│           ├── Login.tsx  Dashboard.tsx  Orders.tsx
│           ├── Products.tsx  Delivery.tsx  Settings.tsx
└── supabase/
    ├── migrations/
    │   ├── 0001_schema.sql      # all tables from §3 (incl. delivery_quotes cache)
    │   ├── 0002_rls.sql         # policies + is_admin()
    │   └── 0003_seed.sql        # the 2 products (placeholder prices), default slots, EXAMPLE areas only (Kalyan/Thane/Ghansoli — not a whitelist)
    └── functions/
        ├── quote-delivery/index.ts       # geocode + route + cache + rate-limit (Google, backend-only)
        ├── create-order/index.ts         # authoritative re-validation incl. fresh distance + fee
        ├── verify-payment/index.ts
        ├── razorpay-webhook/index.ts
        └── order-lookup/index.ts         # rate-limited phone+order-number lookup
```

**Shared edge-function module**: `functions/_lib/google.ts` — one typed client for Geocoding + Routes (`computeRoutes`, travel mode `DRIVE`, distance in KM), address normalization + hashing for the cache, and the safe-error mapping from §4.3. All Google calls go through it so key handling and failure semantics stay identical everywhere.

---

## 10. Placeholders Register (nothing invented — all to be filled by owner)

| Placeholder | Where used |
|---|---|
| `<SUPABASE_URL>`, `<SUPABASE_ANON_KEY>` | frontend env |
| `<SUPABASE_SERVICE_ROLE_KEY>` | edge function secret |
| `<RAZORPAY_KEY_ID>`, `<RAZORPAY_KEY_SECRET>`, `<RAZORPAY_WEBHOOK_SECRET>` | payments |
| `<OWNER_WHATSAPP_NUMBER>`, `<WHATSAPP_ACCESS_TOKEN>`, `<WHATSAPP_PHONE_NUMBER_ID>`, `<ORDER_NOTIFICATION_TEMPLATE>` | WhatsApp Cloud API |
| `<PRODUCT_PRICE_LEG>`, `<PRODUCT_PRICE_BREAST>` (₹/kg) | seed data |
| `<GOOGLE_MAPS_API_KEY>` — Google Cloud key restricted to **Geocoding API + Routes API**, billing enabled | edge function secret only |
| `<PINCODE>` (optional hints) for example areas (**Kalyan**, **Thane**, **Ghansoli** are examples only — not a whitelist) | delivery_areas display list |
| `<SLOT TIMES>`, `<ORDER CUTOFF>`, `<DELIVERY DATE WINDOW>` | slots & availability |
| `<ADMIN EMAIL + PASSWORD>` | admin account (owner creates in Supabase Auth) |
| `<SHOP_LAT>`, `<SHOP_LNG>` | store_settings — private only; the exact pin-drop of Global Complex, Bhiwandi, used as the routing origin (address itself is already known: "Global Complex, Bhiwandi") |
| `<DISPLAY PHONE>` (optional public contact) | footer |

---

## 11. Development Milestones (each ends with a reviewable, testable increment)

| # | Milestone | Deliverables | Acceptance criteria |
|---|---|---|---|
| M1 | Foundation | Repo scaffold, Tailwind theme, Supabase migrations (schema + RLS + seed), `.env.example` | **Requires owner’s Supabase project credentials BEFORE M1 starts (see §12).** Migrations applied to the real project via `supabase db push`; RLS verified with live SQL tests as anon: only the 2 active products, slots and locality list are readable; `store_settings` / orders / payments / quotes reject anon |
| M2 | Storefront | Home page, product cards, weight selector (500 g per-item floor), cart drawer with **1 KG total-weight meter** | Mobile-perfect; price math exact; checkout blocked below 1 KG total with clear nudge; cart persists across refresh |
| M3 | Checkout | Address form + **optional exact map pin (Leaflet/OpenStreetMap)** with live delivery quote (geocode-or-pin + Google driving distance + ₹8/KM fee shown to customer), optional example-areas illustration (never a whitelist), date + slot picker, instructions; `quote-delivery` + `create-order` edge fns with authoritative server-side distance/fee | Quote returns correct fee for the entered address or pin (e.g. 6.5 KM → ₹52); address/pin beyond 30 KM driving distance rejected; invalid/unroutable address handled with safe messages; order row stores `location_source`, `delivery_distance_km` + `delivery_fee` |
| M4 | Payments | Razorpay Checkout integration, `verify-payment`, `razorpay-webhook`, payments log, OrderSuccess page | With Razorpay **test keys**: successful payment → order `paid/confirmed` only after HMAC check; tampered signature rejected; webhook path works |
| M5 | WhatsApp | Template doc for Meta approval, send + log + retry, admin re-send button | Owner receives full order details; failure logged and re-sendable |
| M6 | Admin dashboard | Auth gate, dashboard, orders (with distance + fee audit), products/prices/stock, locality list, slots, store open/closed, private settings (shop origin, fee rate, radius, min weight, Google API health) | Non-admin blocked at DB level; every §8 capability works |
| M7 | Hardening & launch | Rate limits, error/empty states, Google API quota/billing alerts, Lighthouse mobile pass, E2E flow test, deployment guide | Full golden path on an Android phone: browse → cart (≥1 KG) → address quote → checkout → pay → owner WhatsApp received |

---

## 12. Environment note, dependencies & decisions

**Sandbox note:** this workspace's auto-preview is tuned for its default Next.js template; your pinned stack is React + Vite. I will scaffold the Vite project and run its dev server on the exposed preview port so you can review it here.

**Dependency 1 — Supabase (CLARIFIED, unambiguous):** a **real Supabase project is required BEFORE M1 starts** — the M1 acceptance criteria (migrations applied + RLS enforced) can only be proven against the real database, and a mock database would make the security tests meaningless. What I need from you at approval time: **Project URL, anon key, service-role key** (plus you create the first admin user in Supabase Auth → I promote it via the `profiles` table). **Fallback if you need time to create the project:** M1 splits into **M1a** (Vite scaffold, Tailwind theme, migration SQL files written and syntax-validated, `.env.example`) and **M1b** (apply migrations to your real project + live RLS tests). M2 never starts until M1b passes. There is no third, mock-based path.

**Dependency 2 — Google Maps (before M3):** Google Cloud project with **Geocoding API + Routes API enabled, billing enabled**, the API key (stored only in Supabase edge secrets), and the exact `<SHOP_LAT>/<SHOP_LNG>` pin-drop of Global Complex for the private routing origin. The checkout map itself needs **no Google key** (Leaflet + OpenStreetMap). M3 is implemented and the UI is fully fillable without these credentials; until they exist the checkout shows clearly-flagged preview-mode notices and **never fabricates a quote or an order** — live delivery verification and order placement activate only against the real configured backend (owner hard rule: no fake quotes).

**Dependencies 3–5:** Razorpay test keys **before M4**; Meta WhatsApp app values **before M5**; admin account creation happens inside the M1 Supabase project (no separate dependency for M6).

**Decisions (v3.1):** your requirements are locked in — live Google routing (Geocoding API + Routes API, backend-only, ₹8/KM, 30 KM driving cap, no Haversine, distance + fee persisted on orders), optional exact map pin at checkout, and Supabase-first M1. Remaining defaults unless you object: **250 g** weight steps · **next-day start, 3 days ahead** delivery window · per-slot capacity **enforced** · **online payment only** · **guest checkout** · **English** site + WhatsApp · fee rounding **round() to nearest rupee** (7.3 KM → ₹58).
