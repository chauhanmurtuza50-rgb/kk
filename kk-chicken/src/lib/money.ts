/**
 * Money & weight formatting helpers (Architecture §9 lib/).
 * All PRICES are display-only here — real math happens server-side in edge
 * functions; the client never computes or sends fees (§4.2).
 */

/** ₹ formatting, e.g. 524.5 -> "₹524.50", 52 -> "₹52.00" */
export function formatMoney(amount: number): string {
  return `₹${amount.toFixed(2)}`
}

/** Compact ₹ for totals, e.g. 52 -> "₹52" */
export function formatMoneyCompact(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`
}

/** grams -> "500 g" / "1.5 kg" (per-item weight display in cart) */
export function formatWeight(grams: number): string {
  if (grams < 1000) return `${grams} g`
  const kg = grams / 1000
  const display = Number.isInteger(kg) ? String(kg) : kg.toFixed(kg * 10 % 1 === 0 ? 1 : 2)
  return `${display} kg`
}

/** per-kg price display, e.g. 340 -> "₹340 / kg" */
export function formatPricePerKg(pricePerKg: number): string {
  return `${formatMoneyCompact(pricePerKg)} / kg`
}
