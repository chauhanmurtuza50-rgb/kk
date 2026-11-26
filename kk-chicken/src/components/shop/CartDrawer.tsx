import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useCart, MIN_PER_PRODUCT_G, MAX_CART_G } from '@/context/CartContext'
import { useShopUI } from '@/context/ShopUIContext'
import { formatMoney, formatWeight } from '@/lib/money'
import WeightSelector from './WeightSelector'

/**
 * Cart drawer (M2): per-item weight editing, remove, display-only subtotal.
 * FINAL owner rules enforced here: every selected product >= 1 KG (per-product
 * minimum — 500 g Leg + 500 g Breast is NOT allowed) and the combined cart
 * <= 30 KG. Checkout is BLOCKED otherwise (server re-checks at create-order, §7).
 */
export default function CartDrawer() {
  const {
    items,
    totalWeightG,
    subtotal,
    itemsBelowMinimum,
    exceedsCartMax,
    gramsOverCartMax,
    canCheckout,
    maxAllowedFor,
    setWeight,
    removeItem,
  } = useCart()
  const { isCartOpen, closeCart } = useShopUI()

  // close on Escape (keyboard accessibility)
  useEffect(() => {
    if (!isCartOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeCart()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isCartOpen, closeCart])

  if (!isCartOpen) return null

  const blockedBelowMinimum = itemsBelowMinimum.length > 0
  const progress = Math.min(totalWeightG / MAX_CART_G, 1)

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Shopping cart">
      {/* backdrop */}
      <button
        type="button"
        aria-label="Close cart"
        className="absolute inset-0 bg-charcoal-950/50"
        onClick={closeCart}
      />

      {/* bottom sheet on mobile, right panel on larger screens */}
      <div className="absolute inset-x-0 bottom-0 sm:inset-y-0 sm:right-0 sm:left-auto sm:w-[420px] flex flex-col bg-white rounded-t-2xl sm:rounded-t-none sm:rounded-l-2xl max-h-[88vh] sm:max-h-full">
        <div className="flex items-center justify-between px-5 py-4 border-b border-charcoal-100">
          <h2 className="font-display text-lg font-bold text-charcoal-900">Your cart</h2>
          <button
            type="button"
            onClick={closeCart}
            aria-label="Close cart"
            className="h-11 w-11 inline-flex items-center justify-center rounded-xl text-charcoal-500 hover:bg-charcoal-100 text-2xl"
          >
            ×
          </button>
        </div>

        {items.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-4 p-6 text-center">
            <p className="text-charcoal-600">Your cart is empty.</p>
            <button type="button" onClick={closeCart} className="btn-secondary">
              Continue shopping
            </button>
          </div>
        ) : (
          <>
            {/* items — scrollable list */}
            <div className="flex-1 overflow-y-auto divide-y divide-charcoal-100">
              {items.map(({ product, weightG }) => (
                <div key={product.id} className="p-4 sm:p-5 flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-display font-semibold text-charcoal-900">{product.name}</p>
                      <p className="text-sm text-charcoal-600">
                        {formatMoney(product.price_per_kg)} / kg
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeItem(product.id)}
                      className="text-sm font-semibold text-brand-600 min-h-[44px] px-2 hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                  {weightG < MIN_PER_PRODUCT_G && (
                    <p className="text-xs font-semibold text-brand-600" aria-live="polite">
                      Below the 1 KG minimum per product — set to at least 1 KG or remove.
                    </p>
                  )}
                  <div className="flex items-center justify-between">
                    {/* Owner M2 correction: label makes clear the stepper
                        edits the weight ALREADY in the cart (changes apply
                        immediately here, unlike the product cards). */}
                    <div className="flex flex-col gap-1">
                      <span className="text-xs text-charcoal-500">Weight in cart</span>
                      <WeightSelector
                        compact
                        weightG={weightG}
                        onChange={(g) => setWeight(product.id, g)}
                        minG={MIN_PER_PRODUCT_G}
                        stepG={product.step_g}
                        maxG={maxAllowedFor(product.id)}
                      />
                    </div>
                    <span className="font-display font-bold text-charcoal-900 tabular-nums">
                      {formatMoney((product.price_per_kg * weightG) / 1000)}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* summary + checkout — FINAL rules: per-product 1 KG min, 30 KG combined max */}
            <div className="border-t border-charcoal-100 p-4 sm:p-5 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <div className="flex items-center justify-between text-sm mb-1.5">
                <span className="text-charcoal-600">
                  Total weight: {formatWeight(totalWeightG)}
                  <span className="text-charcoal-400"> / 30 kg max</span>
                </span>
                {blockedBelowMinimum && (
                  <span className="font-semibold text-brand-600">
                    Each product needs at least 1 KG
                  </span>
                )}
                {!blockedBelowMinimum && exceedsCartMax && (
                  <span className="font-semibold text-brand-600">
                    {formatWeight(gramsOverCartMax)} over the 30 kg limit
                  </span>
                )}
                {!blockedBelowMinimum && !exceedsCartMax && (
                  <span className="font-semibold text-green-700">Ready to check out</span>
                )}
              </div>
              <div className="h-1.5 w-full rounded-full bg-charcoal-100 mb-4" aria-hidden="true">
                <div
                  className={`h-1.5 rounded-full transition-all ${
                    blockedBelowMinimum || exceedsCartMax ? 'bg-brand-500' : 'bg-green-600'
                  }`}
                  style={{ width: `${Math.max(progress * 100, 4)}%` }}
                />
              </div>
              <div className="flex items-center justify-between mb-4">
                <span className="font-display font-semibold text-charcoal-900">Subtotal</span>
                <span className="font-display text-xl font-bold text-charcoal-900 tabular-nums">
                  {formatMoney(subtotal)}
                </span>
              </div>
              {canCheckout ? (
                <Link to="/checkout" onClick={closeCart} className="btn-primary w-full">
                  Proceed to checkout
                </Link>
              ) : (
                <>
                  <button
                    type="button"
                    disabled
                    aria-disabled="true"
                    className="btn-primary w-full opacity-50 cursor-not-allowed"
                  >
                    Proceed to checkout
                  </button>
                  <p className="mt-2 text-xs text-center text-charcoal-600">
                    {blockedBelowMinimum
                      ? 'Each selected product must be at least 1 KG — 500 g + 500 g is not allowed.'
                      : 'Combined cart maximum is 30 KG — please reduce your order.'}
                  </p>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
