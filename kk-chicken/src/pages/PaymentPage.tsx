import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, Navigate } from 'react-router-dom'
import { formatMoney, formatWeight } from '@/lib/money'
import { isSupabaseConfigured } from '@/lib/supabaseClient'
import { checkPaymentStatus } from '@/lib/edgeFunctions'
import { whatsappChatUrl, callUrl, displayPhone } from '@/lib/supportLinks'
import type { OrderReceipt } from '@/types/domain'

/**
 * STEP 6 — PhonePe QR payment page (manual payment workflow).
 *
 * Shown immediately after the order is saved (create-order) and the owner's
 * Telegram bot has been notified. The customer scans the owner's real QR
 * (configured via VITE_OWNER_UPI_QR_URL; a clearly-labelled placeholder is
 * shown until the owner provides it) and pays the EXACT total.
 *
 * PAYMENT BOUNDARY (never violated here):
 *   - NOTHING on this page can mark an order paid. Clicking, scanning, or
 *     claiming payment has zero effect on order state.
 *   - The page only POLLS the read-only `payment-status` edge function. The
 *     state flips to paid exclusively through the owner's manual approval in
 *     the admin panel (admin-mark-paid) after verifying the real PhonePe
 *     credit — only then is this page allowed to reveal the Order ID and
 *     hand over to the success page.
 *
 * Support buttons are plain WhatsApp click-to-chat (wa.me) and tel: links
 * built from owner-configured env values — no invented numbers, no API.
 */

const POLL_INTERVAL_MS = 12_000

/** Mask the Order ID until approval: show only the last 4 characters. */
function maskOrderNumber(orderNumber: string): string {
  const tail = orderNumber.slice(-4)
  return `•••••${tail}`
}

export default function PaymentPage() {
  const location = useLocation()
  const navState = (location.state as {
    receipt?: OrderReceipt
    customerPhone?: string
    customerName?: string
    addressText?: string
  } | null) ?? {}
  const receipt = navState.receipt
  const navigate = useNavigate()

  const [now, setNow] = useState(0) // poll tick counter (forces refresh indicator)
  const [checkError, setCheckError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    if (!receipt || !isSupabaseConfigured) return
    const phone = navState.customerPhone ?? ''
    if (!phone) return

    const poll = async () => {
      setChecking(true)
      try {
        const { status, errorMessage } = await checkPaymentStatus(receipt.order_id, phone)
        if (status?.payment_status === 'paid' && status.order_number) {
          // Owner approved in the admin panel — ONLY NOW reveal the Order ID.
          stopPolling()
          navigate('/order-success', {
            state: {
              receipt: { ...receipt, payment_verified: true, order_number: status.order_number },
              customerName: navState.customerName,
              addressText: navState.addressText,
            },
            replace: true,
          })
          return
        }
        if (errorMessage && errorMessage !== 'order_not_found') {
          setCheckError('Status check failed — will retry automatically.')
        } else {
          setCheckError(null)
        }
        setNow((n) => n + 1)
      } finally {
        setChecking(false)
      }
    }

    const id = setInterval(poll, POLL_INTERVAL_MS)
    timer.current = id
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receipt?.order_id])

  const stopPolling = () => {
    if (timer.current) clearInterval(timer.current)
    timer.current = null
  }

  if (!receipt) {
    // direct URL without placing an order — nothing to pay for
    return <Navigate to="/" replace />
  }

  const qrUrl = (import.meta.env.VITE_OWNER_UPI_QR_URL as string | undefined)?.trim() ?? ''
  const { whatsapp, phone } = displayPhone()
  const waUrl = whatsappChatUrl(
    `Hello KK Chicken, I have paid ₹${receipt.total} for order ${maskOrderNumber(receipt.order_number)}.`,
  )
  const telUrl = callUrl()

  return (
    <main className="mx-auto max-w-2xl px-4 py-8 sm:py-10 flex flex-col gap-6">
      <header className="flex flex-col gap-1 text-center">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-charcoal-900">Payment</h1>
        <p className="text-sm text-charcoal-600">
          Scan the QR with PhonePe or any UPI app to pay the exact amount.
        </p>
      </header>

      {/* total payable */}
      <section className="bg-white rounded-2xl shadow-card p-4 sm:p-6 text-center">
        <p className="text-xs font-semibold uppercase tracking-wide text-charcoal-500">Total payable</p>
        <p className="font-display text-4xl font-bold text-charcoal-900 mt-1 tabular-nums">
          {formatMoney(receipt.total)}
        </p>
        <p className="text-xs text-charcoal-500 mt-2">
          {receipt.items.length} item(s) · {formatWeight(receipt.items.reduce((s, i) => s + i.weight_g, 0))} · incl.{' '}
          {formatMoney(receipt.delivery_fee)} delivery
        </p>
        <p className="text-xs text-charcoal-500 mt-1">
          Order ref: <span className="font-mono font-semibold text-charcoal-700">{maskOrderNumber(receipt.order_number)}</span>
          {' '}(full Order ID after verification)
        </p>
      </section>

      {/* QR area — owner's real QR via env, labelled placeholder until then */}
      <section className="bg-white rounded-2xl shadow-card p-4 sm:p-6 text-center flex flex-col items-center gap-3">
        {qrUrl ? (
          <img src={qrUrl} alt="Owner's PhonePe QR code" className="w-52 h-52 object-contain rounded-xl border border-charcoal-100" />
        ) : (
          <div className="w-52 h-52 rounded-xl border-2 border-dashed border-charcoal-200 bg-charcoal-50 flex flex-col items-center justify-center gap-2 text-charcoal-400">
            <span className="text-4xl">▦</span>
            <span className="text-xs font-bold uppercase tracking-wider">Your PhonePe QR code</span>
            <span className="text-[10px]">placeholder — owner configures VITE_OWNER_UPI_QR_URL</span>
          </div>
        )}
        <p className="text-sm text-charcoal-700">
          Scan the QR code using <span className="font-semibold">PhonePe or any UPI app</span> and
          complete the payment of <span className="font-semibold">{formatMoney(receipt.total)}</span>.
        </p>
        <ol className="text-xs text-charcoal-500 text-left list-decimal ml-5 flex flex-col gap-1">
          <li>Scan the QR above with PhonePe / GPay / Paytm / BHIM.</li>
          <li>Enter the exact amount {formatMoney(receipt.total)} and pay.</li>
          <li>We verify the payment manually in PhonePe — your Order ID appears only after verification.</li>
        </ol>
      </section>

      {/* pending verification status */}
      <section className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-center" role="status">
        <p className="font-display font-semibold text-amber-800 flex items-center justify-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-500 animate-pulse inline-block" />
          Payment Pending Verification
        </p>
        <p className="text-xs text-amber-700 mt-1">
          {isSupabaseConfigured
            ? `We check for your verification automatically every ~12s ${checking ? '· checking…' : ''}${now > 0 ? ` · checked ${now}×` : ''}`
            : 'Preview mode: connect the backend to enable automatic status checks.'}
        </p>
        {checkError && <p className="text-xs text-brand-600 mt-1">{checkError}</p>}
      </section>

      {/* owner notification confirmation */}
      <section className="rounded-xl bg-charcoal-50 border border-charcoal-200 p-3 text-xs text-charcoal-600">
        Your order is already saved
        {receipt.owner_notified === true
          ? ' and the complete details with your map location were sent to the store owner instantly — you do not need to send anything.'
          : '. The complete details with your map location are shared with the store owner — you do not need to send anything.'}
      </section>

      {/* support — plain click-to-chat / tel links, owner-configured numbers */}
      <section className="bg-white rounded-2xl shadow-card p-4 sm:p-6 flex flex-col gap-3">
        <p className="text-sm text-charcoal-700 text-center">
          For any order-related questions, contact KK Chicken on WhatsApp or call us.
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
            Support numbers are not configured yet — the owner sets VITE_SUPPORT_WHATSAPP /
            VITE_SUPPORT_PHONE in the site environment.
          </p>
        )}
      </section>

      <Link to="/" className="btn-secondary w-full text-center">
        Back to home
      </Link>
    </main>
  )
}
