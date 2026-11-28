import { Link, useLocation } from 'react-router-dom'
import { useCart } from '@/context/CartContext'
import { useShopUI } from '@/context/ShopUIContext'
import { callUrl, whatsappChatUrl } from '@/lib/supportLinks'

/**
 * Mobile bottom navigation — approved mockup design (01-home.html botnav).
 *
 * Rendered inline at the end of every public page (Layout). Items map ONLY
 * to real, existing destinations — nothing invented:
 *   Home → / · Products → /#products · Cart → opens the cart drawer ·
 *   Orders → /track-order · Support → owner-configured WhatsApp/tel links
 *   (renders nothing when the owner has not configured support numbers yet,
 *   per supportLinks §"nothing is invented").
 */
const PRODUCTS_HASH = '/#products'

export default function BottomNav() {
  const { items } = useCart()
  const { openCart } = useShopUI()
  const { pathname } = useLocation()
  const telUrl = callUrl()
  const waUrl = whatsappChatUrl('Hello KK Chicken!')

  const onHome = pathname === '/'
  const onOrders = pathname === '/track-order'

  const item =
    'flex flex-col items-center gap-1 flex-1 py-1 text-[9.5px] font-semibold text-kk-muted'
  const itemOn = 'text-kk-red'

  return (
    <nav
      aria-label="Bottom navigation"
      className="mt-auto bg-white/95 backdrop-blur border-t border-kk-line"
    >
      <div className="mx-auto max-w-[480px] px-2 pt-2.5 pb-[max(0.85rem,env(safe-area-inset-bottom))] flex justify-around">
        <Link to="/" className={`${item} ${onHome ? itemOn : ''}`} aria-current={onHome ? 'page' : undefined}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill={onHome ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="M12 3 2 12h3v8h6v-6h2v6h6v-8h3z" strokeLinejoin="round" />
          </svg>
          Home
        </Link>

        <a href={PRODUCTS_HASH} className={`${item} ${onHome ? '' : itemOn}`}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <rect x="3" y="3" width="7.5" height="7.5" rx="2" />
            <rect x="13.5" y="3" width="7.5" height="7.5" rx="2" />
            <rect x="3" y="13.5" width="7.5" height="7.5" rx="2" />
            <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" />
          </svg>
          Products
        </a>

        <button
          type="button"
          onClick={openCart}
          className={`${item} relative`}
          aria-label={`Open cart, ${items.length} item(s)`}
        >
          {items.length > 0 && (
            <span
              className="absolute -top-0.5 right-[18%] min-w-[16px] h-4 px-1 rounded-[9px] bg-kk-grad text-white text-[9px] font-bold flex items-center justify-center tabular-nums"
              aria-hidden="true"
            >
              {items.length}
            </span>
          )}
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
            <line x1="3" y1="6" x2="21" y2="6" />
            <path d="M16 10a4 4 0 0 1-8 0" />
          </svg>
          Cart
        </button>

        <Link to="/track-order" className={`${item} ${onOrders ? itemOn : ''}`} aria-current={onOrders ? 'page' : undefined}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="M21 10c0 7-9 12-9 12s-9-5-9-12a9 9 0 0 1 18 0z" />
            <circle cx="12" cy="10" r="3" />
          </svg>
          Orders
        </Link>

        {telUrl || waUrl ? (
          <a
            href={telUrl ?? waUrl ?? undefined}
            className={item}
            {...(telUrl ? {} : { target: '_blank', rel: 'noreferrer' })}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3-8.7A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.13.96.36 1.9.7 2.8a2 2 0 0 1-.45 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.45c.9.34 1.84.57 2.8.7A2 2 0 0 1 22 16.9z" />
            </svg>
            Support
          </a>
        ) : (
          <span className={`${item} opacity-50`} aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 21c0-4 3.6-6 8-6s8 2 8 6" />
            </svg>
            Support
          </span>
        )}
      </div>
    </nav>
  )
}
