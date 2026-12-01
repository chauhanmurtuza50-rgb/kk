# Supabase Edge Functions (M3+M4+M5)

Status after **Milestone 5 (WhatsApp Business Cloud API)** — M3/M4 functions
are implemented and ready to deploy; the M5 notification layer is implemented
(NOT deployed — implementation only in M5); `order-lookup` is still a
placeholder.

| Function | Milestone | Status | Purpose |
|---|---|---|---|
| `quote-delivery` | M3 | **Implemented** | Pin or typed address → Google Geocoding → Google Routes (DRIVE) actual driving distance → ₹8/KM fee (nearest rupee), ≤ 30 KM. Caches every result (successes and failures) in `delivery_quotes`; per-IP rate limit. Returns only distance/fee/servable/map point — never shop coordinates or the API key (§4.2, §4.3). |
| `create-order` | M3 | **Implemented** | Authoritative guest order creation: re-validates every field, re-validates weights per product (1–30 KG each, 250 g grid, combined ≤ 30 KG), re-prices from `products.price_per_kg`, re-runs the delivery resolution server-side, validates the delivery slot (active + today's IST capacity + post-insert concurrency recount), inserts order (`pending_payment` / `unpaid`) + `order_items` snapshots with the service role. Generates the internal Order ID (`KK-YYMMDD-XXXX`) with unique-collision retry. NO WhatsApp. |
| `create-razorpay-order` | M4 | **Implemented (not deployed)** | Official server-side Razorpay order creation. Input = ONLY the internal KK Chicken order number; the amount is read from the trusted `orders.total` and converted to paise server-side (`amountToPaise`) — never from the browser. IDEMPOTENT: re-uses the existing Razorpay order on retry; persists `orders.razorpay_order_id` behind a conditional `status='pending_payment'` gate; writes a `payments` audit row (`created`). Returns ONLY razorpay_order_id + amount_paise + currency. |
| `verify-payment` | M4 | **Implemented (not deployed)** | Official server-side payment verification: (1) HMAC-SHA256 signature check with constant-time compare FIRST — invalid signatures are logged (`signature_invalid`) and never touch order state; (2) best-effort Razorpay API cross-check (`captured`, exact paise amount, same razorpay order); (3) PURE transition machine (`decidePaymentTransition`) → atomic conditional UPDATE `WHERE status='pending_payment'` — exactly one caller wins; replays of the same payment are idempotent successes, a different payment on a paid order is logged `duplicate_payment` (refund/audit); (4) only after the flip: `payments` row `captured` + `orders.razorpay_payment_id` persisted. Failed/cancelled/incomplete payments never mark paid. |
| `razorpay-webhook` | M4 | **Implemented (not deployed)** | Independent `payment.captured` / `payment.failed` safety net (browser-closed scenario). HMAC over the RAW body with `RAZORPAY_WEBHOOK_SECRET` (constant-time). Same transition machine + atomic gate as `verify-payment` → no double-processing. `payment.failed` only writes an audit row (order stays `unpaid` so the customer can retry). Unknown orders are acknowledged without action. M5: sends the owner WhatsApp notification ONLY from the atomic-flip winner branch. |
| `whatsapp-retry` | M5 | **Implemented (not deployed)** | Admin-only manual retry for a failed owner notification: validates the caller's Supabase JWT and requires `profiles.role='admin'`; refuses unpaid/pending/failed/cancelled orders, skips when a `sent` log row exists, records `'sent'` only after Meta acceptance. Rate-limited (3/min/IP). |
| `order-lookup` | M4+ | Not built | Rate-limited phone + order-number lookup for the Track Order page. |
| `_lib/google.ts` | M3 | **REMOVED (pincode flow)** | Maps/geocoding/OSRM helpers deleted — delivery is now admin-configured per-pincode charges in `delivery_areas` (see `rules.ts` selectDeliveryArea). |
| `_lib/rules.ts` | M3 | **Implemented** | Pure business rules (weight validation v4, fee rounding, quote cache keys, customer input validation, Order ID, IST helpers). Tested by `scripts/test-checkout-logic.ts` (27 tests). |
| `_lib/razorpay.ts` | M4 | **Implemented** | Pure Razorpay logic: `amountToPaise` (trusted total → paise), identifier/signature format validation, HMAC-SHA256 + constant-time compare (Web Crypto — Deno & Node), official `/v1/orders` + `/v1/payments/:id` REST calls (Basic auth), `decidePaymentTransition` idempotency state machine, `paymentEntityMismatch` cross-check rules. Tested by `scripts/test-payment-logic.ts`. |
| `_lib/whatsapp.ts` | M5 | **Implemented** | Official WhatsApp Business Cloud API client (Graph API `POST /{version}/{phone_number_id}/messages`, Bearer token, approved template `owner_order_paid` with exactly 10 body params). Secrets via env only; errors/timeouts handled (never throws); deterministic Indian rupee formatting + message content builders. Tested by `scripts/test-notification-logic.ts`. |
| `_lib/notify.ts` | M5 | **Implemented** | Owner-notification orchestration: three DB-backed duplicate-protection layers — (1) callers invoke it ONLY from the M4 atomic-flip winner branch, (2) pure `decideOwnerNotification` verified-paid state gate, (3) `notification_logs` 'sent'-row guard. `'sent'` rows are written ONLY after Meta acceptance; failures are honest `'failed'` rows (retry queue). A WhatsApp failure never reverses a payment nor breaks verify/webhook responses. Tested by `scripts/test-notification-logic.ts`. |
| `_lib/http.ts` | M3 | **Implemented** | CORS, JSON responses, best-effort per-IP sliding-window rate limiter. |

Secrets are set with `supabase secrets set` and never appear in the frontend
or in git (§4.4):

```bash
supabase secrets set GOOGLE_MAPS_API_KEY=<key>          # M3 — required
supabase secrets set RAZORPAY_KEY_ID=<key id>           # M4 — required
supabase secrets set RAZORPAY_KEY_SECRET=<key secret>   # M4 — required
supabase secrets set RAZORPAY_WEBHOOK_SECRET=<secret>   # M4 — webhook only
supabase secrets set WHATSAPP_ACCESS_TOKEN=<token>      # M5
supabase secrets set WHATSAPP_PHONE_NUMBER_ID=<id>      # M5
supabase secrets set WHATSAPP_OWNER_PHONE=<91XXXXXXXXXX> # M5
supabase secrets set WHATSAPP_API_VERSION=<v21.0>       # M5 (optional override)
```

`whatsapp-retry` additionally requires a valid signed-in admin session; staff and anonymous callers receive 403/401.

M5 also requires a Meta-approved template named `owner_order_paid`
(language `en`) with exactly 10 ordered body parameters:

1. order number (KK-YYMMDD-XXXX)
2. customer name
3. customer phone
4. delivery address (house, street, landmark, PIN)
5. item lines (product — weight, one per line)
6. subtotal
7. delivery fee
8. total paid
9. delivery date · slot label
10. Razorpay payment id — VERIFIED / PAID

Placeholders (empty, safe to commit): `supabase/functions/.env.example`.
The frontend needs only the PUBLIC key id in `VITE_RAZORPAY_KEY_ID`
(placeholder already present in the project `.env`; the Key SECRET must
NEVER be placed there).

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically by
Supabase. Deploy:

```bash
supabase functions deploy quote-delivery
supabase functions deploy create-order
supabase functions deploy create-razorpay-order
supabase functions deploy verify-payment
supabase functions deploy razorpay-webhook   # set the webhook URL in the Razorpay dashboard
supabase functions deploy whatsapp-retry     # manual notification retry
```

Required store configuration (via SQL, admin UI arrives in M6):

```sql
-- Private origin (store_settings is fully RLS-private; anon cannot read it)
update store_settings set
  shop_address_private = '<shop address>',
  shop_lat = <SHOP_LAT>,
  shop_lng = <SHOP_LNG>
where id = 1;

-- At least one active delivery slot for checkout
-- (delivery_slots rows must exist with is_active = true)
```

Google API prerequisites: **Geocoding API** and **Routes API** enabled on the
key; the key is restricted server-side only (never shipped to the browser).
