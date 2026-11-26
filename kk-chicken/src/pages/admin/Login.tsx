/**
 * Admin login (M6 §1). Supabase Auth email+password, admin role gate in
 * useAdmin.signIn. There is deliberately NO sign-up / forgot-password UI:
 * admin accounts are provisioned by the owner in the Supabase Dashboard.
 * Customers stay guest checkout users — they never see this screen.
 */

import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useAdmin } from '@/hooks/useAdmin'
import { Banner } from '@/components/admin/Feedback'

export default function Login() {
  const { session, isAdmin, loading, signIn } = useAdmin()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  // Already signed in as admin → straight to the dashboard.
  if (!loading && session && isAdmin) {
    return <Navigate to="/admin" replace />
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setFormError(null)
    setSubmitting(true)
    const res = await signIn(email, password)
    setSubmitting(false)
    if (res.ok) {
      navigate('/admin', { replace: true })
    } else {
      setFormError(res.error)
    }
  }

  return (
    <main className="min-h-screen bg-cream px-6 py-12">
      <div className="mx-auto w-full max-w-sm">
        <div className="text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-brand-500 font-display text-lg font-bold text-white">
            KK
          </span>
          <h1 className="mt-4 font-display text-2xl font-bold text-charcoal-900">KK Admin</h1>
          <p className="mt-1 text-sm text-charcoal-500">
            Sign in with your administrator account.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-8 space-y-4" noValidate>
          {formError && <Banner kind="error">{formError}</Banner>}
          {loading && !formError && (
            <Banner kind="info">Checking your session…</Banner>
          )}

          <div>
            <label htmlFor="admin-email" className="mb-1 block text-sm font-semibold text-charcoal-700">
              Email
            </label>
            <input
              id="admin-email"
              type="email"
              inputMode="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border border-charcoal-200 bg-white px-4 text-charcoal-900 placeholder-charcoal-400 focus:border-brand-400"
              placeholder="admin@example.com"
              disabled={submitting}
            />
          </div>

          <div>
            <label htmlFor="admin-password" className="mb-1 block text-sm font-semibold text-charcoal-700">
              Password
            </label>
            <input
              id="admin-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border border-charcoal-200 bg-white px-4 text-charcoal-900 placeholder-charcoal-400 focus:border-brand-400"
              placeholder="••••••••"
              disabled={submitting}
            />
          </div>

          <button type="submit" className="btn-primary w-full" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <p className="mt-6 text-center text-xs leading-relaxed text-charcoal-500">
          Administrator accounts are created by the shop owner in the Supabase
          dashboard. Customer checkout does not use accounts — there is no
          sign-up here by design.
        </p>
      </div>
    </main>
  )
}
