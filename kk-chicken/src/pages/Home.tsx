import { useProducts } from '@/hooks/useProducts'
import { useAreas } from '@/hooks/useAreas'
import { useStoreStatus } from '@/hooks/useStoreStatus'
import ProductCard from '@/components/shop/ProductCard'
import CartBar from '@/components/shop/CartBar'

/**
 * Storefront home (M2): hero, open/closed banner, delivery messaging,
 * the 2 launch products with weight selectors.
 *
 * v3.2 owner rule — delivery messaging: "We deliver within 30 KM by road"
 * leads; locality names are EXAMPLES only, never a whitelist. Any address
 * within 30 KM actual driving distance is servable (checked at checkout).
 */
export default function Home() {
  const { products, loading, error, isDemo } = useProducts()
  const { areas, isDemo: areasDemo } = useAreas()
  const { isOpen } = useStoreStatus()

  return (
    <main className="pb-40">
      {/* store closed banner (open status arrives from a public edge fn in M3) */}
      {isOpen === false && (
        <div className="bg-brand-600 text-white text-center text-sm font-semibold py-2.5 px-4">
          We are currently closed — please check back soon.
        </div>
      )}

      {/* demo-mode notice (sandbox only; gone once real Supabase credentials are in .env) */}
      {(isDemo || areasDemo) && (
        <div className="bg-amber-100 text-amber-900 text-center text-xs py-2 px-4">
          Preview mode: demo data with placeholder prices — the live site reads your Supabase
          database once credentials are configured.
        </div>
      )}

      {/* hero */}
      <section className="bg-gradient-to-b from-brand-50 to-cream">
        <div className="mx-auto max-w-6xl px-4 pt-12 pb-10 sm:pt-16 text-center">
          <p className="text-xs font-semibold tracking-widest uppercase text-brand-600">
            Cut to order · Delivered fresh
          </p>
          <h1 className="mt-3 font-display text-3xl sm:text-5xl font-bold text-charcoal-900 leading-tight">
            Fresh boneless chicken,<br className="hidden sm:block" /> delivered to your door
          </h1>
          <p className="mt-4 max-w-xl mx-auto text-charcoal-600">
            Choose your cut, pick your exact weight, and pay online. We deliver
            <span className="font-semibold text-charcoal-900"> within 30 km by road </span>
            from our local shop.
          </p>
          <div className="mt-6">
            <a href="#products" className="btn-primary">
              Order now
            </a>
          </div>
        </div>
      </section>

      {/* delivery area messaging — examples only, never a whitelist (v3.2) */}
      <section className="mx-auto max-w-6xl px-4 mt-6">
        <div className="bg-white rounded-2xl shadow-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex-1">
            <p className="font-display font-semibold text-charcoal-900">
              We deliver within 30 km by road
            </p>
            <p className="text-sm text-charcoal-600 mt-1">
              {areas.length > 0
                ? `For example: ${areas.map((a) => a.area_name).join(', ')}… — enter your address at checkout to confirm delivery and the exact fee.`
                : 'Enter your address at checkout to confirm delivery and the exact fee.'}
            </p>
          </div>
          <p className="text-xs text-charcoal-500 sm:text-right sm:max-w-56">
            Nearby areas not listed here are served too, if within 30 km by road.
          </p>
        </div>
      </section>

      {/* products */}
      <section id="products" className="mx-auto max-w-6xl px-4 mt-10 scroll-mt-20">
        <h2 className="font-display text-2xl font-bold text-charcoal-900">Today's cuts</h2>
        <p className="mt-1 text-charcoal-600 text-sm">
          Each cut: 1 KG minimum · 250 g steps · 30 KG combined maximum.
        </p>

        {loading && (
          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            <div className="h-80 rounded-2xl bg-charcoal-100 animate-pulse" />
            <div className="h-80 rounded-2xl bg-charcoal-100 animate-pulse" />
          </div>
        )}

        {!loading && error && (
          <p className="mt-6 rounded-xl bg-brand-50 text-brand-700 p-4 text-sm">
            Could not load products: {error}
          </p>
        )}

        {!loading && !error && products.length === 0 && (
          <p className="mt-6 text-charcoal-600">No products are available right now.</p>
        )}

        {!loading && products.length > 0 && (
          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            {products.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        )}
      </section>
      <CartBar />
    </main>
  )
}
