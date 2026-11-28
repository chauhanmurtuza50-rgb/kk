import { Link } from 'react-router-dom'

/**
 * Track order placeholder (M1a route stub).
 * Real page in M4/M6: lookup by phone + order number via the rate-limited
 * `order-lookup` edge function (§4.1 — customers have no direct orders access).
 */
export default function TrackOrder() {
  return (
    <main className="mx-auto max-w-[480px] px-[18px] py-16 flex items-center justify-center">
      <div className="max-w-md text-center bg-white border-[1.5px] border-kk-line rounded-kk-lg shadow-kk-sm p-8">
        <span className="mx-auto h-12 w-12 rounded-full bg-kk-pink-soft border-[1.5px] border-kk-pink text-kk-red-deep flex items-center justify-center">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="M21 10c0 7-9 12-9 12s-9-5-9-12a9 9 0 0 1 18 0z" />
            <circle cx="12" cy="10" r="3" />
          </svg>
        </span>
        <h1 className="font-display text-xl font-extrabold text-kk-ink mt-4">Track your order</h1>
        <p className="mt-3 text-[13px] text-kk-ink-2 leading-[1.55]">
          Order tracking by phone + Order ID is coming with the order-lookup milestone. For now,
          keep your Order ID handy and contact us on WhatsApp for live status.
        </p>
        <Link to="/" className="btn-secondary mt-6">
          Back to home
        </Link>
      </div>
    </main>
  )
}
