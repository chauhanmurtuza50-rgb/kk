/**
 * Bundled product photos (owner request, M2 review round 2).
 *
 * AI-generated product images (no third-party license needed), stored in
 * `public/images/`. Used when the product row has no `image_url` yet —
 * once the owner sets `image_url` in the Supabase `products` table, the DB
 * photo takes priority and these fallbacks are ignored.
 */
export const PRODUCT_FALLBACK_IMAGES: Record<string, string> = {
  'boneless-chicken-leg': '/images/boneless-chicken-leg.png',
  'boneless-chicken-breast': '/images/boneless-chicken-breast.png',
}
