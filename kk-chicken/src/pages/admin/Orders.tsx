/**
 * Order management (M6 §5): view incoming orders with filters + pagination,
 * open full details (customer contact/delivery info, items with weights and
 * amounts, payment status + Razorpay reference), and move orders through
 * VALID fulfilment transitions only.
 *
 * SECURITY: an order can never be marked paid by an admin action — 'paid' is
 * not a legal admin target (adminLogic rejects it before any DB call), it is
 * never offered as a button here, and payment_status / Razorpay columns are
 * never written. Status updates are confirmed and applied as conditional
 * updates that fail safely on concurrent changes.
 */

import { useCallback, useEffect, useState } from 'react'
import {
  fetchAdminOrderDetail,
  fetchAdminOrders,
  ORDER_STATUS_TRANSITIONS,
  updateOrderStatus,
} from '@/lib/adminData'
import { formatMoney, formatWeight } from '@/lib/money'
import { Banner, ConfirmDialog, Spinner } from '@/components/admin/Feedback'
import type { AdminOrderDetail, AdminOrderRow, OrderStatus } from '@/types/domain'

const STATUS_LABELS: Record<OrderStatus, string> = {
  pending_payment: 'Pending payment',
  paid: 'Paid',
  confirmed: 'Confirmed',
  preparing: 'Preparing',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
}

const STATUS_CHIP_CLASS: Record<OrderStatus, string> = {
  pending_payment: 'bg-amber-100 text-amber-900',
  paid: 'bg-green-100 text-green-800',
  confirmed: 'bg-green-100 text-green-800',
  preparing: 'bg-green-100 text-green-800',
  out_for_delivery: 'bg-green-100 text-green-800',
  delivered: 'bg-charcoal-100 text-charcoal-700',
  cancelled: 'bg-red-100 text-red-800',
}

const STATUS_FILTERS: { value: string; label: string }[] = [
  { value: '', label: 'All statuses' },
  { value: 'pending_payment', label: 'Pending payment' },
  { value: 'paid', label: 'Paid' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'preparing', label: 'Preparing' },
  { value: 'out_for_delivery', label: 'Out for delivery' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
]

function formatIstDateTime(iso: string): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(iso))
}

function StatusChip({ status }: { status: OrderStatus }) {
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_CHIP_CLASS[status]}`}
    >
      {STATUS_LABELS[status]}
    </span>
  )
}

function PaymentChip({ paid }: { paid: boolean }) {
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
        paid ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-900'
      }`}
    >
      {paid ? 'Payment verified' : 'Unpaid'}
    </span>
  )
}

export default function Orders() {
  const [rows, setRows] = useState<AdminOrderRow[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [page, setPage] = useState(0)
  const [statusFilter, setStatusFilter] = useState('')
  const [dateFilter, setDateFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [listError, setListError] = useState<string | null>(null)

  const [detail, setDetail] = useState<AdminOrderDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

  const [confirmTarget, setConfirmTarget] = useState<{ to: OrderStatus; label: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionNotice, setActionNotice] = useState<string | null>(null)

  const load = useCallback(
    async (nextPage: number, append: boolean) => {
      setLoading(true)
      setListError(null)
      const res = await fetchAdminOrders(
        {
          status: (statusFilter || undefined) as OrderStatus | undefined,
          deliveryDate: dateFilter || undefined,
        },
        nextPage,
      )
      if (res.ok) {
        setRows((prev) => (append ? [...prev, ...res.data.rows] : res.data.rows))
        setHasMore(res.data.hasMore)
        setPage(nextPage)
      } else {
        setListError(res.error)
      }
      setLoading(false)
    },
    [statusFilter, dateFilter],
  )

  useEffect(() => {
    void load(0, false)
  }, [load])

  async function openDetail(orderId: string) {
    setDetailLoading(true)
    setDetailError(null)
    setActionError(null)
    setActionNotice(null)
    const res = await fetchAdminOrderDetail(orderId)
    if (res.ok) setDetail(res.data)
    else setDetailError(res.error)
    setDetailLoading(false)
  }

  function closeDetail() {
    setDetail(null)
    // list row may be stale after a status change — refresh current page
    void load(page, false)
  }

  function applyTransition() {
    if (!detail || !confirmTarget) return
    setBusy(true)
    setActionError(null)
    void updateOrderStatus(detail.id, confirmTarget.to).then((res) => {
      setBusy(false)
      setConfirmTarget(null)
      if (res.ok) {
        setDetail({ ...detail, status: res.order.status })
        setActionNotice(`Order status updated to “${STATUS_LABELS[res.order.status]}”.`)
      } else {
        setActionError(res.error + (res.conflict ? ' Reload the order to see its current status.' : ''))
      }
    })
  }

  const allowedTargets: OrderStatus[] = detail ? ORDER_STATUS_TRANSITIONS[detail.status] : []

  return (
    <div className="space-y-5">
      <h1 className="font-display text-xl font-bold text-charcoal-900">Orders</h1>

      {/* filters */}
      <div className="flex gap-2">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="min-h-[44px] flex-1 rounded-xl border border-charcoal-200 bg-white px-3 text-sm text-charcoal-900"
          aria-label="Filter by status"
        >
          {STATUS_FILTERS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="min-h-[44px] flex-1 rounded-xl border border-charcoal-200 bg-white px-3 text-sm text-charcoal-900"
          aria-label="Filter by delivery date"
        />
      </div>

      {listError && (
        <Banner kind="error">
          {listError}{' '}
          <button type="button" className="ml-1 underline" onClick={() => void load(0, false)}>
            Retry
          </button>
        </Banner>
      )}

      {loading && !rows.length && <Spinner label="Loading orders…" />}

      {!loading && rows.length === 0 && !listError && (
        <p className="rounded-2xl bg-white p-6 text-center text-sm text-charcoal-500 shadow-card">
          No orders match these filters.
        </p>
      )}

      {/* list */}
      <ul className="space-y-3">
        {rows.map((o) => (
          <li key={o.id}>
            <button
              type="button"
              onClick={() => void openDetail(o.id)}
              className="w-full rounded-2xl bg-white p-4 text-left shadow-card active:bg-cream"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-display text-sm font-bold text-charcoal-900">
                  {o.order_number ?? 'Unnumbered'}
                </p>
                <StatusChip status={o.status} />
              </div>
              <p className="mt-1 text-sm text-charcoal-700">
                {o.customer_name} · {o.customer_phone}
              </p>
              <p className="mt-0.5 text-xs text-charcoal-500">
                {o.delivery_date} · placed {formatIstDateTime(o.created_at)}
              </p>
              <div className="mt-2 flex items-center justify-between">
                <PaymentChip paid={o.payment_status === 'paid'} />
                <p className="font-display text-base font-bold text-charcoal-900">
                  {formatMoney(o.total)}
                </p>
              </div>
            </button>
          </li>
        ))}
      </ul>

      {hasMore && !loading && (
        <button type="button" className="btn-secondary w-full" onClick={() => void load(page + 1, true)}>
          Load more
        </button>
      )}

      {/* detail overlay */}
      {detailLoading && <Spinner label="Loading order…" />}
      {detailError && !detailLoading && <Banner kind="error">{detailError}</Banner>}

      {detail && !detailLoading && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-charcoal-950/40 px-3 py-6">
          <div className="mx-auto max-w-lg rounded-2xl bg-cream p-4 shadow-card">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-charcoal-900">
                  {detail.order_number ?? 'Unnumbered order'}
                </h2>
                <p className="text-xs text-charcoal-500">
                  Placed {formatIstDateTime(detail.created_at)}
                </p>
              </div>
              <button
                type="button"
                className="btn-secondary !min-h-[36px] !px-3 text-sm"
                onClick={closeDetail}
              >
                Close
              </button>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <StatusChip status={detail.status} />
              <PaymentChip paid={detail.payment_status === 'paid'} />
            </div>

            {actionNotice && <div className="mt-3"><Banner kind="success">{actionNotice}</Banner></div>}
            {actionError && <div className="mt-3"><Banner kind="error">{actionError}</Banner></div>}

            {/* customer + delivery */}
            <section className="mt-4 rounded-2xl bg-white p-4 shadow-card">
              <h3 className="font-display text-sm font-bold text-charcoal-900">Customer & delivery</h3>
              <dl className="mt-2 space-y-1.5 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-charcoal-500">Name</dt>
                  <dd className="text-right font-medium text-charcoal-900">{detail.customer_name}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-charcoal-500">Phone</dt>
                  <dd className="text-right font-medium text-charcoal-900">
                    <a href={`tel:+91${detail.customer_phone}`} className="underline">
                      {detail.customer_phone}
                    </a>
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-charcoal-500">Address</dt>
                  <dd className="max-w-[60%] text-right font-medium text-charcoal-900">
                    {detail.delivery_address}
                    {detail.pincode ? `, ${detail.pincode}` : ''}
                  </dd>
                </div>
                {detail.instructions && (
                  <div className="flex justify-between gap-3">
                    <dt className="text-charcoal-500">Instructions</dt>
                    <dd className="max-w-[60%] text-right font-medium text-charcoal-900">
                      {detail.instructions}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <dt className="text-charcoal-500">Delivery</dt>
                  <dd className="text-right font-medium text-charcoal-900">
                    {detail.delivery_date}
                    {detail.slot ? ` · ${detail.slot.label}` : ''}
                  </dd>
                </div>
              </dl>
            </section>

            {/* items */}
            <section className="mt-3 rounded-2xl bg-white p-4 shadow-card">
              <h3 className="font-display text-sm font-bold text-charcoal-900">Items</h3>
              <ul className="mt-2 divide-y divide-charcoal-100">
                {detail.items.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <div>
                      <p className="font-medium text-charcoal-900">{item.product_name}</p>
                      <p className="text-xs text-charcoal-500">
                        {formatWeight(item.weight_g)} · {formatMoney(item.price_per_kg)}/kg
                      </p>
                    </div>
                    <p className="font-semibold text-charcoal-900">{formatMoney(item.line_total)}</p>
                  </li>
                ))}
              </ul>
              <dl className="mt-2 space-y-1 border-t border-charcoal-100 pt-2 text-sm">
                <div className="flex justify-between">
                  <dt className="text-charcoal-500">Subtotal</dt>
                  <dd className="font-medium">{formatMoney(detail.subtotal)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-charcoal-500">Delivery fee</dt>
                  <dd className="font-medium">{formatMoney(detail.delivery_fee)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="font-display font-bold text-charcoal-900">Total</dt>
                  <dd className="font-display font-bold text-charcoal-900">{formatMoney(detail.total)}</dd>
                </div>
              </dl>
            </section>

            {/* payment reference */}
            <section className="mt-3 rounded-2xl bg-white p-4 shadow-card">
              <h3 className="font-display text-sm font-bold text-charcoal-900">Payment (Razorpay)</h3>
              <dl className="mt-2 space-y-1.5 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-charcoal-500">Razorpay order</dt>
                  <dd className="max-w-[60%] break-all text-right font-medium text-charcoal-900">
                    {detail.razorpay_order_id ?? '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-charcoal-500">Payment id</dt>
                  <dd className="max-w-[60%] break-all text-right font-medium text-charcoal-900">
                    {detail.razorpay_payment_id ?? '—'}
                  </dd>
                </div>
              </dl>
              {detail.payments.length > 0 && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-xs font-semibold text-brand-600">
                    Payment audit trail ({detail.payments.length})
                  </summary>
                  <ul className="mt-2 space-y-2">
                    {detail.payments.map((p) => (
                      <li key={p.id} className="rounded-xl bg-cream p-2.5 text-xs text-charcoal-600">
                        <p className="font-semibold text-charcoal-800">
                          {p.status ?? 'unknown'} {p.method ? `· ${p.method}` : ''}
                        </p>
                        <p className="break-all">{p.razorpay_payment_id ?? p.razorpay_order_id ?? '—'}</p>
                        <p>
                          {p.amount != null ? formatMoney(p.amount) : ''}
                          {p.error_description ? ` · ${p.error_description}` : ''}
                        </p>
                        <p className="text-charcoal-400">{formatIstDateTime(p.created_at)}</p>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>

            {/* fulfilment transitions — valid targets only, confirmed first */}
            <section className="mt-3 rounded-2xl bg-white p-4 shadow-card">
              <h3 className="font-display text-sm font-bold text-charcoal-900">Update status</h3>
              {allowedTargets.length === 0 ? (
                <p className="mt-2 text-sm text-charcoal-500">
                  This order is in a final state ({STATUS_LABELS[detail.status]}) — no further
                  status changes are possible.
                </p>
              ) : (
                <>
                  <p className="mt-1 text-xs text-charcoal-500">
                    Payment status is managed by Razorpay verification and can never be changed here.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {allowedTargets.map((target) => (
                      <button
                        key={target}
                        type="button"
                        className={target === 'cancelled' ? 'btn-secondary' : 'btn-primary'}
                        onClick={() => setConfirmTarget({ to: target, label: STATUS_LABELS[target] })}
                      >
                        Mark {STATUS_LABELS[target].toLowerCase()}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </section>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmTarget !== null}
        title="Confirm status change"
        body={
          confirmTarget ? (
            <p>
              Move <span className="font-semibold">{detail?.order_number}</span> to{' '}
              <span className="font-semibold">{confirmTarget.label}</span>?
              {confirmTarget.to === 'cancelled' && detail?.payment_status === 'paid'
                ? ' The customer has already paid — arrange a refund separately. Payment status is not changed here.'
                : ''}
            </p>
          ) : null
        }
        confirmLabel={confirmTarget ? `Mark ${confirmTarget.label.toLowerCase()}` : 'Confirm'}
        destructive={confirmTarget?.to === 'cancelled'}
        busy={busy}
        onConfirm={applyTransition}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  )
}
