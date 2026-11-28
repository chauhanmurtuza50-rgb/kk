import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useCart } from '@/context/CartContext'
import { useSlots } from '@/hooks/useSlots'
import { formatMoney, formatMoneyCompact, formatWeight } from '@/lib/money'
import { isSupabaseConfigured } from '@/lib/supabaseClient'
import { createOrder, quoteDelivery } from '@/lib/edgeFunctions'
import {
  trimAddress,
  validateHouse,
  validateLandmark,
  validateName,
  validatePhone,
  validatePin,
  validatePincode,
  validateSlotId,
  validateStreet,
  type FieldErrors,
} from '@/lib/checkoutValidation'
import type {
  CheckoutAddress,
  CreateOrderRequest,
  OrderReceipt,
  QuoteDeliveryResponse,
} from '@/types/domain'
import Field from '@/components/checkout/Field'
import LocationPicker from '@/components/checkout/LocationPicker'

/**
 * M3 + Business workflow v4 — guest checkout, manual PhonePe QR payment.
 * NO signup / login / customer account / password is ever created (owner rule
 * §1): customer details are stored WITH the order (orders table), never as a
 * reusable profile.
 *
 * Restyled to the APPROVED mockup design (04-checkout.html): app bar with
 * step indicator + progress bar, soft cards, red-accent labels, map card.
 *
 * Security model (§7) — UNCHANGED:
 *  - the browser sends ONLY product ids + weights + contact/address fields;
 *  - delivery fee & distance come from the `quote-delivery` edge function
 *    for DISPLAY only — `create-order` re-geocodes/re-routes and re-prices
 *    everything authoritatively;
 *  - nothing here trusts client math for money.
 *
 * Manual payment workflow (NO online checkout on this page):
 *  1. Place Order → `create-order` (M3 rules unchanged) → order saved as
 *     pending_payment / unpaid;
 *  2. `create-order` itself notifies the owner's Telegram bot
 *     (@KKChickenOrdersBot) with the complete order details — contact,
 *     address + landmark, items, exact total, payment PENDING, lat/lng and
 *     a clickable Google Maps link (plus the location pin via sendLocation);
 *  3. the customer is taken to the PhonePe QR payment page to pay manually;
 *  4. the owner verifies the ACTUAL credited payment in PhonePe and approves
 *     it in the admin panel — NOTHING on this page can ever mark an order
 *     paid, and the Order ID stays hidden until that approval.
 */

type PayFlowState = 'idle' | 'creating_order'

export default function Checkout() {
  const navigate = useNavigate()
  const { items, totalWeightG, subtotal, canCheckout, clear } = useCart()
  const { slots, loading: slotsLoading, error: slotsError, isDemo: slotsDemo } = useSlots()

  // ---- form state ----------------------------------------------------
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState<CheckoutAddress>({
    house: '',
    street: '',
    landmark: '',
    pincode: '',
  })
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null)
  const [slotId, setSlotId] = useState('')
  const [errors, setErrors] = useState<FieldErrors>({})

  // ---- delivery verification state ------------------------------------
  const [quote, setQuote] = useState<QuoteDeliveryResponse | null>(null)
  const [quoteLoading, setQuoteLoading] = useState(false)
  const [quoteError, setQuoteError] = useState<string | null>(null)

  // ---- order placement state ------------------------------------------
  const [flowState, setFlowState] = useState<PayFlowState>('idle')
  const [orderError, setOrderError] = useState<string | null>(null)

  const backendReady = isSupabaseConfigured
  const quoteServable = quote?.servable === true
  /** display-only fee from the verified quote (server recomputes at order time) */
  const displayFee = quoteServable && quote?.delivery_fee != null ? quote.delivery_fee : null
  const displayDistance =
    quoteServable && quote?.distance_km != null ? quote.distance_km : null
  const displayTotal = subtotal + (displayFee ?? 0)

  if (!canCheckout) {
    // defensive: the cart drawer already gates this; direct URL gets the block screen
    return (
      <main className="min-h-screen flex items-center justify-center px-6">
        <div className="max-w-md text-center">
          <h1 className="font-display text-2xl font-bold text-kk-ink">
            Your cart is not ready for checkout.
          </h1>
          <p className="mt-3 text-kk-ink-2">
            Each selected product must be at least 1 KG, and the combined cart
            can weigh at most 30 KG.
          </p>
          <Link to="/" className="btn-primary mt-6">
            Back to shop
          </Link>
        </div>
      </main>
    )
  }

  const setField = <K extends keyof FieldErrors>(key: K, value: string) => {
    if (key === 'pin' || key === 'slot') return
    setErrors((e) => ({ ...e, [key]: undefined }))
    if (key === 'name') setName(value)
    if (key === 'phone') setPhone(value)
    if (key === 'house') setAddress((a) => ({ ...a, house: value }))
    if (key === 'street') setAddress((a) => ({ ...a, street: value }))
    if (key === 'landmark') setAddress((a) => ({ ...a, landmark: value }))
    if (key === 'pincode') setAddress((a) => ({ ...a, pincode: value }))
  }

  const validateAll = (): FieldErrors => {
    const next: FieldErrors = {
      name: validateName(name),
      phone: validatePhone(phone),
      house: validateHouse(address.house),
      street: validateStreet(address.street),
      landmark: validateLandmark(address.landmark),
      pincode: validatePincode(address.pincode),
      pin: validatePin(pin),
      slot: validateSlotId(slotId),
    }
    setErrors(next)
    return next
  }

  // ---- delivery verification -------------------------------------------
  const runQuote = async () => {
    setQuote(null)
    setQuoteError(null)
    const fieldErrors: FieldErrors = {
      house: validateHouse(address.house),
      street: validateStreet(address.street),
      landmark: validateLandmark(address.landmark),
      pincode: validatePincode(address.pincode),
      pin: validatePin(pin),
    }
    setErrors((e) => ({ ...e, ...fieldErrors }))
    if (Object.values(fieldErrors).some(Boolean)) return

    setQuoteLoading(true)
    try {
      const result = await quoteDelivery({
        pin: pin ?? undefined,
        address: pin ? undefined : trimAddress(address),
      })
      if (!backendReady) {
        setQuoteError(
          'Live delivery verification needs the connected backend (Supabase credentials + deployed edge functions). The rest of the checkout UI is fully functional in preview mode.',
        )
        return
      }
      if (result.errorMessage) {
        setQuoteError(result.errorMessage)
        return
      }
      if (result.quote) {
        setQuote(result.quote)
        if (result.quote.servable && result.quote.location) {
          // snap the map pin to the server-geocoded point
          setPin(result.quote.location)
        }
      }
    } finally {
      setQuoteLoading(false)
    }
  }

  // re-verify when the pin moves after a successful quote (distance changed)
  const onPinChange = (next: { lat: number; lng: number }) => {
    setPin(next)
    setErrors((e) => ({ ...e, pin: undefined }))
    if (quote) {
      setQuote(null) // stale — customer must re-verify
    }
  }

  // ---- order placement — the server creates the order, notifies the owner's
  // Telegram bot, and the customer is handed to the PhonePe QR payment page.
  // The exact phone is carried in navigation state for payment-status polling
  // (it is already the customer's own number).
  const placeOrder = async () => {
    if (flowState !== 'idle') return // duplicate-submission guard
    setOrderError(null)

    const fieldErrors = validateAll()
    if (Object.values(fieldErrors).some(Boolean)) return

    if (!backendReady) {
      setOrderError(
        'Preview mode: order placement requires the connected backend (Supabase credentials, deployed edge functions, shop origin configured).',
      )
      return
    }
    if (!quoteServable) {
      setOrderError('Please verify delivery availability first (step 4).')
      return
    }
    setFlowState('creating_order')
    const req: CreateOrderRequest = {
      customer_name: name.trim(),
      customer_phone: phone.replace(/\s|-/g, ''),
      address: trimAddress(address),
      pin: pin!,
      delivery_slot_id: slotId,
      items: items.map((i) => ({ product_id: i.product.id, weight_g: i.weightG })),
    }
    const { receipt, errorMessage } = await createOrder(req)
    if (errorMessage || !receipt) {
      setOrderError(errorMessage ?? 'Could not place the order — please try again.')
      setFlowState('idle')
      return
    }
    clear()
    navigate('/payment', {
      state: {
        receipt: receipt satisfies OrderReceipt,
        customerPhone: req.customer_phone,
        customerName: req.customer_name,
        addressText: [
          address.house,
          address.street,
          address.landmark,
          address.pincode,
        ]
          .filter(Boolean)
          .join(', '),
      },
    })
  }

  return (
    <main className="mx-auto max-w-[480px] px-[18px] py-5 flex flex-col gap-4">
      {/* page app bar + progress (approved mockup: step 2 of 3) */}
      <header className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h1 className="font-display text-[16.5px] font-bold text-kk-ink">Delivery Details</h1>
          <span className="font-display font-bold text-[12px] text-kk-red-deep tabular-nums">
            {formatMoney(displayTotal)}
          </span>
        </div>
        <p className="text-[10.5px] font-semibold text-kk-muted -mt-2">
          Step 2 of 3 · Cart → Details → Payment
        </p>
        <div className="h-[5px] rounded-full bg-kk-pink overflow-hidden flex" aria-hidden="true">
          <div className="flex-1 bg-kk-grad" />
          <div className="flex-1 bg-kk-grad opacity-85" />
          <div className="flex-1" />
        </div>
      </header>

      {/* demo-mode notice (sandbox only) */}
      {!backendReady && (
        <div className="bg-[#FFF4E2] border-[1.5px] border-[#F5D9A8] text-[#9A6203] rounded-kk-md p-3 text-xs font-semibold">
          Preview mode: the storefront is not connected to the Supabase backend yet.
          You can fill and review the entire checkout; live delivery verification
          and order placement activate once credentials are configured.
        </div>
      )}

      {/* ---------- 1. contact ---------- */}
      <section className="bg-white border-[1.5px] border-kk-line rounded-kk-lg shadow-kk-sm p-4 flex flex-col gap-4">
        <h2 className="font-display font-bold text-[14.5px] text-kk-ink flex items-center gap-2">
          <span className="h-6 w-6 rounded-full bg-kk-pink-soft border-[1.5px] border-kk-pink text-kk-red-deep text-[11px] font-extrabold inline-flex items-center justify-center font-display">
            1
          </span>
          Your <span className="text-kk-red">Details</span>
        </h2>
        <Field
          label="Full name"
          value={name}
          onChange={(e) => setField('name', e.target.value)}
          error={errors.name}
          placeholder="e.g. Arif Shaikh"
          autoComplete="name"
          maxLength={60}
          inputMode="text"
        />
        <Field
          label="Mobile number"
          value={phone}
          onChange={(e) => setField('phone', e.target.value)}
          error={errors.phone}
          placeholder="10-digit mobile number"
          autoComplete="tel"
          inputMode="numeric"
          maxLength={12}
        />
      </section>

      {/* ---------- 2. delivery address ---------- */}
      <section className="bg-white border-[1.5px] border-kk-line rounded-kk-lg shadow-kk-sm p-4 flex flex-col gap-4">
        <h2 className="font-display font-bold text-[14.5px] text-kk-ink flex items-center gap-2">
          <span className="h-6 w-6 rounded-full bg-kk-pink-soft border-[1.5px] border-kk-pink text-kk-red-deep text-[11px] font-extrabold inline-flex items-center justify-center font-display">
            2
          </span>
          Delivery <span className="text-kk-red">Address</span>
        </h2>
        <Field
          label="House / building / flat"
          value={address.house}
          onChange={(e) => setField('house', e.target.value)}
          error={errors.house}
          placeholder="Flat / bungalow / shop number and building name"
          autoComplete="address-line1"
          maxLength={120}
        />
        <Field
          label="Street / area / locality"
          value={address.street}
          onChange={(e) => setField('street', e.target.value)}
          error={errors.street}
          placeholder="Street, area, locality"
          autoComplete="address-line2"
          maxLength={160}
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field
            label="Pincode"
            value={address.pincode}
            onChange={(e) => setField('pincode', e.target.value)}
            error={errors.pincode}
            placeholder="6-digit pincode"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={6}
          />
          <Field
            label="Area &amp; landmark"
            optional
            value={address.landmark}
            onChange={(e) => setField('landmark', e.target.value)}
            error={errors.landmark}
            placeholder="Near a well-known place"
            maxLength={100}
          />
        </div>
      </section>

      {/* ---------- 3. delivery location (map pin) ---------- */}
      <section className="bg-white border-[1.5px] border-kk-line rounded-kk-lg shadow-kk-sm p-4 flex flex-col gap-3">
        <h2 className="font-display font-bold text-[14.5px] text-kk-ink flex items-center gap-2">
          <span className="h-6 w-6 rounded-full bg-kk-pink-soft border-[1.5px] border-kk-pink text-kk-red-deep text-[11px] font-extrabold inline-flex items-center justify-center font-display">
            3
          </span>
          Pin Your <span className="text-kk-red">Exact Location</span>
          <span className="text-kk-red text-sm" aria-hidden="true">
            *
          </span>
        </h2>
        <LocationPicker value={pin} onChange={onPinChange} />
        {errors.pin && (
          <p className="text-xs font-semibold text-kk-red" role="alert">
            {errors.pin}
          </p>
        )}
      </section>

      {/* ---------- 4. delivery slot ---------- */}
      <section className="bg-white border-[1.5px] border-kk-line rounded-kk-lg shadow-kk-sm p-4 flex flex-col gap-3">
        <h2 className="font-display font-bold text-[14.5px] text-kk-ink flex items-center gap-2">
          <span className="h-6 w-6 rounded-full bg-kk-pink-soft border-[1.5px] border-kk-pink text-kk-red-deep text-[11px] font-extrabold inline-flex items-center justify-center font-display">
            4
          </span>
          Delivery <span className="text-kk-red">Slot</span>
          <span className="text-[10.5px] font-semibold text-kk-muted">same-day</span>
        </h2>
        {slotsLoading && (
          <div className="flex flex-col gap-2" aria-busy="true">
            <div className="h-12 rounded-[14px] bg-kk-pink-soft animate-pulse" />
            <div className="h-12 rounded-[14px] bg-kk-pink-soft animate-pulse" />
          </div>
        )}
        {!slotsLoading && slotsError && (
          <p className="text-sm text-kk-red font-semibold">Could not load delivery slots: {slotsError}</p>
        )}
        {!slotsLoading && !slotsError && slots.length === 0 && (
          <p className="text-sm text-kk-ink-2">
            No delivery slots are available right now — please check back soon.
          </p>
        )}
        {!slotsLoading && slots.length > 0 && (
          <div className="flex flex-col gap-2" role="radiogroup" aria-label="Delivery slot">
            {slots.map((s) => (
              <label
                key={s.id}
                className={`flex items-center justify-between gap-3 rounded-[13px] border-[1.5px] px-4 py-3 cursor-pointer transition-colors ${
                  slotId === s.id
                    ? 'border-kk-red bg-kk-pink-soft'
                    : 'border-kk-line bg-white hover:border-kk-red/40'
                }`}
              >
                <span className="flex items-center gap-3">
                  <input
                    type="radio"
                    name="slot"
                    value={s.id}
                    checked={slotId === s.id}
                    onChange={() => {
                      setSlotId(s.id)
                      setErrors((e) => ({ ...e, slot: undefined }))
                    }}
                    className="h-4 w-4 accent-[#C21E3C]"
                  />
                  <span className="text-[13px] font-semibold text-kk-ink">{s.label}</span>
                </span>
                <span className="text-[11px] text-kk-ink-2 tabular-nums">
                  {s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)}
                </span>
              </label>
            ))}
          </div>
        )}
        {slotsDemo && !slotsLoading && slots.length > 0 && (
          <p className="text-xs text-kk-muted">Demo slots — real slots load from your database once connected.</p>
        )}
        {errors.slot && (
          <p className="text-xs font-semibold text-kk-red" role="alert">
            {errors.slot}
          </p>
        )}

        <div className="border-t border-kk-line pt-3">
          <button
            type="button"
            onClick={runQuote}
            disabled={quoteLoading}
            className="btn-secondary w-full"
          >
            {quoteLoading ? 'Checking delivery…' : 'Check delivery availability'}
          </button>
          {quoteLoading && (
            <p className="mt-2 text-xs text-kk-muted text-center" aria-live="polite">
              Measuring actual driving distance from our shop…
            </p>
          )}
          {quoteError && (
            <p className="mt-2 text-sm text-kk-red font-semibold" role="alert">
              {quoteError}
            </p>
          )}
          {quote && !quoteError && quoteServable && (
            <div className="mt-3 rounded-kk-md bg-[#F0FAF3] border-[1.5px] border-[#CDEBD8] p-3" role="status">
              <p className="text-sm font-bold text-kk-green-deep">
                We deliver to you — {quote.distance_km} km, {formatMoney(quote.delivery_fee ?? 0)} delivery
              </p>
              {quote.formatted_address && (
                <p className="mt-1 text-xs text-kk-green-deep/80">{quote.formatted_address}</p>
              )}
            </div>
          )}
          {quote && !quoteError && !quoteServable && (
            <div className="mt-3 rounded-kk-md bg-kk-pink-soft border-[1.5px] border-kk-pink p-3" role="alert">
              <p className="text-sm font-bold text-kk-red-deep">
                {quote.reason === 'out_of_radius'
                  ? 'Sorry — this location is beyond our 30 km delivery range.'
                  : quote.reason === 'geocode_failed'
                    ? 'Sorry — we could not verify that location. Please pick the pin on the map.'
                    : 'Sorry — no delivery route was found to that location.'}
              </p>
            </div>
          )}
        </div>
      </section>

      {/* ---------- 5. order summary ---------- */}
      <section className="bg-white border-[1.5px] border-kk-line rounded-kk-lg shadow-kk-sm p-4 flex flex-col gap-3">
        <h2 className="font-display font-bold text-[14.5px] text-kk-ink flex items-center gap-2">
          <span className="h-6 w-6 rounded-full bg-kk-pink-soft border-[1.5px] border-kk-pink text-kk-red-deep text-[11px] font-extrabold inline-flex items-center justify-center font-display">
            5
          </span>
          Order <span className="text-kk-red">Summary</span>
        </h2>
        <div className="flex flex-col divide-y divide-kk-line">
          {items.map(({ product, weightG }) => (
            <div key={product.id} className="py-3 flex items-start justify-between gap-3">
              <div>
                <p className="font-display font-semibold text-kk-ink text-sm">{product.name}</p>
                <p className="text-xs text-kk-muted">
                  {formatWeight(weightG)} × {formatMoney(product.price_per_kg)}/kg
                </p>
              </div>
              <span className="font-display font-bold text-kk-ink text-sm tabular-nums">
                {formatMoney((product.price_per_kg * weightG) / 1000)}
              </span>
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-1.5 border-t border-kk-line pt-3 text-sm">
          <div className="flex justify-between text-kk-ink-2 font-medium">
            <span>Subtotal ({formatWeight(totalWeightG)})</span>
            <span className="tabular-nums">{formatMoneyCompact(subtotal)}</span>
          </div>
          <div className="flex justify-between text-kk-ink-2 font-medium">
            <span>
              Delivery {displayDistance != null ? `(${displayDistance} km)` : ''}
            </span>
            <span className="tabular-nums">
              {displayFee != null ? formatMoney(displayFee) : '— verify address above'}
            </span>
          </div>
          <div className="flex justify-between font-display font-bold text-kk-ink text-base pt-1">
            <span>Total payable</span>
            <span className="tabular-nums text-kk-red-deep">{formatMoney(displayTotal)}</span>
          </div>
        </div>
        <p className="text-xs text-kk-muted">
          The delivery fee is confirmed server-side from actual driving distance
          (₹8/km) when you place the order — this display is for your reference only.
        </p>
      </section>

      {orderError && (
        <div className="rounded-kk-md bg-kk-pink-soft border-[1.5px] border-kk-pink p-3" role="alert">
          <p className="text-sm text-kk-red-deep font-semibold">{orderError}</p>
        </div>
      )}

      <button
        type="button"
        onClick={placeOrder}
        disabled={flowState !== 'idle'}
        className="btn-primary w-full min-h-[52px] text-[14.5px]"
      >
        {flowState === 'creating_order' ? (
          'Placing your order…'
        ) : (
          <>
            Submit Order &amp; Continue to Payment
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="5" y1="12" x2="19" y2="12" />
              <polyline points="12 5 19 12 12 19" />
            </svg>
          </>
        )}
      </button>
      <p className="text-[10.5px] text-kk-muted text-center leading-[1.6] px-2">
        On submit, your order is <b className="text-kk-red-deep">saved instantly</b> and the
        complete details with your map location are sent to the store owner — no need to send
        anything again. After you place the order, you will go to the payment page to scan our
        PhonePe QR and pay the exact amount. Your order is confirmed only after
        we verify the payment — nothing is charged automatically.
      </p>
    </main>
  )
}
