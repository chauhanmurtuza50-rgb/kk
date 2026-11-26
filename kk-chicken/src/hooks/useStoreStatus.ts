/**
 * Store open/closed banner state (§7).
 * `store_settings` has NO anon policy (§4.1) — even SELECT is blocked for
 * customers — so public open/closed status must come from an edge function
 * (built in M3, alongside quote-delivery). Until then this hook returns
 * `null` = "unknown", and the M2 storefront renders no banner.
 */
export function useStoreStatus() {
  // Intentionally static in M1a — wired to a public edge function in M3.
  return { isOpen: null as boolean | null, loading: false, error: null as string | null }
}
