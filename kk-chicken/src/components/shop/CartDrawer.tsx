import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { useCart, MIN_PER_PRODUCT_G, MAX_CART_G } from '@/context/CartContext'
import { useShopUI } from '@/context/ShopUIContext'
import { formatMoney, formatWeight } from '@/lib/money'
import { PRODUCT_FALLBACK_IMAGES } from '@/lib/productImages'
import WeightSelector from './WeightSelector'

/**
 * Cart drawer — APPROVED mockup design (03-cart): photo thumbnails, weight
 * pills, soft steppers, kv summary rows, gradient checkout CTA.
 *
 * PRESERVED M2 LOGIC (unchanged): per-item weight editing, remove,
 * display-only subtotal, FINAL owner rules enforced — every selected
 * product >= 1 KG (per-product minimum — 500 g Leg + 500 g Breast is NOT
 * allowed) and the combined cart <= 30 KG. Checkout is BLOCKED otherwise
 * (server re-checks at create-order, §7).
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
        className="absolute inset-0 bg-kk-ink/50"
        onClick={closeCart}
      />

      {/* bottom sheet on mobile, right panel on larger screens */}
      <div className="absolute inset-x-0 bottom-0 sm:inset-y-0 sm:right-0 sm:left-auto sm:w-[420px] flex flex-col bg-white rounded-t-kk-lg sm:rounded-t-none sm:rounded-l-kk-lg max-h-[88vh] sm:max-h-full">
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-kk-line">
          <div>
            <h2 className="font-display text-[16.5px] font-bold text-kk-ink">My Cart</h2>
            <p className="text-[10.5px] font-semibold text-kk-muted mt-0.5">
              {items.length} item{items.length === 1 ? '' : 's'} · cut to order
            </p>
          </div>
          <button
            type="button"
            onClick={closeCart}
            aria-label="Close cart"
            className="h-11 w-11 inline-flex items-center justify-center rounded-full text-kk-ink-2 hover:bg-kk-pink-soft text-2xl"
          >
            ×
          </button>
        </div>

        {items.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-4 p-6 text-center">
            <p className="text-kk-ink-2">Your cart is empty.</p>
            <button type="button" onClick={closeCart} className="btn-secondary">
              Continue shopping
            </button>
          </div>
        ) : (
          <>
            {/* items — scrollable list */}
            <div className="flex-1 overflow-y-auto divide-y divide-kk-line">
              {items.map(({ product, weightG }) => {
                const photoSrc =
                  product.image_url || PRODUCT_FALLBACK_IMAGES[product.slug] || null
                return (
                  <div key={product.id} className="px-4 py-4 flex items-center gap-3">
                    {photoSrc ? (
                      <img
                        src={photoSrc}
                        alt=""
                        className="h-[66px] w-[66px] rounded-[14px] object-cover shrink-0"
                        loading="lazy"
                      />
                    ) : (
                      <div className="h-[66px] w-[66px] rounded-[14px] bg-kk-pink-soft shrink-0 flex items-center justify-center text-kk-red font-display font-extrabold">
                        {product.name.replace('Boneless Chicken ', '').slice(0, 2)}
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="font-display font-semibold text-[13px] text-kk-ink truncate">
                        {product.name}
                      </p>
                      <p className="flex items-center gap-1.5 mt-1">
                        <span className="bg-kk-pink-soft border border-kk-pink text-kk-red-deep text-[10px] font-bold px-2 py-[2px] rounded-full whitespace-nowrap">
                          {formatWeight(weightG)}
                        </span>
                        <span className="text-[10.5px] text-kk-muted font-semibold">
                          {formatMoney(product.price_per_kg)}/kg
                        </span>
                      </p>
                      <p className="font-display font-bold text-[14px] text-kk-ink mt-1.5 tabular-nums">
                        {formatMoney((product.price_per_kg * weightG) / 1000)}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => removeItem(product.id)}
                        className="text-[10.5px] font-semibold text-kk-muted hover:text-kk-red min-h-[32px] px-1 inline-flex items-center gap-1"
                      >
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          aria-hidden="true"
                        >
                          <path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14" />
                        </svg>
                        Remove
                      </button>
                      {weightG < MIN_PER_PRODUCT_G && (
                        <p className="text-[10px] font-bold text-kk-red" aria-live="polite">
                          Below 1 KG minimum
                        </p>
                      )}
                      <WeightSelector
                        compact
                        weightG={weightG}
                        onChange={(g) => setWeight(product.id, g)}
                        minG={MIN_PER_PRODUCT_G}
                        stepG={product.step_g}
                        maxG={maxAllowedFor(product.id)}
                      />
                    </div>
                  </div>
                )
              })}
            </div>

            {/* summary + checkout — PRESERVED FINAL rules: per-product 1 KG min,
                30 KG combined max */}
            <div className="border-t border-kk-line px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <div className="flex items-center justify-between text-[13px] py-1">
                <span className="text-kk-ink-2 font-medium">
                  Subtotal ({formatWeight(totalWeightG)})
                </span>
                <span className="font-display font-bold text-[14px] text-kk-ink tabular-nums">
                  {formatMoney(subtotal)}
                </span>
              </div>
              <div className="flex items-center justify-between text-[12px] py-1">
                <span className="text-kk-muted font-medium">
                  Delivery confirmed from actual driving distance at checkout
                </span>
              </div>
              {blockedBelowMinimum && (
                <p className="text-[11.5px] font-semibold text-kk-red py-1" aria-live="polite">
                  Each product needs at least 1 KG
                </p>
              )}
              {!blockedBelowMinimum && exceedsCartMax && (
                <p className="text-[11.5px] font-semibold text-kk-red py-1" aria-live="polite">
                  {formatWeight(gramsOverCartMax)} over the 30 kg limit
                </p>
              )}
              {!blockedBelowMinimum && !exceedsCartMax && (
                <p className="text-[11.5px] font-semibold text-kk-green-deep py-1" aria-live="polite">
                  Ready to check out
                </p>
              )}
              <div className="h-1.5 w-full rounded-full bg-kk-pink-soft my-2.5" aria-hidden="true">
                <div
                  className={`h-1.5 rounded-full transition-all ${
                    blockedBelowMinimum || exceedsCartMax ? 'bg-kk-red' : 'bg-kk-green'
                  }`}
                  style={{ width: `${Math.max(progress * 100, 4)}%` }}
                />
              </div>
              <div className="flex items-center justify-between py-1.5">
                <span className="font-display font-bold text-[14.5px] text-kk-ink">
                  Grand Total
                </span>
                <span className="font-display text-[19px] font-extrabold text-kk-red-deep tabular-nums">
                  {formatMoney(subtotal)}
                </span>
              </div>
              {canCheckout ? (
                <Link to="/checkout" onClick={closeCart} className="btn-primary w-full mt-1.5">
                  Proceed to Checkout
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
                </Link>
              ) : (
                <>
                  <button
                    type="button"
                    disabled
                    aria-disabled="true"
                    className="btn-primary w-full mt-1.5 opacity-50 cursor-not-allowed"
                  >
                    Proceed to Checkout
                  </button>
                  <p className="mt-2 text-[11px] text-center text-kk-ink-2">
                    {blockedBelowMinimum
                      ? 'Each selected product must be at least 1 KG — 500 g + 500 g is not allowed.'
                      : 'Combined cart maximum is 30 KG — please reduce your order.'}
                  </p>
                </>
              )}
              <button
                type="button"
                onClick={closeCart}
                className="mt-3 w-full text-center text-[12px] font-bold text-kk-red"
              >
                + Add more items
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
