import { useEffect, useState } from 'react'
import type { Product } from '@/types/domain'
import { formatMoneyCompact, formatPricePerKg, formatWeight } from '@/lib/money'
import { PRODUCT_FALLBACK_IMAGES } from '@/lib/productImages'
import { useCart, MIN_PER_PRODUCT_G } from '@/context/CartContext'
import { useShopUI } from '@/context/ShopUIContext'
import WeightSelector from './WeightSelector'

const STOCK_LABELS: Record<Product['stock_status'], { label: string; cls: string }> = {
  in_stock: { label: 'In stock', cls: 'bg-green-100 text-green-800' },
  low_stock: { label: 'Low stock', cls: 'bg-amber-100 text-amber-800' },
  out_of_stock: { label: 'Out of stock', cls: 'bg-charcoal-200 text-charcoal-700' },
}

/** Quick-select chips: 250 g grid above the 1 KG per-product floor (owner FINAL rules). */
const QUICK_WEIGHTS_G = [1000, 2000, 5000, 10000]

/**
 * Product card (M2): price per kg from the DB, weight selector with the
 * FINAL per-product rules — 1 KG floor, 250 g steps, 30 KG per-product cap
 * lowered further by the combined 30 KG cart cap. When price_per_kg is 0
 * (owner has not set a real price yet), the card shows "Price to be set"
 * and blocks adds — we never display or sell an invented price (§10).
 */
export default function ProductCard({ product }: { product: Product }) {
  const { addItem, items, maxAllowedFor } = useCart()
  const { openCart } = useShopUI()
  const [weightG, setWeightG] = useState(MIN_PER_PRODUCT_G)
  const [feedback, setFeedback] = useState<null | 'added' | 'updated'>(null)

  const priceSet = product.price_per_kg > 0
  const inCart = items.find((i) => i.product.id === product.id)
  const stock = STOCK_LABELS[product.stock_status]
  const outOfStock = product.stock_status === 'out_of_stock'
  /** owner correction: the selected weight differs from the weight already in the cart */
  const pendingChange = inCart !== undefined && weightG !== inCart.weightG
  // DB photo wins when the owner sets image_url; bundled photo per slug otherwise
  const photoSrc = product.image_url || PRODUCT_FALLBACK_IMAGES[product.slug] || null

  /** FINAL rules: own 30 KG cap lowered by the rest of the cart (30 KG combined). */
  const maxAllowedG = maxAllowedFor(product.id)
  /** true when the rest of the cart is so full this product cannot be added at all */
  const cartFull = maxAllowedG < MIN_PER_PRODUCT_G

  // keep the visible selection inside the effective cap when the rest of
  // the cart grows (e.g. Leg added at 29 KG afterwards)
  useEffect(() => {
    if (weightG > maxAllowedG) {
      setWeightG(Math.max(MIN_PER_PRODUCT_G, Math.floor(maxAllowedG / product.step_g) * product.step_g))
    }
  }, [maxAllowedG, weightG, product.step_g])

  const handleAdd = () => {
    if (!priceSet || outOfStock || cartFull) return
    const wasInCart = inCart !== undefined
    addItem(product, Math.min(weightG, maxAllowedG))
    setFeedback(wasInCart ? 'updated' : 'added')
    window.setTimeout(() => setFeedback(null), 1600)
    openCart()
  }

  return (
    <article className="bg-white rounded-2xl shadow-card overflow-hidden flex flex-col">
      {/* product photo — owner request: real appetizing photo per product;
          out-of-stock keeps a greyed photo instead of a coloured placeholder */}
      <div className="relative h-44 sm:h-52 overflow-hidden bg-charcoal-100">
        {photoSrc ? (
          <img
            src={photoSrc}
            alt={`Fresh raw ${product.name.toLowerCase()} fillet on a marble surface`}
            className={`h-full w-full object-cover ${outOfStock ? 'opacity-60 grayscale' : ''}`}
            loading="lazy"
          />
        ) : (
          <div
            className={`h-full w-full flex items-center justify-center ${
              outOfStock ? 'bg-charcoal-100' : 'bg-gradient-to-br from-brand-100 to-brand-200'
            }`}
          >
            <span className="font-display text-2xl font-bold text-brand-700 tracking-wide">
              {product.name.replace('Boneless Chicken ', '')}
            </span>
          </div>
        )}
      </div>

      <div className="p-4 sm:p-6 flex flex-col gap-4 flex-1">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-charcoal-900">
              {product.name}
            </h2>
            <p className="mt-1 text-sm text-charcoal-600">{product.description}</p>
          </div>
          <span className={`shrink-0 text-xs font-semibold px-2.5 py-1 rounded-full ${stock.cls}`}>
            {stock.label}
          </span>
        </div>

        <p className="font-display font-bold text-brand-600 text-xl">
          {priceSet ? formatPricePerKg(product.price_per_kg) : 'Price to be set'}
        </p>

        <div className="flex flex-wrap gap-2" role="group" aria-label="Quick weight">
          {QUICK_WEIGHTS_G.filter((g) => g >= MIN_PER_PRODUCT_G && g <= maxAllowedG).map(
            (g) => (
              <button
                key={g}
                type="button"
                onClick={() => setWeightG(g)}
                className={`px-3.5 py-2 min-h-[44px] rounded-xl border text-sm font-semibold transition-colors ${
                  weightG === g
                    ? 'border-brand-500 bg-brand-50 text-brand-700'
                    : 'border-charcoal-200 bg-white text-charcoal-700 hover:border-charcoal-400'
                }`}
              >
                {formatWeight(g)}
              </button>
            ),
          )}
        </div>

        <div className="flex items-center justify-between gap-3">
          <WeightSelector
            weightG={weightG}
            onChange={setWeightG}
            minG={MIN_PER_PRODUCT_G}
            stepG={product.step_g}
            maxG={maxAllowedG}
          />
          <span className="text-sm text-charcoal-600 tabular-nums">
            {priceSet
              ? formatMoneyCompact((product.price_per_kg * weightG) / 1000)
              : formatWeight(weightG)}
          </span>
        </div>

        {/*
         * Owner correction (M2 review): make cart quantity vs selected
         * quantity unambiguous. "In cart:" always names the weight ALREADY
         * added; when the selection differs, the button spells out the
         * exact transition (500 g → 1 kg) before the customer taps it.
         */}
        {cartFull && priceSet && !outOfStock && (
          <p className="text-sm text-brand-600" aria-live="polite">
            Combined cart maximum is 30 KG — remove or reduce the other product first.
          </p>
        )}

        {inCart !== undefined && (
          <p
            className={`text-sm -mt-1 ${pendingChange ? 'text-charcoal-900' : 'text-charcoal-500'}`}
            aria-live="polite"
          >
            {pendingChange ? (
              <>
                In cart: <span className="font-semibold">{formatWeight(inCart.weightG)}</span>
                <span aria-hidden="true"> · </span>
                tap to change to{' '}
                <span className="font-semibold text-brand-600">{formatWeight(weightG)}</span>
              </>
            ) : (
              <>
                In cart: <span className="font-semibold">{formatWeight(inCart.weightG)}</span>
              </>
            )}
          </p>
        )}

        <button
          type="button"
          onClick={handleAdd}
          disabled={!priceSet || outOfStock || cartFull}
          className={`${
            pendingChange && priceSet && !outOfStock && !cartFull ? 'btn-update' : 'btn-primary'
          } w-full ${!priceSet || outOfStock || cartFull ? 'opacity-50 pointer-events-none' : ''}`}
        >
          {!priceSet
            ? 'Price coming soon'
            : outOfStock
              ? 'Out of stock'
              : cartFull
                ? '30 KG cart limit reached'
                : feedback === 'added'
                ? 'Added to cart ✓'
                : feedback === 'updated'
                  ? 'Cart updated ✓'
                  : pendingChange
                    ? `Update cart: ${formatWeight(inCart!.weightG)} → ${formatWeight(weightG)}`
                    : inCart
                      ? `In cart · ${formatWeight(weightG)}`
                      : `Add ${formatWeight(weightG)} to cart`}
        </button>
      </div>
    </article>
  )
}
