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
 * Security model (§7):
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
 *
 * The Razorpay flow (M4) is RETAINED in the codebase but is not part of the
 * customer flow anymore: this page never calls it.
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
          <h1 className="font-display text-2xl font-bold text-charcoal-900">
            Your cart is not ready for checkout.
          </h1>
          <p className="mt-3 text-charcoal-600">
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
    <main className="mx-auto max-w-2xl px-4 py-8 sm:py-10 flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-charcoal-900">Checkout</h1>
        <p className="text-sm text-charcoal-600">
          No account needed — just your details and delivery location.
        </p>
      </header>

      {/* demo-mode notice (sandbox only) */}
      {!backendReady && (
        <div className="bg-amber-100 text-amber-900 rounded-xl p-3 text-xs">
          Preview mode: the storefront is not connected to the Supabase backend yet.
          You can fill and review the entire checkout; live delivery verification
          and order placement activate once credentials are configured.
        </div>
      )}

      {/* ---------- 1. contact ---------- */}
      <section className="bg-white rounded-2xl shadow-card p-4 sm:p-6 flex flex-col gap-4">
        <h2 className="font-display font-semibold text-charcoal-900 flex items-center gap-2">
          <span className="h-6 w-6 rounded-full bg-brand-500 text-white text-sm font-bold inline-flex items-center justify-center">1</span>
          Contact
        </h2>
        <Field
          label="Full name"
          value={name}
          onChange={(e) => setField('name', e.target.value)}
          error={errors.name}
          placeholder="e.g. Rahul Sharma"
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
      <section className="bg-white rounded-2xl shadow-card p-4 sm:p-6 flex flex-col gap-4">
        <h2 className="font-display font-semibold text-charcoal-900 flex items-center gap-2">
          <span className="h-6 w-6 rounded-full bg-brand-500 text-white text-sm font-bold inline-flex items-center justify-center">2</span>
          Delivery address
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
            label="Landmark"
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
      <section className="bg-white rounded-2xl shadow-card p-4 sm:p-6 flex flex-col gap-4">
        <h2 className="font-display font-semibold text-charcoal-900 flex items-center gap-2">
          <span className="h-6 w-6 rounded-full bg-brand-500 text-white text-sm font-bold inline-flex items-center justify-center">3</span>
          Delivery location <span className="text-xs font-normal text-charcoal-500">(required)</span>
        </h2>
        <LocationPicker value={pin} onChange={onPinChange} />
        {errors.pin && (
          <p className="text-xs font-medium text-brand-600" role="alert">
            {errors.pin}
          </p>
        )}
      </section>

      {/* ---------- 4. delivery slot ---------- */}
      <section className="bg-white rounded-2xl shadow-card p-4 sm:p-6 flex flex-col gap-4">
        <h2 className="font-display font-semibold text-charcoal-900 flex items-center gap-2">
          <span className="h-6 w-6 rounded-full bg-brand-500 text-white text-sm font-bold inline-flex items-center justify-center">4</span>
          Delivery slot
          <span className="text-xs font-normal text-charcoal-500">same-day</span>
        </h2>
        {slotsLoading && (
          <div className="flex flex-col gap-2" aria-busy="true">
            <div className="h-12 rounded-xl bg-charcoal-100 animate-pulse" />
            <div className="h-12 rounded-xl bg-charcoal-100 animate-pulse" />
          </div>
        )}
        {!slotsLoading && slotsError && (
          <p className="text-sm text-brand-600">Could not load delivery slots: {slotsError}</p>
        )}
        {!slotsLoading && !slotsError && slots.length === 0 && (
          <p className="text-sm text-charcoal-600">
            No delivery slots are available right now — please check back soon.
          </p>
        )}
        {!slotsLoading && slots.length > 0 && (
          <div className="flex flex-col gap-2" role="radiogroup" aria-label="Delivery slot">
            {slots.map((s) => (
              <label
                key={s.id}
                className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 cursor-pointer transition-colors ${
                  slotId === s.id
                    ? 'border-brand-500 bg-brand-50'
                    : 'border-charcoal-200 bg-white hover:border-charcoal-400'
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
                    className="h-4 w-4 accent-[#e23b2e]"
                  />
                  <span className="text-sm font-semibold text-charcoal-900">{s.label}</span>
                </span>
                <span className="text-xs text-charcoal-500 tabular-nums">
                  {s.start_time.slice(0, 5)}–{s.end_time.slice(0, 5)}
                </span>
              </label>
            ))}
          </div>
        )}
        {slotsDemo && !slotsLoading && slots.length > 0 && (
          <p className="text-xs text-charcoal-500">Demo slots — real slots load from your database once connected.</p>
        )}
        {errors.slot && (
          <p className="text-xs font-medium text-brand-600" role="alert">
            {errors.slot}
          </p>
        )}

        <div className="border-t border-charcoal-100 pt-4">
          <button
            type="button"
            onClick={runQuote}
            disabled={quoteLoading}
            className="btn-secondary w-full"
          >
            {quoteLoading ? 'Checking delivery…' : 'Check delivery availability'}
          </button>
          {quoteLoading && (
            <p className="mt-2 text-xs text-charcoal-500 text-center" aria-live="polite">
              Measuring actual driving distance from our shop…
            </p>
          )}
          {quoteError && (
            <p className="mt-2 text-sm text-brand-600" role="alert">
              {quoteError}
            </p>
          )}
          {quote && !quoteError && quoteServable && (
            <div className="mt-3 rounded-xl bg-green-50 border border-green-200 p-3" role="status">
              <p className="text-sm font-semibold text-green-800">
                We deliver to you — {quote.distance_km} km, {formatMoney(quote.delivery_fee ?? 0)} delivery
              </p>
              {quote.formatted_address && (
                <p className="mt-1 text-xs text-green-700">{quote.formatted_address}</p>
              )}
            </div>
          )}
          {quote && !quoteError && !quoteServable && (
            <div className="mt-3 rounded-xl bg-brand-50 border border-brand-200 p-3" role="alert">
              <p className="text-sm font-semibold text-brand-700">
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
      <section className="bg-white rounded-2xl shadow-card p-4 sm:p-6 flex flex-col gap-3">
        <h2 className="font-display font-semibold text-charcoal-900 flex items-center gap-2">
          <span className="h-6 w-6 rounded-full bg-brand-500 text-white text-sm font-bold inline-flex items-center justify-center">5</span>
          Order summary
        </h2>
        <div className="flex flex-col divide-y divide-charcoal-100">
          {items.map(({ product, weightG }) => (
            <div key={product.id} className="py-3 flex items-start justify-between gap-3">
              <div>
                <p className="font-display font-semibold text-charcoal-900 text-sm">{product.name}</p>
                <p className="text-xs text-charcoal-500">
                  {formatWeight(weightG)} × {formatMoney(product.price_per_kg)}/kg
                </p>
              </div>
              <span className="font-display font-bold text-charcoal-900 text-sm tabular-nums">
                {formatMoney((product.price_per_kg * weightG) / 1000)}
              </span>
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-1.5 border-t border-charcoal-100 pt-3 text-sm">
          <div className="flex justify-between text-charcoal-600">
            <span>Subtotal ({formatWeight(totalWeightG)})</span>
            <span className="tabular-nums">{formatMoneyCompact(subtotal)}</span>
          </div>
          <div className="flex justify-between text-charcoal-600">
            <span>
              Delivery {displayDistance != null ? `(${displayDistance} km)` : ''}
            </span>
            <span className="tabular-nums">
              {displayFee != null ? formatMoney(displayFee) : '— verify address above'}
            </span>
          </div>
          <div className="flex justify-between font-display font-bold text-charcoal-900 text-base pt-1">
            <span>Total payable</span>
            <span className="tabular-nums">{formatMoney(displayTotal)}</span>
          </div>
        </div>
        <p className="text-xs text-charcoal-500">
          The delivery fee is confirmed server-side from actual driving distance
          (₹8/km) when you place the order — this display is for your reference only.
        </p>
      </section>

      {orderError && (
        <div className="rounded-xl bg-brand-50 border border-brand-200 p-3" role="alert">
          <p className="text-sm text-brand-700">{orderError}</p>
        </div>
      )}

      <button
        type="button"
        onClick={placeOrder}
        disabled={flowState !== 'idle'}
        className="btn-primary w-full min-h-[52px] text-base"
      >
        {flowState === 'creating_order' ? 'Placing your order…' : 'Place order'}
      </button>
      <p className="text-xs text-charcoal-500 text-center -mt-3">
        After you place the order, you will go to the payment page to scan our
        PhonePe QR and pay the exact amount. Your order is confirmed only after
        we verify the payment — nothing is charged automatically.
      </p>
    </main>
  )
}
