import { formatWeight } from '@/lib/money'

interface WeightSelectorProps {
  weightG: number
  onChange: (weightG: number) => void
  minG: number
  stepG: number
  maxG: number
  /** compact = smaller controls for inside the cart drawer */
  compact?: boolean
}

/**
 * Weight stepper (owner FINAL rules): 250 g steps, per-product 1 KG floor,
 * clamped to the effective max (30 KG per-product cap lowered by the rest of
 * the cart via the 30 KG combined cap). Buttons are ≥44px touch targets
 * (Android-friendly).
 */
export default function WeightSelector({
  weightG,
  onChange,
  minG,
  stepG,
  maxG,
  compact = false,
}: WeightSelectorProps) {
  const clamp = (g: number) => Math.min(maxG, Math.max(minG, g))
  const btn =
    'inline-flex items-center justify-center rounded-xl bg-white border border-charcoal-200 ' +
    'font-display font-semibold text-charcoal-900 hover:border-brand-500 active:bg-brand-50 ' +
    'transition-colors select-none'
  const size = compact ? 'h-11 w-11 text-lg' : 'h-12 w-12 text-xl'

  return (
    <div className="inline-flex items-center gap-3" role="group" aria-label="Select weight">
      <button
        type="button"
        aria-label="Decrease weight"
        className={`${btn} ${size} ${weightG <= minG ? 'opacity-40 pointer-events-none' : ''}`}
        onClick={() => onChange(clamp(weightG - stepG))}
      >
        −
      </button>
      <span
        className={`font-display font-semibold text-charcoal-900 tabular-nums ${
          compact ? 'min-w-16 text-center' : 'min-w-20 text-center text-lg'
        }`}
        aria-live="polite"
      >
        {formatWeight(weightG)}
      </span>
      <button
        type="button"
        aria-label="Increase weight"
        className={`${btn} ${size} ${weightG >= maxG ? 'opacity-40 pointer-events-none' : ''}`}
        onClick={() => onChange(clamp(weightG + stepG))}
      >
        +
      </button>
    </div>
  )
}
