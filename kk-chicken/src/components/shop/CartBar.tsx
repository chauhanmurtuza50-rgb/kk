import { useCart, MAX_CART_G } from '@/context/CartContext'
import { useShopUI } from '@/context/ShopUIContext'
import { formatMoneyCompact, formatWeight } from '@/lib/money'

/**
 * Sticky bottom cart bar — approved mockup style (gradient action pill).
 * PRESERVED M2 logic: always-visible combined weight against the 30 KG cap,
 * with per-product 1 KG minimum warnings. Tapping opens the cart drawer.
 * Mobile-first.
 */
export default function CartBar() {
  const { items, totalWeightG, subtotal, itemsBelowMinimum, exceedsCartMax, gramsOverCartMax } =
    useCart()
  const { openCart, isCartOpen } = useShopUI()

  if (items.length === 0 || isCartOpen) return null

  const blockedBelowMinimum = itemsBelowMinimum.length > 0
  const progress = Math.min(totalWeightG / MAX_CART_G, 1)

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-kk-line bg-white/95 backdrop-blur shadow-[0_-4px_20px_rgba(178,20,49,0.08)]">
      <div className="mx-auto max-w-[480px] px-[18px] py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {/* weight vs 30 KG cap */}
        <div className="flex items-center justify-between text-[13px] mb-2">
          <span className="font-semibold text-kk-ink">
            Cart: {formatWeight(totalWeightG)}
            {blockedBelowMinimum && (
              <span className="ml-2 font-normal text-kk-red">
                each product needs at least 1 KG
              </span>
            )}
            {!blockedBelowMinimum && exceedsCartMax && (
              <span className="ml-2 font-normal text-kk-red">
                {formatWeight(gramsOverCartMax)} over the 30 kg limit
              </span>
            )}
            {!blockedBelowMinimum && !exceedsCartMax && (
              <span className="ml-2 font-normal text-kk-green-deep">ready to check out</span>
            )}
          </span>
          <span className="font-display font-bold text-kk-ink tabular-nums">
            {formatMoneyCompact(subtotal)}
          </span>
        </div>
        <div className="h-1.5 w-full rounded-full bg-kk-pink-soft mb-3" aria-hidden="true">
          <div
            className={`h-1.5 rounded-full transition-all ${
              blockedBelowMinimum || exceedsCartMax ? 'bg-kk-red' : 'bg-kk-green'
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
