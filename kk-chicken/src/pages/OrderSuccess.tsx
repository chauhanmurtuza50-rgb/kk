import { Link, useLocation, Navigate } from 'react-router-dom'
import { formatMoney, formatWeight } from '@/lib/money'
import { whatsappChatUrl, callUrl, displayPhone } from '@/lib/supportLinks'
import type { OrderReceipt } from '@/types/domain'

/**
 * STEP 8 — final order success page (manual PhonePe QR workflow).
 *
 * APPROVAL GATE: this page is reachable ONLY with a receipt whose
 * `payment_verified` flag is true — and that flag is set exclusively by the
 * payment page AFTER the read-only payment-status poll reports the owner's
 * manual admin approval (admin-mark-paid). Any direct visit without that
 * verified receipt is redirected home — a customer can NEVER see the
 * confirmed Order ID or this success screen before the owner has verified
 * the actual PhonePe payment.
 */
export default function OrderSuccess() {
  const location = useLocation()
  const navState = (location.state as {
    receipt?: OrderReceipt
    customerName?: string
    addressText?: string
  } | null) ?? {}
  const receipt = navState.receipt

  // Approval gate — no verified receipt, no success screen, no Order ID.
  if (!receipt || receipt.payment_verified !== true) {
    return <Navigate to="/" replace />
  }

  const { whatsapp, phone } = displayPhone()
  const waUrl = whatsappChatUrl(
    `Hello KK Chicken, I have a question about my order ${receipt.order_number}.`,
  )
  const telUrl = callUrl()

  return (
    <main className="mx-auto max-w-2xl px-4 py-10 sm:py-12 flex flex-col gap-6">
      {/* success hero */}
      <section className="bg-white rounded-2xl shadow-card p-6 sm:p-8 text-center flex flex-col gap-3">
        <div className="mx-auto h-16 w-16 rounded-full bg-green-100 text-green-700 flex items-center justify-center text-3xl">
          ✓
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-charcoal-900">
          Your Order Has Been Successfully Placed!
        </h1>
        <p className="text-sm text-charcoal-600">
          Payment has been received and is successful.
        </p>
        <div className="mt-2 flex flex-col items-center gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-charcoal-500">
            Your Order ID
          </p>
          <p className="font-display font-bold text-charcoal-900 text-2xl tabular-nums">
            {receipt.order_number}
          </p>
          <span className="text-xs font-semibold px-3 py-1 rounded-full bg-green-100 text-green-800 w-fit">
            Payment verified · manual owner confirmation in PhonePe
          </span>
        </div>
      </section>

      {/* amount + items + address */}
      <section className="bg-white rounded-2xl shadow-card p-4 sm:p-6 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display font-semibold text-charcoal-900">Order details</h2>
          <span className="font-display font-bold text-charcoal-900 text-lg tabular-nums">
            {formatMoney(receipt.total)} paid
          </span>
        </div>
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
            <span>Total paid</span>
            <span className="tabular-nums">{formatMoney(receipt.total)}</span>
          </div>
        </div>
        <div className="mt-1 flex flex-col gap-1 text-xs text-charcoal-500 border-t border-charcoal-100 pt-3">
          <span>
            Payment confirmation: <span className="font-semibold text-green-700">PAID &amp; verified</span> ·
            PhonePe UPI
          </span>
          {navState.customerName && (
            <span>
              Delivering to: <span className="font-semibold text-charcoal-700">{navState.customerName}</span>
            </span>
          )}
          {navState.addressText && (
            <span className="font-semibold text-charcoal-700">{navState.addressText}</span>
          )}
          <span>
            Delivery date: <span className="font-semibold text-charcoal-700">{receipt.delivery_date}</span> · Slot:{' '}
            <span className="font-semibold text-charcoal-700">{receipt.slot_label}</span>
          </span>
        </div>
      </section>

      {/* delivery instructions */}
      <div className="rounded-xl bg-charcoal-50 border border-charcoal-200 p-4 text-sm text-charcoal-600">
        Our team will now prepare your fresh order and deliver it in your
        selected slot. Keep your Order ID ({receipt.order_number}) handy — quote
        it whenever you contact us.
      </div>

      {/* support — plain WhatsApp click-to-chat + tel links (owner-configured) */}
      <section className="bg-white rounded-2xl shadow-card p-4 sm:p-6 flex flex-col gap-3">
        <p className="text-sm text-charcoal-700 text-center">
          For any questions regarding your order or delivery, please contact KK
          Chicken on WhatsApp or call us.
        </p>
        {(waUrl || telUrl) && (
          <div className="flex gap-3">
            {waUrl && (
              <a href={waUrl} target="_blank" rel="noreferrer" className="btn-primary flex-1 text-center">
                WhatsApp Us
              </a>
            )}
            {telUrl && (
              <a href={telUrl} className="btn-secondary flex-1 text-center">
                Call Now
              </a>
            )}
          </div>
        )}
        {(whatsapp || phone) && (
          <p className="text-xs text-charcoal-500 text-center tabular-nums">
            {whatsapp && <>WhatsApp: {whatsapp}</>}
            {whatsapp && phone && ' · '}
            {phone && <>Call: {phone}</>}
          </p>
        )}
        {!waUrl && !telUrl && (
          <p className="text-xs text-charcoal-500 text-center">
            Support numbers are not configured yet — the owner sets
            VITE_SUPPORT_WHATSAPP / VITE_SUPPORT_PHONE in the site environment.
          </p>
        )}
      </section>

      <Link to="/" className="btn-primary w-full text-center">
        Continue shopping
      </Link>
    </main>
  )
}
