/**
 * Bundled product photos — APPROVED storefront design (mockups assets).
 *
 * Photos from the approved UI mockups (`download/kk-chicken-mockups/assets/`),
 * stored in `public/images/`. Used when the product row has no `image_url`
 * yet — once the owner sets `image_url` in the Supabase `products` table,
 * the DB photo takes priority and these fallbacks are ignored.
 */
export const PRODUCT_FALLBACK_IMAGES: Record<string, string> = {
  'boneless-chicken-leg': '/images/p-leg.jpg',
  'boneless-chicken-breast': '/images/p-breast.jpg',
}

/** Hero banner photo (approved mockups) — static asset, public/images/. */
export const BANNER_IMAGE = '/images/banner.jpg'
