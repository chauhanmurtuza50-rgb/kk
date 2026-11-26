/**
 * Shared admin UI primitives (M6 §8): status banner, spinner, ConfirmDialog.
 * Mobile-first, consistent with the storefront design tokens.
 */

import type { ReactNode } from 'react'

// ---------------------------------------------------------------------------
// Banner — loading / success / error / info states for every admin action
// ---------------------------------------------------------------------------

export function Banner({
  kind,
  children,
}: {
  kind: 'success' | 'error' | 'info'
  children: ReactNode
}) {
  const styles = {
    success: 'bg-green-50 text-green-800 border-green-200',
    error: 'bg-red-50 text-red-800 border-red-200',
    info: 'bg-amber-50 text-amber-900 border-amber-200',
  }[kind]
  return (
    <div className={`rounded-xl border px-4 py-3 text-sm font-medium ${styles}`} role="status">
      {children}
    </div>
  )
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-10 text-charcoal-500" role="status">
      <span
        className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-charcoal-200 border-t-brand-500"
        aria-hidden="true"
      />
      <span className="text-sm">{label}</span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// ConfirmDialog — required before destructive/important changes (M6 §8)
// ---------------------------------------------------------------------------

export interface ConfirmDialogProps {
  open: boolean
  title: string
  body: ReactNode
  confirmLabel?: string
  /** destructive = red confirm button (cancellations, disabling) */
  destructive?: boolean
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel = 'Confirm',
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-charcoal-950/50 px-4 pb-6 sm:items-center sm:pb-0"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={busy ? undefined : onCancel}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white p-5 shadow-card"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-display text-lg font-bold text-charcoal-900">{title}</h2>
        <div className="mt-2 text-sm leading-relaxed text-charcoal-600">{body}</div>
        <div className="mt-5 flex gap-3">
          <button type="button" className="btn-secondary flex-1" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className={`flex-1 ${
              destructive
                ? 'inline-flex min-h-[44px] items-center justify-center rounded-xl bg-brand-600 px-5 font-display font-semibold text-white transition-colors hover:bg-brand-700'
                : 'btn-primary'
            }`}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
