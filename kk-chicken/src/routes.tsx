import { createBrowserRouter, Navigate } from 'react-router-dom'
import Layout from '@/components/layout/Layout'
import Home from '@/pages/Home'
import Checkout from '@/pages/Checkout'
import PaymentPage from '@/pages/PaymentPage'
import OrderSuccess from '@/pages/OrderSuccess'
import TrackOrder from '@/pages/TrackOrder'
import AdminLayout from '@/components/admin/AdminLayout'
import AdminLogin from '@/pages/admin/Login'
import AdminDashboard from '@/pages/admin/Dashboard'
import AdminOrders from '@/pages/admin/Orders'
import AdminProducts from '@/pages/admin/Products'
import AdminDelivery from '@/pages/admin/Delivery'
import AdminSettings from '@/pages/admin/Settings'
import NotFound from '@/pages/NotFound'

/**
 * Route table (Architecture §9).
 * Admin routes sit behind the AdminLayout guard (session + admin role).
 * The UI gate is convenience only — the real boundary is the database:
 * every privileged query passes the is_admin() RLS policies with the
 * signed-in admin's own JWT (§4.5).
 */
export const routes = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { path: '/', element: <Home /> },
      { path: '/checkout', element: <Checkout /> },
      { path: '/payment', element: <PaymentPage /> },
      { path: '/order-success', element: <OrderSuccess /> },
      { path: '/track-order', element: <TrackOrder /> },
      { path: '/404', element: <NotFound /> },
    ],
  },
  { path: '/admin/login', element: <AdminLogin /> },
  {
    path: '/admin',
    element: <AdminLayout />,
    children: [
      { index: true, element: <AdminDashboard /> },
      { path: 'orders', element: <AdminOrders /> },
      { path: 'products', element: <AdminProducts /> },
      { path: 'delivery', element: <AdminDelivery /> },
      { path: 'settings', element: <AdminSettings /> },
    ],
  },
  { path: '*', element: <Navigate to="/404" replace /> },
])
