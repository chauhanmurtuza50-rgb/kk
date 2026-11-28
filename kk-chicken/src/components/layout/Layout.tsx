import { Outlet } from 'react-router-dom'
import Header from './Header'
import BottomNav from './BottomNav'
import CartDrawer from '@/components/shop/CartDrawer'

/**
 * Root layout — approved storefront design: the app bar on top, page
 * content in a centered mobile-first column (max 480px), bottom navigation
 * inline at the end, cart drawer overlay on every public page.
 * (The old dark footer stub is retired — the mockups replace it with the
 * bottom navigation.)
 */
export default function Layout() {
  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <div className="flex-1 flex flex-col">
        <Outlet />
      </div>
      <BottomNav />
      <CartDrawer />
    </div>
  )
}
