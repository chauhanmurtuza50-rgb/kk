import { useCart } from '@/context/CartContext'
import { useShopUI } from '@/context/ShopUIContext'
import { formatWeight } from '@/lib/money'

/**
 * Site header (M2): brand, cart button with combined-weight badge.
 * Hard rule (§4.5): the shop's address, coordinates and any location hint
 * NEVER appear here or anywhere public.
 */
export default function Header() {
  const { items, totalWeightG } = useCart()
  const { openCart } = useShopUI()

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-charcoal-100">
      <div className="mx-auto max-w-6xl px-4 h-16 flex items-center justify-between">
        <a href="/" className="font-display font-bold text-lg text-brand-600">
          KK Chicken
        </a>
        <nav aria-label="Main">
          <button
            type="button"
            onClick={openCart}
            className="relative inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl border border-charcoal-200 bg-white font-display font-semibold text-charcoal-900 hover:border-brand-500 transition-colors"
            aria-label={`Open cart, ${items.length} item(s), ${formatWeight(totalWeightG)}`}
          >
            Cart
            {items.length > 0 && (
              <span className="tabular-nums text-sm text-brand-600">
                {formatWeight(totalWeightG)}
              </span>
            )}
          </button>
        </nav>
      </div>
    </header>
  )
}
