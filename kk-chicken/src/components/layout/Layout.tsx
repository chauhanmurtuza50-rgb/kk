import { Outlet } from 'react-router-dom'
import Header from './Header'
import Footer from './Footer'
import CartDrawer from '@/components/shop/CartDrawer'

/**
 * Root layout — sticky footer rule: flex column, footer pinned with mt-auto.
 * The cart drawer lives here so it overlays on every public page.
 */
export default function Layout() {
  return (
    <div className="min-h-screen flex flex-col">
      <Header />
      <div className="flex-1 flex flex-col">
        <Outlet />
      </div>
      <Footer />
      <CartDrawer />
    </div>
  )
}
