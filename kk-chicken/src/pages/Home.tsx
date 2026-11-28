import { useEffect, useMemo, useState } from 'react'
import { useProducts } from '@/hooks/useProducts'
import { useAreas } from '@/hooks/useAreas'
import { useStoreStatus } from '@/hooks/useStoreStatus'
import ProductCard from '@/components/shop/ProductCard'
import CartBar from '@/components/shop/CartBar'
import { BANNER_IMAGE } from '@/lib/productImages'

/**
 * Storefront home — APPROVED mockup design (01-home.html): location chip,
 * search, gradient hero banner with the approved photo, "Our Products"
 * 2-column photo card grid, trust badges, bottom navigation.
 *
 * Preserved owner rules (v3.2): the "we deliver within 30 KM by road"
 * messaging leads; locality names are EXAMPLES only, never a whitelist. Any
 * address within 30 KM actual driving distance is servable (checked at
 * checkout via the quote-delivery edge function).
 */

/** Banner slides — text-only rotation over the approved banner photo. */
const BANNER_SLIDES = [
  {
    kick: '100% Boneless · Daily Cut',
    headA: 'Fresh Boneless',
    headB: 'Chicken,',
    em: 'Delivered',
    sub: 'Cut to order, hygienically packed & delivered the same day.',
    pill: 'SAME-DAY DELIVERY · BHIWANDI',
  },
  {
    kick: 'Cut To Order · No Freezer Stock',
    headA: 'Your Weight,',
    headB: 'Your Cut,',
    em: 'Fresh',
    sub: 'Pick exactly what you need — from 1 kg, in 250 g steps.',
    pill: 'FRESH · EVERY SINGLE DAY',
  },
  {
    kick: '30 KM By Road',
    headA: 'We Deliver',
    headB: 'To Your',
    em: 'Doorstep',
    sub: 'Enter your address at checkout to confirm delivery and the exact fee.',
    pill: 'EASY HOME DELIVERY',
  },
]

export default function Home() {
  const { products, loading, error, isDemo } = useProducts()
  const { areas, isDemo: areasDemo } = useAreas()
  const { isOpen } = useStoreStatus()

  const [slide, setSlide] = useState(0)
  const [query, setQuery] = useState('')

  useEffect(() => {
    const id = window.setInterval(() => setSlide((s) => (s + 1) % BANNER_SLIDES.length), 5000)
    return () => window.clearInterval(id)
  }, [])

  const current = BANNER_SLIDES[slide]

  /** Real client-side filtering over the (2) DB products — search is functional. */
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return products
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) || (p.description ?? '').toLowerCase().includes(q),
    )
  }, [products, query])

  const anyPriceMissing = products.some((p) => p.price_per_kg <= 0)

  return (
    <main className="pb-6">
      {/* store closed banner (open status arrives from the public store status) */}
      {isOpen === false && (
        <div className="bg-kk-red text-white text-center text-sm font-semibold py-2.5 px-4">
          We are currently closed — please check back soon.
        </div>
      )}

      {/* demo-mode notice (sandbox only; gone once real Supabase credentials are in .env) */}
      {(isDemo || areasDemo) && (
        <div className="bg-kk-amber/10 text-[#9A6203] text-center text-xs py-2 px-4 font-semibold">
          Preview mode: demo data with placeholder prices — the live site reads your Supabase
          database once credentials are configured.
        </div>
      )}

      <div className="mx-auto max-w-[480px] px-[18px]">
        {/* location chip */}
        <div className="pt-1.5 pb-2.5">
          <span className="inline-flex items-center gap-1.5 bg-kk-pink-soft border border-kk-pink text-kk-red-deep text-xs font-semibold px-3.5 py-2 rounded-full">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" />
            </svg>
            Deliver to · Bhiwandi, MH
            <span aria-hidden="true" className="text-[10px]">
              ▾
            </span>
          </span>
        </div>

        {/* search — real filtering over the live product list */}
        <div className="py-1">
          <label className="sr-only" htmlFor="product-search">
            Search products
          </label>
          <div className="flex items-center gap-2.5 bg-white border border-kk-line rounded-[16px] px-4 py-3 shadow-kk-sm">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              className="text-kk-muted shrink-0"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="7" />
              <line x1="21" y1="21" x2="16.5" y2="16.5" />
            </svg>
            <input
              id="product-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search boneless chicken…"
              className="flex-1 bg-transparent text-[13.5px] text-kk-ink placeholder:text-kk-muted focus:outline-none"
            />
          </div>
        </div>

        {/* hero banner — approved gradient card with photo + rotating slides */}
        <div className="pt-3.5">
          <section className="relative rounded-kk-lg bg-kk-grad text-white flex overflow-hidden shadow-kk-banner" aria-roledescription="carousel" aria-label="Offers">
            <div className="flex-[1.15] py-[18px] pl-[18px] pr-1 relative z-[2]">
              <p className="text-[9.5px] tracking-[0.2em] font-bold uppercase opacity-85">{current.kick}</p>
              <h1 className="font-display font-extrabold text-[19px] leading-[1.22] mt-1.5 mb-2">
                {current.headA}
                <br />
                {current.headB} <em className="not-italic text-[#FFD9A8]">{current.em}</em>
              </h1>
              <p className="text-[11px] opacity-90 leading-[1.5]">{current.sub}</p>
              <span className="inline-flex mt-2.5 bg-white/[0.16] border border-dashed border-white/55 rounded-[9px] px-2.5 py-1 text-[9.5px] font-bold tracking-[0.14em] whitespace-nowrap">
                {current.pill}
              </span>
            </div>
            <div className="flex-1 relative">
              <img src={BANNER_IMAGE} alt="Fresh boneless chicken" className="w-full h-full object-cover" />
              <div
                className="absolute inset-0"
                style={{ background: 'linear-gradient(90deg, #C21E3C 0%, rgba(194,30,60,0) 34%)' }}
                aria-hidden="true"
              />
            </div>
            <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex gap-1.5 z-[3]">
              {BANNER_SLIDES.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setSlide(i)}
                  aria-label={`Show banner ${i + 1}`}
                  className={`h-[5px] rounded-full transition-all ${
                    i === slide ? 'w-4 bg-white' : 'w-[5px] bg-white/45'
                  }`}
                />
              ))}
            </div>
          </section>
        </div>

        {/* products */}
        <section id="products" className="mt-6 scroll-mt-20">
          <div className="flex items-baseline justify-between mb-3">
            <h2 className="font-display font-bold text-[16.5px] text-kk-ink">
              Our <span className="text-kk-red">Products</span>
            </h2>
            <span className="text-xs font-semibold text-kk-muted">{products.length} items</span>
          </div>

          {loading && (
            <div className="grid grid-cols-2 gap-3">
              <div className="h-64 rounded-kk-lg bg-kk-pink-soft animate-pulse" />
              <div className="h-64 rounded-kk-lg bg-kk-pink-soft animate-pulse" />
            </div>
          )}

          {!loading && error && (
            <p className="rounded-kk-md bg-kk-pink-soft text-kk-red-deep p-4 text-sm font-semibold border border-kk-pink">
              Could not load products: {error}
            </p>
          )}

          {!loading && !error && products.length === 0 && (
            <p className="text-kk-ink-2 text-sm">No products are available right now.</p>
          )}

          {!loading && products.length > 0 && visible.length === 0 && (
            <p className="text-kk-ink-2 text-sm">
              No products match “{query}” — try “boneless”, “leg” or “breast”.
            </p>
          )}

          {!loading && visible.length > 0 && (
            <div className="grid grid-cols-2 gap-3">
              {visible.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          )}

          {/* price / demo note — mirrors the approved mockup note line */}
          {!loading && products.length > 0 && (isDemo || anyPriceMissing) && (
            <p className="mt-3.5 text-[10.5px] text-kk-muted font-medium leading-[1.55] flex gap-1.5 items-start">
              <svg
                width="13"
                height="13"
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
              {isDemo
                ? 'Prices shown are demo values — real per-kg prices are set by the owner in Admin → Products.'
                : 'Online ordering is safely paused while the owner sets the real per-kg prices — prices never display as zero.'}
            </p>
          )}
        </section>

        {/* delivery-areas messaging — owner rule v3.2 (kept, restyled) */}
        <section className="mt-5 rounded-kk-md bg-kk-pink-soft border-[1.5px] border-kk-pink rounded-kk-md p-3.5 flex gap-2.5">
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
            <polyline points="12 7 12 12 15.5 14" />
          </svg>
          <p className="text-[11px] text-kk-ink-2 leading-[1.55]">
            <b className="text-kk-red-deep">We deliver within 30 km by road.</b>{' '}
            {areas.length > 0
              ? `For example: ${areas.map((a) => a.area_name).join(', ')}… — enter your address at checkout to confirm delivery and the exact fee. `
              : 'Enter your address at checkout to confirm delivery and the exact fee. '}
            Nearby areas not listed here are served too, if within 30 km by road.
          </p>
        </section>

        {/* trust badges — approved mockup row */}
        <section className="mt-5 grid grid-cols-3 gap-2">
          <div className="bg-white border border-kk-line rounded-kk-sm py-2.5 px-1.5 text-center shadow-kk-sm">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#C21E3C"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="mx-auto"
              aria-hidden="true"
            >
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <polyline points="9 11.5 11 13.5 15 9.5" />
            </svg>
            <b className="block text-[9.5px] text-kk-ink-2 mt-1.5 font-bold leading-[1.3]">
              Hygienically
              <br />
              packed
            </b>
          </div>
          <div className="bg-white border border-kk-line rounded-kk-sm py-2.5 px-1.5 text-center shadow-kk-sm">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#C21E3C"
              strokeWidth="2"
              strokeLinecap="round"
              className="mx-auto"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <polyline points="12 7 12 12 15.5 14" />
            </svg>
            <b className="block text-[9.5px] text-kk-ink-2 mt-1.5 font-bold leading-[1.3]">
              Same-day
              <br />
              delivery
            </b>
          </div>
          <div className="bg-white border border-kk-line rounded-kk-sm py-2.5 px-1.5 text-center shadow-kk-sm">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#C21E3C"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="mx-auto"
              aria-hidden="true"
            >
              <rect x="1.5" y="6" width="14" height="11" rx="2" />
              <path d="M15.5 10h3l3 3v4h-6z" />
              <circle cx="6" cy="19" r="1.6" />
              <circle cx="18" cy="19" r="1.6" />
            </svg>
            <b className="block text-[9.5px] text-kk-ink-2 mt-1.5 font-bold leading-[1.3]">
              Free &amp; easy
              <br />
              home delivery
            </b>
          </div>
        </section>
      </div>

      <CartBar />
    </main>
  )
}
