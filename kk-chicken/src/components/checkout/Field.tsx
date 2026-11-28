import type { InputHTMLAttributes } from 'react'

/**
 * Labeled form field — approved mockup style (04-checkout f-label/f-input):
 * bold small label with red required star, rounded 14px input with hairline
 * border, red focus ring. Inline error message, 44px+ touch targets
 * (mobile-first).
 */
interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  error?: string
  optional?: boolean
}

export default function Field({ label, error, optional, id, ...inputProps }: FieldProps) {
  const inputId = id ?? `field-${label.toLowerCase().replace(/[^a-z]+/g, '-')}`
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-[11.5px] font-bold text-kk-ink-2 flex items-center gap-1">
        {label}
        {optional ? (
          <span className="font-medium text-kk-muted">(optional)</span>
        ) : (
          <span className="text-kk-red text-sm" aria-hidden="true">
            *
          </span>
        )}
      </label>
      <input
        id={inputId}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${inputId}-error` : undefined}
        className={`min-h-[48px] w-full rounded-[14px] border-[1.5px] bg-white px-3.5 text-[13px] text-kk-ink placeholder:text-kk-muted transition-colors focus:outline-none focus:ring-[3px] focus:ring-kk-red/10 focus:border-kk-red ${
          error ? 'border-kk-red' : 'border-kk-line'
        }`}
        {...inputProps}
      />
      {error && (
        <p id={`${inputId}-error`} className="text-xs font-semibold text-kk-red" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
