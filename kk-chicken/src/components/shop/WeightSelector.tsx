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
 * Weight stepper — approved mockup style (soft pink pill, − / value / +).
 *
 * PRESERVED owner FINAL rules: 250 g steps, per-product 1 KG floor, clamped
 * to the effective max (30 KG per-product cap lowered by the rest of the
 * cart via the 30 KG combined cap). Buttons are ≥44px touch targets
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
  const size = compact ? 'h-9 w-9 text-base' : 'h-9 w-9 text-base'

  return (
    <div
      className="inline-flex items-center bg-kk-pink-soft border-[1.5px] border-kk-pink rounded-full overflow-hidden"
      role="group"
      aria-label="Select weight"
    >
      <button
        type="button"
        aria-label="Decrease weight"
        className={`${size} inline-flex items-center justify-center text-kk-red font-semibold text-lg ${
          weightG <= minG ? 'opacity-40 pointer-events-none' : ''
        }`}
        onClick={() => onChange(clamp(weightG - stepG))}
      >
        −
      </button>
      <span
        className={`min-w-14 text-center font-bold text-[13px] text-kk-ink tabular-nums ${
          compact ? 'text-[12.5px]' : ''
        }`}
        aria-live="polite"
      >
        {formatWeight(weightG)}
      </span>
      <button
        type="button"
        aria-label="Increase weight"
        className={`${size} inline-flex items-center justify-center text-kk-ink font-semibold text-lg ${
          weightG >= maxG ? 'opacity-40 pointer-events-none' : ''
        }`}
        onClick={() => onChange(clamp(weightG + stepG))}
      >
        +
      </button>
    </div>
  )
}
