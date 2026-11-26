/**
 * Admin shell (M6 §1, §8): route guard + header + mobile bottom navigation.
 *
 * The guard is UI CONVENIENCE ONLY (§4.5): even if someone bypassed it, every
 * privileged query would fail the is_admin() RLS policies server-side.
 *  - not signed in      → redirect to /admin/login
 *  - signed in, non-admin → hard block (should not happen: useAdmin signs
 *    non-admins out at login; a session could still be demoted mid-flight)
 *  - admin              → header + bottom nav + <Outlet />
 */

import { NavLink, Navigate, Outlet, useNavigate } from 'react-router-dom'
import { useAdmin } from '@/hooks/useAdmin'
import { Banner, Spinner } from './Feedback'
import type { ReactNode } from 'react'

const NAV_ITEMS = [
  { to: '/admin', label: 'Dashboard', end: true },
  { to: '/admin/orders', label: 'Orders', end: false },
  { to: '/admin/products', label: 'Products', end: false },
  { to: '/admin/delivery', label: 'Delivery', end: false },
  { to: '/admin/settings', label: 'Settings', end: false },
]

function StatusChip({ children, tone }: { children: ReactNode; tone: 'green' | 'red' | 'amber' | 'gray' }) {
  const styles = {
    green: 'bg-green-100 text-green-800',
    red: 'bg-red-100 text-red-800',
    amber: 'bg-amber-100 text-amber-900',
    gray: 'bg-charcoal-100 text-charcoal-700',
  }[tone]
  return (
    <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${styles}`}>
      {children}
    </span>
  )
}

export default function AdminLayout() {
  const { session, profile, isAdmin, loading, error, signOut } = useAdmin()
  const navigate = useNavigate()

  if (loading) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-cream px-6">
        <Spinner label="Checking your session…" />
      </main>
    )
  }

  if (!session) {
    return <Navigate to="/admin/login" replace />
  }

  if (!isAdmin) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-cream px-6">
        <div className="max-w-sm w-full space-y-4 text-center">
          <h1 className="font-display text-2xl font-bold text-charcoal-900">Access denied</h1>
          <Banner kind="error">
            {error ?? 'This account does not have administrator access.'}
          </Banner>
          <button type="button" className="btn-secondary w-full" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </main>
    )
  }

  return (
    <div className="min-h-screen flex flex-col bg-cream">
      {/* header */}
      <header className="sticky top-0 z-40 border-b border-charcoal-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-500 font-display text-sm font-bold text-white">
              KK
            </span>
            <div>
              <p className="font-display text-base font-bold leading-tight text-charcoal-900">
                KK Admin
              </p>
              <p className="text-xs text-charcoal-500">
                {profile?.full_name || 'Administrator'} · <StatusChip tone="green">admin</StatusChip>
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn-secondary !min-h-[40px] !px-3 text-sm"
            onClick={() => {
              void signOut().then(() => navigate('/admin/login', { replace: true }))
            }}
          >
            Sign out
          </button>
        </div>
      </header>

      {/* page content */}
      <div className="mx-auto w-full max-w-3xl flex-1 px-4 pb-24 pt-5">
        <Outlet />
      </div>

      {/* bottom tab bar — Android mobile-first (M6 §8) */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-charcoal-100 bg-white pb-[env(safe-area-inset-bottom)]"
        aria-label="Admin navigation"
      >
        <div className="mx-auto flex max-w-3xl">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex-1 py-2.5 text-center text-xs font-semibold transition-colors ${
                  isActive ? 'text-brand-600' : 'text-charcoal-500'
                }`
              }
            >
              {({ isActive }) => (
                <span className="block">
                  <span
                    className={`mx-auto mb-1 block h-1 w-8 rounded-full ${
                      isActive ? 'bg-brand-500' : 'bg-transparent'
                    }`}
                    aria-hidden="true"
                  />
                  {item.label}
                </span>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}
