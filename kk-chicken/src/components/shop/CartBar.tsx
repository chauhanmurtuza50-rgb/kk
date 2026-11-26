import { useCart, MAX_CART_G } from '@/context/CartContext'
import { useShopUI } from '@/context/ShopUIContext'
import { formatMoneyCompact, formatWeight } from '@/lib/money'

/**
 * Sticky bottom cart bar (M2): always-visible combined weight against the
 * 30 KG cap, with per-product 1 KG minimum warnings. Tapping opens the cart
 * drawer. Mobile-first.
 */
export default function CartBar() {
  const { items, totalWeightG, subtotal, itemsBelowMinimum, exceedsCartMax, gramsOverCartMax } =
    useCart()
  const { openCart, isCartOpen } = useShopUI()

  if (items.length === 0 || isCartOpen) return null

  const blockedBelowMinimum = itemsBelowMinimum.length > 0
  const progress = Math.min(totalWeightG / MAX_CART_G, 1)

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-charcoal-100 bg-white/95 backdrop-blur shadow-[0_-4px_20px_rgba(22,22,21,0.08)]">
      <div className="mx-auto max-w-6xl px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {/* weight vs 30 KG cap */}
        <div className="flex items-center justify-between text-sm mb-2">
          <span className="font-semibold text-charcoal-900">
            Cart: {formatWeight(totalWeightG)}
            {blockedBelowMinimum && (
              <span className="ml-2 font-normal text-brand-600">
                each product needs at least 1 KG
              </span>
            )}
            {!blockedBelowMinimum && exceedsCartMax && (
              <span className="ml-2 font-normal text-brand-600">
                {formatWeight(gramsOverCartMax)} over the 30 kg limit
              </span>
            )}
            {!blockedBelowMinimum && !exceedsCartMax && (
              <span className="ml-2 font-normal text-green-700">ready to check out</span>
            )}
          </span>
          <span className="font-display font-bold text-charcoal-900 tabular-nums">
            {formatMoneyCompact(subtotal)}
          </span>
        </div>
        <div className="h-1.5 w-full rounded-full bg-charcoal-100 mb-3" aria-hidden="true">
          <div
            className={`h-1.5 rounded-full transition-all ${
              blockedBelowMinimum || exceedsCartMax ? 'bg-brand-500' : 'bg-green-600'
            }`}
            style={{ width: `${Math.max(progress * 100, 4)}%` }}
          />
        </div>
        <button type="button" onClick={openCart} className="btn-primary w-full">
          View cart ({items.length})
        </button>
      </div>
    </div>
  )
}
