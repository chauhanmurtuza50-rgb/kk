import { useEffect, useState } from 'react'
import type { Product } from '@/types/domain'
import { formatMoneyCompact, formatWeight } from '@/lib/money'
import { PRODUCT_FALLBACK_IMAGES } from '@/lib/productImages'
import { useCart, MIN_PER_PRODUCT_G } from '@/context/CartContext'
import { useShopUI } from '@/context/ShopUIContext'
import WeightSelector from './WeightSelector'

const STOCK_LABELS: Record<Product['stock_status'], { label: string; cls: string }> = {
  in_stock: { label: 'In stock', cls: 'bg-[#E8F7EE] text-kk-green-deep' },
  low_stock: { label: 'Low stock', cls: 'bg-[#FFF4E2] text-[#9A6203]' },
  out_of_stock: { label: 'Out of stock', cls: 'bg-kk-pink-soft text-kk-muted' },
}

/** Quick-select chips: 250 g grid above the 1 KG per-product floor (owner FINAL rules). */
const QUICK_WEIGHTS_G = [1000, 2000, 5000, 10000]

/**
 * Product card — APPROVED mockup design (01-home.html p-card): photo with
 * "BONELESS" tag, per-kg price + gradient Add pill, quick weight chips and
 * a soft stepper.
 *
 * PRESERVED M2 LOGIC (unchanged): price per kg from the DB, weight selector
 * with the FINAL per-product rules — 1 KG floor, 250 g steps, 30 KG
 * per-product cap lowered by the combined 30 KG cart cap. When price_per_kg
 * is 0 (owner has not set a real price yet), the card shows "Price to be
 * set" and blocks adds — we never display or sell an invented price (§10).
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
  // DB photo wins when the owner sets image_url; approved bundled photo per slug otherwise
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
    <article className="bg-white border border-kk-line rounded-kk-lg shadow-kk-sm overflow-hidden flex flex-col">
      {/* product photo — approved mockup style; out-of-stock keeps a greyed photo */}
      <div className="relative overflow-hidden bg-kk-pink-soft">
        {photoSrc ? (
          <img
            src={photoSrc}
            alt={`Fresh raw ${product.name.toLowerCase()} fillet on a marble surface`}
            className={`w-full aspect-[1/0.92] object-cover ${outOfStock ? 'opacity-60 grayscale' : ''}`}
            loading="lazy"
          />
        ) : (
          <div
            className={`w-full aspect-[1/0.92] flex items-center justify-center ${
              outOfStock ? 'bg-kk-pink-soft' : 'bg-kk-grad'
            }`}
          >
            <span className="font-display text-2xl font-extrabold text-white/90 tracking-wide">
              {product.name.replace('Boneless Chicken ', '')}
            </span>
          </div>
        )}
        <span className="absolute top-2.5 left-2.5 bg-kk-grad text-white text-[9px] font-bold tracking-[0.11em] px-2.5 py-1 rounded-full uppercase shadow-kk-sm">
          Boneless
        </span>
        {/* decorative favourite heart (approved layout) — not a wishlist feature */}
        <span
          className="absolute top-2.5 right-2.5 h-7 w-7 rounded-full bg-white/[0.92] flex items-center justify-center text-kk-red shadow-[0_2px_8px_rgba(0,0,0,0.12)]"
          aria-hidden="true"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M12 21s-7.5-4.7-10-9.3C.6 8.6 2.6 5 6 5c2 0 3.3 1 4 2.2C10.7 6 12 5 14 5c3.4 0 5.4 3.6 4 6.7C19.5 16.3 12 21 12 21z" />
          </svg>
        </span>
      </div>

      <div className="p-3 pt-2.5 flex flex-col gap-2 flex-1">
        <div>
          <h2 className="font-display font-semibold text-[13px] leading-[1.3] text-kk-ink">
            {product.name}
          </h2>
          <p className="text-[10px] text-kk-muted mt-0.5 font-medium">
            Cut to order · 1 kg min · 250 g steps
          </p>
          <span
            className={`inline-block mt-1.5 text-[9.5px] font-bold px-2 py-[3px] rounded-full ${stock.cls}`}
          >
            {stock.label}
          </span>
        </div>

        {/* price row + Add pill */}
        <div className="flex items-center justify-between gap-2 mt-auto">
          <div className="font-display font-bold text-[14.5px] text-kk-ink">
            {priceSet ? (
              <>
                {formatMoneyCompact(product.price_per_kg)} <small className="text-[9.5px] text-kk-muted font-medium">/kg</small>
              </>
            ) : (
              <span className="text-[11.5px] font-semibold text-kk-muted">Price to be set</span>
            )}
          </div>
          <button
            type="button"
            onClick={handleAdd}
            disabled={!priceSet || outOfStock || cartFull}
            className={`inline-flex items-center gap-1 bg-kk-grad text-white font-bold text-[11.5px] px-3.5 py-2 rounded-full shadow-[0_5px_12px_rgba(178,20,49,0.30)] ${
              !priceSet || outOfStock || cartFull ? 'opacity-50 pointer-events-none' : ''
            }`}
          >
            {feedback === 'added' ? (
              'Added ✓'
            ) : feedback === 'updated' ? (
              'Updated ✓'
            ) : pendingChange ? (
              'Change'
            ) : (
              <>
                Add
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
                  <line x1="12" y1="5" x2="12" y2="19" />
                  <line x1="5" y1="12" x2="19" y2="12" />
                </svg>
              </>
            )}
          </button>
        </div>

        {/*
         * PRESERVED owner corrections: quick weight chips + full stepper,
         * in-cart labels, pending-change transition spelled out, and the
         * disabled states with their exact reasons.
         */}
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick weight">
          {QUICK_WEIGHTS_G.filter((g) => g >= MIN_PER_PRODUCT_G && g <= maxAllowedG).map(
            (g) => (
              <button
                key={g}
                type="button"
                onClick={() => setWeightG(g)}
                className={`px-2.5 py-1.5 min-h-[36px] rounded-[13px] border-[1.5px] text-[12px] font-semibold transition-colors ${
                  weightG === g
                    ? 'border-kk-red bg-kk-pink-soft text-kk-red-deep font-bold'
                    : 'border-kk-line bg-white text-kk-ink-2 hover:border-kk-red/40'
                }`}
              >
                {formatWeight(g)}
              </button>
            ),
          )}
        </div>

        <div className="flex items-center justify-between gap-2">
          <WeightSelector
            weightG={weightG}
            onChange={setWeightG}
            minG={MIN_PER_PRODUCT_G}
            stepG={product.step_g}
            maxG={maxAllowedG}
          />
          <span className="text-[12.5px] font-bold text-kk-red-deep tabular-nums">
            {priceSet
              ? formatMoneyCompact((product.price_per_kg * weightG) / 1000)
              : formatWeight(weightG)}
          </span>
        </div>

        {cartFull && priceSet && !outOfStock && (
          <p className="text-[10.5px] text-kk-red font-semibold" aria-live="polite">
            Combined cart maximum is 30 KG — remove or reduce the other product first.
          </p>
        )}

        {inCart !== undefined && (
          <p
            className={`text-[10.5px] ${pendingChange ? 'text-kk-ink font-semibold' : 'text-kk-muted'}`}
            aria-live="polite"
          >
            {pendingChange ? (
              <>
                In cart: {formatWeight(inCart.weightG)}
                <span aria-hidden="true"> · </span>
                tap Add to change to{' '}
                <span className="font-bold text-kk-red">{formatWeight(weightG)}</span>
              </>
            ) : (
              <>In cart: {formatWeight(inCart.weightG)}</>
            )}
          </p>
        )}

        {!priceSet && (
          <p className="text-[10.5px] text-kk-muted">
            The owner is setting real per-kg prices — ordering opens automatically once prices are live.
          </p>
        )}
        {outOfStock && priceSet && (
          <p className="text-[10.5px] text-kk-red font-semibold">Out of stock — check back soon.</p>
        )}
      </div>
    </article>
  )
}
