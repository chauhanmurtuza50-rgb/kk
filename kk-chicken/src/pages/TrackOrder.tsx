/**
 * Track order placeholder (M1a route stub).
 * Real page in M4/M6: lookup by phone + order number via the rate-limited
 * `order-lookup` edge function (§4.1 — customers have no direct orders access).
 */
export default function TrackOrder() {
  return (
    <main className="min-h-screen flex items-center justify-center px-6">
      <div className="max-w-md text-center">
        <h1 className="font-display text-2xl font-bold">Track your order</h1>
        <p className="mt-3 text-charcoal-600">
          Built with the order-lookup edge function (Milestone 4+).
        </p>
      </div>
    </main>
  )
}
