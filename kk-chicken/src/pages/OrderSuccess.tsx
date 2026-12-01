import { Link, useLocation, Navigate } from 'react-router-dom'
import { formatMoney, formatWeight } from '@/lib/money'
import { whatsappChatUrl, callUrl, displayPhone } from '@/lib/supportLinks'
import type { OrderReceipt } from '@/types/domain'

/**
 * STEP 8 — final order success page (manual PhonePe QR workflow).
 * Restyled to the APPROVED mockup design (06-order-success.html): check-ring
 * hero with confetti, gradient-topped Order ID card, totals card, WhatsApp /
 * Call support row.
 *
 * APPROVAL GATE — UNCHANGED: this page is reachable ONLY with a receipt whose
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
    <main className="mx-auto max-w-[480px] px-[18px] py-6 flex flex-col gap-5">
      {/* success hero — approved check ring with confetti */}
      <section className="relative pt-8 pb-2 text-center">
        <span className="absolute h-2.5 w-2.5 rounded-full bg-[#F2B33D] left-16 top-10" aria-hidden="true" />
        <span className="absolute h-[7px] w-[7px] rounded-full bg-kk-red left-24 top-24 opacity-55" aria-hidden="true" />
        <span className="absolute h-2 w-2 rounded-full bg-[#7ED9A4] right-[70px] top-11" aria-hidden="true" />
        <span className="absolute h-1.5 w-1.5 rounded-full bg-kk-red right-24 top-[88px] opacity-45" aria-hidden="true" />
        <span className="absolute h-1.5 w-1.5 rounded-full bg-[#F2B33D] right-[130px] top-[110px] opacity-70" aria-hidden="true" />

        <div className="relative mx-auto h-[108px] w-[108px] rounded-full bg-[radial-gradient(circle_at_32%_28%,#7ED9A4,#1FA855_70%)] flex items-center justify-center shadow-[0_16px_36px_rgba(31,168,85,0.35)]">
          <span className="absolute -inset-[13px] rounded-full border-2 border-dashed border-[#BFE8CF]" aria-hidden="true" />
          <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="4.5 12.5 9.5 17.5 19.5 7" />
          </svg>
          <svg className="absolute -left-5 top-2" width="16" height="16" viewBox="0 0 24 24" fill="#F2B33D" aria-hidden="true">
            <path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8z" />
          </svg>
          <svg className="absolute -right-[22px] top-6" width="12" height="12" viewBox="0 0 24 24" fill="#F2B33D" aria-hidden="true">
            <path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8z" />
          </svg>
        </div>
        <h1 className="font-display font-extrabold text-[20px] mt-6 leading-[1.3] text-kk-ink px-6">
          Your Order Has Been
          <br />
          Successfully Placed!
        </h1>
        <p className="text-[13px] text-kk-muted mt-2.5 px-8 leading-[1.55]">
          Payment has been received and is successful.
          <br />
          Your fresh chicken is being prepared for delivery.
        </p>
      </section>

      {/* Order ID card — approved gradient-top card */}
      <section className="relative overflow-hidden bg-white border-[1.5px] border-kk-line rounded-kk-lg p-4 text-center shadow-kk">
        <span className="absolute top-0 left-0 right-0 h-1 bg-kk-grad" aria-hidden="true" />
        <p className="text-[10px] tracking-[0.2em] text-kk-muted font-bold uppercase">
          Your Order ID
        </p>
        <p className="font-display font-extrabold text-2xl text-kk-red mt-1.5 tracking-[0.04em] tabular-nums">
          {receipt.order_number}
        </p>
        <span className="inline-flex items-center gap-1.5 mt-2.5 bg-[#E8F7EE] text-kk-green-deep text-[10.5px] font-bold px-3 py-1.5 rounded-full">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="#1FA855" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
          </svg>
          Payment verified by KK Chicken · PhonePe
        </span>
      </section>

      {/* amount + items + address card */}
      <section className="bg-white border-[1.5px] border-kk-line rounded-kk-lg shadow-kk-sm p-4 flex flex-col gap-3">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[10px] tracking-[0.16em] text-kk-muted font-bold uppercase">Total paid</p>
            <p className="font-display font-extrabold text-[22px] text-kk-red-deep mt-0.5 tabular-nums">
              {formatMoney(receipt.total)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-[10px] tracking-[0.16em] text-kk-muted font-bold uppercase">Payment mode</p>
            <p className="text-[13px] font-bold mt-1 inline-flex gap-1.5 items-center justify-end">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="#5B2D91" aria-hidden="true">
                <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.9 6.4c-.4 1-1.6 1.4-2.5 1l-1.4-.6-1.4.6c-1 .5-2.2 0-2.5-1-.3-.9.2-1.9 1.1-2.2l2.8-1 2.8 1c.9.3 1.4 1.3 1.1 2.2zM7.5 12.5h9v2h-9z" />
              </svg>
              PhonePe · UPI
            </p>
            <p className="text-[10px] text-kk-muted font-semibold mt-0.5">
              Verified manually by the owner in PhonePe
            </p>
          </div>
        </div>
        <div className="h-px bg-kk-line" aria-hidden="true" />
        <div className="flex flex-col divide-y divide-kk-line">
          {receipt.items.map((item) => (
            <div key={`${item.product_name}-${item.weight_g}`} className="py-2.5 flex items-start justify-between gap-3">
              <div>
                <p className="font-display font-semibold text-kk-ink text-[13px]">{item.product_name}</p>
                <p className="text-[11px] text-kk-muted">
                  {formatWeight(item.weight_g)} × {formatMoney(item.price_per_kg)}/kg
                </p>
              </div>
              <span className="font-display font-bold text-kk-ink text-sm tabular-nums">
                {formatMoney(item.line_total)}
              </span>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between text-[11.5px] font-semibold text-kk-ink-2">
          <span>
            Delivery{receipt.delivery_area_name ? ` (${receipt.delivery_area_name})` : ''} ·{' '}
            {formatMoney(receipt.delivery_fee)}
          </span>
          <span className="text-kk-green-deep font-extrabold">
            {formatMoney(receipt.subtotal)} + fees
          </span>
        </div>
        <div className="border-t border-kk-line pt-3 flex flex-col gap-1 text-[11px] text-kk-muted font-semibold">
          {navState.customerName && (
            <span>
              Delivering to: <b className="text-kk-ink-2">{navState.customerName}</b>
            </span>
          )}
          {navState.addressText && (
            <span className="font-semibold text-kk-ink-2">{navState.addressText}</span>
          )}
          <span>
            Delivery date: <b className="text-kk-ink-2">{receipt.delivery_date}</b> · Slot:{' '}
            <b className="text-kk-ink-2">{receipt.slot_label}</b>
          </span>
        </div>
      </section>

      {/* support — plain WhatsApp click-to-chat + tel links (owner-configured) */}
      <section className="bg-white border-[1.5px] border-kk-line rounded-kk-lg shadow-kk-sm p-4 flex flex-col gap-3">
        {(waUrl || telUrl) && (
          <div className="flex items-center gap-3 bg-kk-pink-soft border-[1.5px] border-kk-pink rounded-kk-md px-3.5 py-3">
            <span className="h-10 w-10 rounded-full bg-kk-grad-green flex items-center justify-center shrink-0" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="#fff">
                <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5.1-1.3A10 10 0 1 0 12 2zm5.4 14.1c-.2.6-1.3 1.2-1.8 1.3-.5 0-1 .2-3.4-.7-2.9-1.2-4.7-4-4.9-4.2-.1-.2-1.1-1.5-1.1-2.8s.7-2 .9-2.2c.3-.3.6-.4.8-.4h.6c.2 0 .4-.1.7.5l1 2.3c.1.2.1.4 0 .6l-.4.6-.5.5c-.2.2-.3.4-.1.7.2.3.8 1.3 1.7 2.1 1.2 1 2.2 1.4 2.5 1.5.3.2.5.1.7-.1l1-1.2c.2-.3.4-.2.7-.1l2.1 1c.3.2.5.3.6.5 0 .1 0 .8-.1 1.3z" />
              </svg>
            </span>
            <div className="flex-1 min-w-0">
              <b className="font-display text-[14px] text-kk-ink tabular-nums truncate block">
                {whatsapp ?? phone}
              </b>
              <small className="block text-[10px] text-kk-muted font-semibold mt-0.5">
                Customer support · WhatsApp &amp; Call
              </small>
            </div>
          </div>
        )}
        <div className="flex gap-3">
          {waUrl && (
            <a href={waUrl} target="_blank" rel="noreferrer" className="btn-wa flex-1">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="#fff" aria-hidden="true">
                <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5.1-1.3A10 10 0 1 0 12 2zm5.4 14.1c-.2.6-1.3 1.2-1.8 1.3-.5 0-1 .2-3.4-.7-2.9-1.2-4.7-4-4.9-4.2-.1-.2-1.1-1.5-1.1-2.8s.7-2 .9-2.2c.3-.3.6-.4.8-.4h.6c.2 0 .4-.1.7.5l1 2.3c.1.2.1.4 0 .6l-.4.6-.5.5c-.2.2-.3.4-.1.7.2.3.8 1.3 1.7 2.1 1.2 1 2.2 1.4 2.5 1.5.3.2.5.1.7-.1l1-1.2c.2-.3.4-.2.7-.1l2.1 1c.3.2.5.3.6.5 0 .1 0 .8-.1 1.3z" />
              </svg>
              WhatsApp Us
            </a>
          )}
          {telUrl && (
            <a href={telUrl} className="btn-outline flex-1">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3-8.7A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.13.96.36 1.9.7 2.8a2 2 0 0 1-.45 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.45c.9.34 1.84.57 2.8.7A2 2 0 0 1 22 16.9z" />
              </svg>
              Call Now
            </a>
          )}
        </div>
        {!waUrl && !telUrl && (
          <p className="text-xs text-kk-muted text-center">
            Support numbers are not configured yet — the owner sets
            VITE_SUPPORT_WHATSAPP / VITE_SUPPORT_PHONE in the site environment.
          </p>
        )}
      </section>

      {/* note card */}
      <div className="flex gap-2.5 bg-kk-pink-soft border-[1.5px] border-kk-pink rounded-kk-md p-3.5">
        <svg
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#C21E3C"
          strokeWidth="2"
          strokeLinecap="round"
          className="shrink-0 mt-0.5"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
        <p className="text-[11px] text-kk-ink-2 leading-[1.55]">
          Our team will now prepare your fresh order and deliver it in your selected slot. For
          any questions regarding your <b className="text-kk-red-deep">order or delivery</b>,
          contact KK Chicken on <b className="text-kk-red-deep">WhatsApp</b> or{' '}
          <b className="text-kk-red-deep">call us</b>. Keep your Order ID (
          {receipt.order_number}) handy — it helps us find your order instantly.
        </p>
      </div>

      <Link to="/" className="btn-primary w-full">
        Continue Shopping
      </Link>
      <Link
        to="/track-order"
        className="text-center text-[12px] font-bold text-kk-red -mt-2"
      >
        Track My Order →
      </Link>
    </main>
  )
}
