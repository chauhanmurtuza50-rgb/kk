import type { InputHTMLAttributes } from 'react'

/**
 * Labeled form field (M3 checkout) — consistent premium styling, inline
 * error message, 44px+ touch targets (mobile-first).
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
      <label htmlFor={inputId} className="text-sm font-semibold text-charcoal-900">
        {label}
        {optional && <span className="ml-1 font-normal text-charcoal-500">(optional)</span>}
      </label>
      <input
        id={inputId}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${inputId}-error` : undefined}
        className={`min-h-[48px] w-full rounded-xl border bg-white px-3.5 text-charcoal-900 placeholder:text-charcoal-400 transition-colors focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 ${
          error ? 'border-brand-500' : 'border-charcoal-200'
        }`}
        {...inputProps}
      />
      {error && (
        <p id={`${inputId}-error`} className="text-xs font-medium text-brand-600" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
