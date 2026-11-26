import { Link, useLocation, Navigate } from 'react-router-dom'
import { formatMoney, formatWeight } from '@/lib/money'
import type { OrderReceipt } from '@/types/domain'

/**
 * M3+M4 order receipt.
 *
 * PAYMENT BOUNDARY: the "paid" state shown here reflects ONLY the server's
 * verdict — payment_verified is set exclusively after the verify-payment
 * edge function verified the Razorpay HMAC signature and atomically flipped
 * the order to paid. Nothing in this page claims payment success on its own.
 * WhatsApp confirmation is M5.
 */
export default function OrderSuccess() {
  const location = useLocation()
  const receipt = (location.state as { receipt?: OrderReceipt } | null)?.receipt

  if (!receipt) {
    // no receipt in navigation state — nothing to show
    return <Navigate to="/" replace />
  }

  const paid = receipt.payment_verified === true

  return (
    <main className="mx-auto max-w-2xl px-4 py-10 flex flex-col gap-6">
      <section className="bg-white rounded-2xl shadow-card p-6 sm:p-8 text-center flex flex-col gap-3">
        <div
          className={`mx-auto h-14 w-14 rounded-full flex items-center justify-center text-3xl ${
            paid ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'
          }`}
        >
          ✓
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-charcoal-900">
          {paid ? 'Order confirmed' : 'Order received'}
        </h1>
        <p className="text-sm text-charcoal-600">
          {paid
            ? 'Payment received and verified — your order is confirmed.'
            : 'Your order is saved and waiting for payment.'}
        </p>
        <p className="font-display font-bold text-charcoal-900 text-lg tabular-nums">
          {receipt.order_number}
        </p>
        {paid ? (
          <span className="mx-auto text-xs font-semibold px-3 py-1 rounded-full bg-green-100 text-green-800 w-fit">
            Payment verified{receipt.razorpay_payment_id ? ` · ${receipt.razorpay_payment_id}` : ''}
          </span>
        ) : (
          <span className="mx-auto text-xs font-semibold px-3 py-1 rounded-full bg-amber-100 text-amber-800 w-fit">
            Pending payment
          </span>
        )}
      </section>

      <section className="bg-white rounded-2xl shadow-card p-4 sm:p-6 flex flex-col gap-3">
        <h2 className="font-display font-semibold text-charcoal-900">Summary</h2>
        <div className="flex flex-col divide-y divide-charcoal-100">
          {receipt.items.map((item) => (
            <div key={`${item.product_name}-${item.weight_g}`} className="py-3 flex items-start justify-between gap-3">
              <div>
                <p className="font-display font-semibold text-charcoal-900 text-sm">{item.product_name}</p>
                <p className="text-xs text-charcoal-500">
                  {formatWeight(item.weight_g)} × {formatMoney(item.price_per_kg)}/kg
                </p>
              </div>
              <span className="font-display font-bold text-charcoal-900 text-sm tabular-nums">
                {formatMoney(item.line_total)}
              </span>
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-1.5 border-t border-charcoal-100 pt-3 text-sm">
          <div className="flex justify-between text-charcoal-600">
            <span>Subtotal</span>
            <span className="tabular-nums">{formatMoney(receipt.subtotal)}</span>
          </div>
          <div className="flex justify-between text-charcoal-600">
            <span>Delivery ({receipt.delivery_distance_km} km)</span>
            <span className="tabular-nums">{formatMoney(receipt.delivery_fee)}</span>
          </div>
          <div className="flex justify-between font-display font-bold text-charcoal-900 text-base pt-1">
            <span>Total payable</span>
            <span className="tabular-nums">{formatMoney(receipt.total)}</span>
          </div>
        </div>
        <div className="mt-1 flex flex-col gap-1 text-xs text-charcoal-500 border-t border-charcoal-100 pt-3">
          <span>
            Delivery date: <span className="font-semibold text-charcoal-700">{receipt.delivery_date}</span> · Slot:{' '}
            <span className="font-semibold text-charcoal-700">{receipt.slot_label}</span>
          </span>
        </div>
      </section>

      {paid ? (
        <div className="rounded-xl bg-green-50 border border-green-200 p-4 text-sm text-green-800">
          Your payment was verified by our server and this order is confirmed.
          Our team will now prepare it for delivery.
        </div>
      ) : (
        <div className="rounded-xl bg-charcoal-50 border border-charcoal-200 p-4 text-sm text-charcoal-600">
          Online payment is not enabled yet. Until then our team will contact
          you on your mobile number to confirm this order and arrange payment.
        </div>
      )}

      <Link to="/" className="btn-primary w-full">
        Back to shop
      </Link>
    </main>
  )
}
