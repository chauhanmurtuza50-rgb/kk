import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, Navigate } from 'react-router-dom'
import { formatMoney, formatWeight } from '@/lib/money'
import { isSupabaseConfigured } from '@/lib/supabaseClient'
import { checkPaymentStatus } from '@/lib/edgeFunctions'
import { whatsappChatUrl, callUrl, displayPhone } from '@/lib/supportLinks'
import type { OrderReceipt } from '@/types/domain'

/**
 * STEP 6 — PhonePe QR payment page (manual payment workflow).
 * Restyled to the APPROVED mockup design (05-payment-qr.html): gradient
 * total card, dashed QR frame, numbered steps, amber pending pill,
 * WhatsApp/Call buttons.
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

  // Owner's real PhonePe QR: VITE_OWNER_UPI_QR_URL overrides when set;
  // otherwise the ORIGINAL owner-provided QR shipped with the site at
  // public/images/owner-upi-qr.jpg (served from the same domain) is used.
  const qrUrl =
    (import.meta.env.VITE_OWNER_UPI_QR_URL as string | undefined)?.trim() ||
    '/images/owner-upi-qr.jpg'
  const { whatsapp, phone } = displayPhone()
  const waUrl = whatsappChatUrl(
    `Hello KK Chicken, I have paid ₹${receipt.total} for order ${maskOrderNumber(receipt.order_number)}.`,
  )
  const telUrl = callUrl()
  const totalWeight = receipt.items.reduce((s, i) => s + i.weight_g, 0)

  return (
    <main className="mx-auto max-w-[480px] px-[18px] py-5 flex flex-col gap-4">
      {/* total payable — approved gradient card */}
      <section
        className="rounded-kk-lg bg-kk-grad text-white shadow-kk-banner p-4 flex items-center justify-between"
        aria-label="Total payable"
      >
        <div>
          <p className="text-[10px] tracking-[0.18em] font-bold uppercase opacity-85">Total payable</p>
          <p className="font-display font-extrabold text-[30px] mt-1 tabular-nums">
            {formatMoney(receipt.total)}
          </p>
          <p className="text-[10px] opacity-90 font-semibold mt-0.5">
            {receipt.items.length} item(s) · {formatWeight(totalWeight)} · incl.{' '}
            {formatMoney(receipt.delivery_fee)} delivery
          </p>
          <p className="text-[10px] opacity-90 font-semibold mt-0.5">
            Order ref:{' '}
            <span className="font-mono font-bold">{maskOrderNumber(receipt.order_number)}</span>{' '}
            (full Order ID after verification)
          </p>
        </div>
        <div className="text-center bg-white/10 border border-dashed border-white/50 rounded-[14px] px-3 py-2.5 whitespace-nowrap">
          <p className="font-display font-extrabold text-[13px]">PhonePe</p>
          <p className="text-[9px] font-semibold opacity-90 tracking-[0.1em]">UPI · GPay · Paytm</p>
        </div>
      </section>

      {/* QR area — owner's real QR via env, labelled placeholder until then */}
      <section className="rounded-kk-lg bg-white border-2 border-dashed border-[#E7B9C2] p-[18px] text-center shadow-kk-sm">
        {qrUrl ? (
          <img
            src={qrUrl}
            alt="Owner's PhonePe QR code"
            className="w-[196px] h-[196px] mx-auto object-contain rounded-[14px] border border-kk-line bg-white p-2.5"
          />
        ) : (
          <div className="w-[196px] h-[196px] mx-auto rounded-[14px] bg-white border border-kk-line p-3 flex flex-col items-center justify-center gap-2 text-kk-muted">
            <svg width="120" height="120" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true">
              <rect x="3" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="3" width="7" height="7" rx="1" />
              <rect x="3" y="14" width="7" height="7" rx="1" />
              <path d="M14 14h3v3h-3zM18 18h3v3h-3z" />
            </svg>
            <span className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-kk-red">
              Your PhonePe QR code
            </span>
            <span className="text-[10px] leading-snug">
              placeholder — the owner configures VITE_OWNER_UPI_QR_URL
            </span>
          </div>
        )}
        <p className="mt-3 text-[10px] tracking-[0.22em] font-extrabold text-kk-red uppercase">
          Scan to pay {formatMoney(receipt.total)}
        </p>
        <p className="mt-1 text-[11px] text-kk-muted font-semibold">
          PhonePe or any UPI app (Google&nbsp;Pay, Paytm, BHIM)
        </p>
      </section>

      {/* how to pay — approved numbered steps card */}
      <section className="bg-white border-[1.5px] border-kk-line rounded-kk-lg shadow-kk-sm p-4 flex flex-col gap-3">
        <div className="flex gap-2.5 items-start">
          <span className="h-[22px] w-[22px] rounded-full bg-kk-pink-soft border-[1.5px] border-kk-pink text-kk-red-deep text-[11px] font-extrabold flex items-center justify-center shrink-0 font-display">
            1
          </span>
          <p className="text-[12px] text-kk-ink-2 leading-[1.5]">
            <b className="text-kk-ink">Scan the QR</b> above using PhonePe or any UPI app on your phone.
          </p>
        </div>
        <div className="flex gap-2.5 items-start">
          <span className="h-[22px] w-[22px] rounded-full bg-kk-pink-soft border-[1.5px] border-kk-pink text-kk-red-deep text-[11px] font-extrabold flex items-center justify-center shrink-0 font-display">
            2
          </span>
          <p className="text-[12px] text-kk-ink-2 leading-[1.5]">
            Enter the <b className="text-kk-ink">exact amount {formatMoney(receipt.total)}</b> and complete the payment.
          </p>
        </div>
        <div className="flex gap-2.5 items-start">
          <span className="h-[22px] w-[22px] rounded-full bg-kk-pink-soft border-[1.5px] border-kk-pink text-kk-red-deep text-[11px] font-extrabold flex items-center justify-center shrink-0 font-display">
            3
          </span>
          <p className="text-[12px] text-kk-ink-2 leading-[1.5]">
            Payment is <b className="text-kk-ink">verified manually by KK Chicken in PhonePe</b> — your Order ID will be generated only after verification.
          </p>
        </div>
      </section>

      {/* pending verification status — approved amber pill */}
      <div className="flex justify-center" role="status">
        <span className="inline-flex items-center gap-2 bg-[#FFF4E2] border-[1.5px] border-[#F5D9A8] text-[#9A6203] font-bold text-[13px] px-4 py-2.5 rounded-full">
          <span className="h-2.5 w-2.5 rounded-full bg-kk-amber animate-pulse inline-block" aria-hidden="true" />
          Payment Pending Verification
        </span>
      </div>
      <p className="text-[10.5px] text-kk-muted text-center -mt-2 font-medium">
        {isSupabaseConfigured
          ? `We check for your verification automatically every ~12s ${checking ? '· checking…' : ''}${now > 0 ? ` · checked ${now}×` : ''}`
          : 'Preview mode: connect the backend to enable automatic status checks.'}
      </p>
      {checkError && (
        <p className="text-xs text-kk-red font-semibold text-center -mt-2">{checkError}</p>
      )}

      {/* owner notification confirmation — approved note card */}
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
          <b className="text-kk-red-deep">Your order is already saved.</b>{' '}
          {receipt.owner_notified === true
            ? 'Full details and your location have been automatically sent to the store owner — you don\u2019t need to send them again. '
            : 'The complete details with your location are shared with the store owner — you do not need to send anything. '}
          Your <b className="text-kk-red-deep">Order ID is shown only after the owner verifies your payment</b> in
          PhonePe. For any order-related questions, contact KK Chicken on WhatsApp or call us.
        </p>
      </div>

      {/* support — plain click-to-chat / tel links, owner-configured numbers */}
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
                KK Chicken · WhatsApp &amp; Call support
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
            Support numbers are not configured yet — the owner sets VITE_SUPPORT_WHATSAPP /
            VITE_SUPPORT_PHONE in the site environment.
          </p>
        )}
      </section>

      <Link to="/" className="btn-secondary w-full">
        ← Back to Home
      </Link>
    </main>
  )
}
