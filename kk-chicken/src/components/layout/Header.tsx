import { useCart } from '@/context/CartContext'
import { useShopUI } from '@/context/ShopUIContext'
import { formatWeight } from '@/lib/money'

/**
 * Storefront top app bar — approved mockup design (01-home.html):
 * gradient "KK" logo mark, brand lockup, cart icon button with item badge.
 * Hard rule (§4.5): the shop's address, coordinates and any location hint
 * NEVER appear here or anywhere public.
 */
export default function Header() {
  const { items, totalWeightG } = useCart()
  const { openCart } = useShopUI()

  return (
    <header className="sticky top-0 z-30 bg-kk-bg/95 backdrop-blur border-b border-kk-line/70">
      <div className="mx-auto max-w-[480px] px-[18px] pt-3.5 pb-2.5 flex items-center justify-between">
        {/* brand lockup */}
        <a href="/" className="flex items-center gap-2.5" aria-label="KK Chicken home">
          <span className="h-[42px] w-[42px] rounded-[13px] bg-kk-grad flex items-center justify-center text-white font-display font-extrabold text-base tracking-wide shadow-kk-banner/60 select-none">
            KK
          </span>
          <span className="leading-tight">
            <span className="block font-display font-extrabold text-[17px] tracking-[0.06em] text-kk-ink">
              KK CHICKEN
            </span>
            <span className="block text-[9.5px] font-semibold uppercase tracking-[0.16em] text-kk-muted mt-0.5">
              Fresh Boneless Chicken · Bhiwandi
            </span>
          </span>
        </a>

        {/* cart icon button */}
        <button
          type="button"
          onClick={openCart}
          className="relative h-[42px] w-[42px] rounded-[14px] bg-white border border-kk-line shadow-kk-sm inline-flex items-center justify-center text-kk-ink hover:border-kk-red/40 transition-colors"
          aria-label={`Open cart, ${items.length} item(s), ${formatWeight(totalWeightG)}`}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
            <line x1="3" y1="6" x2="21" y2="6" />
            <path d="M16 10a4 4 0 0 1-8 0" />
          </svg>
          {items.length > 0 && (
            <span
              className="absolute -top-1.5 -right-1.5 min-w-[19px] h-[19px] px-1 rounded-[10px] bg-kk-grad text-white text-[10.5px] font-bold flex items-center justify-center border-2 border-kk-bg tabular-nums"
              aria-hidden="true"
            >
              {items.length}
            </span>
          )}
        </button>
      </div>
    </header>
  )
}
