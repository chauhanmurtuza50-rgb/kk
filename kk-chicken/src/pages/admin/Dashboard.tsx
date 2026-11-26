/**
 * Admin dashboard (M6 §2). Every number is a REAL Supabase count executed
 * under the admin's RLS-guarded session — no mock data anywhere. When
 * Supabase is unreachable the page shows an explicit error state.
 */

import { useCallback, useEffect, useState } from 'react'
import { fetchDashboardStats, fetchTodayOrders } from '@/lib/adminData'
import { summarizeTodayOrders, istDateString } from '@/lib/adminLogic'
import { formatMoney } from '@/lib/money'
import { Banner, Spinner } from '@/components/admin/Feedback'
import type { DashboardStats, OrderStatus, TodayOrderRow } from '@/types/domain'

const STATUS_CHIP: Record<OrderStatus, { label: string; tone: 'green' | 'red' | 'amber' | 'gray' }> = {
  pending_payment: { label: 'Pending payment', tone: 'amber' },
  paid: { label: 'Paid', tone: 'green' },
  confirmed: { label: 'Confirmed', tone: 'green' },
  preparing: { label: 'Preparing', tone: 'green' },
  out_for_delivery: { label: 'Out for delivery', tone: 'green' },
  delivered: { label: 'Delivered', tone: 'gray' },
  cancelled: { label: 'Cancelled', tone: 'red' },
}

function StatCard({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div
      className={`rounded-2xl p-4 shadow-card ${
        accent ? 'bg-brand-500 text-white' : 'bg-white text-charcoal-900'
      }`}
    >
      <p className={`text-xs font-semibold uppercase tracking-wide ${accent ? 'text-white/80' : 'text-charcoal-500'}`}>
        {label}
      </p>
      <p className="mt-1 font-display text-3xl font-bold">{value}</p>
    </div>
  )
}

export default function Dashboard() {
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [today, setToday] = useState<TodayOrderRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    const [statsRes, todayRes] = await Promise.all([fetchDashboardStats(), fetchTodayOrders()])
    if (!statsRes.ok) {
      setError(statsRes.error)
    } else {
      setStats(statsRes.data)
    }
    if (!todayRes.ok) {
      setError((prev) => prev ?? todayRes.error)
      setToday([])
    } else {
      setToday(todayRes.data)
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load, reloadKey])

  const summary = summarizeTodayOrders(today)

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-xl font-bold text-charcoal-900">Dashboard</h1>
        <button
          type="button"
          className="btn-secondary !min-h-[40px] !px-3 text-sm"
          onClick={() => setReloadKey((k) => k + 1)}
        >
          Refresh
        </button>
      </div>

      {loading && <Spinner label="Loading live data…" />}
      {error && !loading && (
        <Banner kind="error">
          {error}{' '}
          <button type="button" className="ml-1 underline" onClick={() => setReloadKey((k) => k + 1)}>
            Retry
          </button>
        </Banner>
      )}

      {stats && !loading && (
        <>
          {/* overall counters */}
          <section className="grid grid-cols-2 gap-3">
            <StatCard label="Total orders" value={stats.totalOrders} accent />
            <StatCard label="Pending payment" value={stats.pendingPayment} />
            <StatCard label="Paid orders" value={stats.paid} />
            <StatCard label="Awaiting processing" value={stats.awaitingProcessing} />
            <StatCard label="Completed" value={stats.completed} />
            <StatCard label="Cancelled" value={stats.cancelled} />
          </section>
          <p className="text-xs text-charcoal-500">
            “Awaiting processing” = paid + confirmed + preparing. Paid orders counts every order whose
            payment was verified by Razorpay, including completed ones.
          </p>

          {/* today's overview */}
          <section className="rounded-2xl bg-white p-4 shadow-card">
            <div className="flex items-baseline justify-between">
              <h2 className="font-display text-base font-bold text-charcoal-900">
                Today's orders
              </h2>
              <p className="text-xs text-charcoal-500">{istDateString()} (IST)</p>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-cream py-2">
                <p className="text-xs text-charcoal-500">Orders</p>
                <p className="font-display text-lg font-bold">{summary.count}</p>
              </div>
              <div className="rounded-xl bg-cream py-2">
                <p className="text-xs text-charcoal-500">Collected</p>
                <p className="font-display text-lg font-bold">{formatMoney(summary.paidRevenue)}</p>
              </div>
              <div className="rounded-xl bg-cream py-2">
                <p className="text-xs text-charcoal-500">Unpaid</p>
                <p className="font-display text-lg font-bold">{summary.pendingCount}</p>
              </div>
            </div>

            {today.length === 0 ? (
              <p className="py-6 text-center text-sm text-charcoal-500">
                No orders are scheduled for delivery today.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-charcoal-100">
                {today.map((o) => {
                  const chip = STATUS_CHIP[o.status]
                  return (
                    <li key={o.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-charcoal-900">
                          {o.order_number ?? '—'} · {o.customer_name}
                        </p>
                        <p className="truncate text-xs text-charcoal-500">
                          {o.slot_label ?? 'No slot'} · {chip.label}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-bold text-charcoal-900">{formatMoney(o.total)}</p>
                        <p className="mt-0.5">
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              chip.tone === 'green'
                                ? 'bg-green-100 text-green-800'
                                : chip.tone === 'red'
                                  ? 'bg-red-100 text-red-800'
                                  : chip.tone === 'amber'
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-charcoal-100 text-charcoal-700'
                            }`}
                          >
                            {o.payment_status === 'paid' ? 'PAID' : 'UNPAID'}
                          </span>
                        </p>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  )
}
