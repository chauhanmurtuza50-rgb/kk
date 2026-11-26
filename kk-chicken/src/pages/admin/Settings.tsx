/**
 * Store management (M6 §6): open/closed switch, order cutoff, owner display
 * phone, and a read-only view of the delivery configuration.
 *
 * PRIVACY (hard requirement): the private origin columns
 * (shop_address_private, shop_lat, shop_lng) are NEVER selected by this
 * page — fetchStoreSettings uses an explicit safe-column list, so the shop's
 * exact location can never reach the browser. No API secrets exist in any
 * frontend-readable table. The delivery fee rate / radius / min-order /
 * prefix are shown read-only: they encode the owner-confirmed M3 business
 * rules (₹8/KM, 30 KM, 1 KG, "KK") and changing them would alter pricing and
 * delivery rules, which M6 forbids.
 */

import { useCallback, useEffect, useState } from 'react'
import { fetchStoreSettings, updateStoreSettings } from '@/lib/adminData'
import { validateOrderCutoff, validateOwnerDisplayPhone } from '@/lib/adminLogic'
import { formatWeight } from '@/lib/money'
import { Banner, ConfirmDialog, Spinner } from '@/components/admin/Feedback'
import type { StoreSettingsSafe } from '@/types/domain'

export default function Settings() {
  const [settings, setSettings] = useState<StoreSettingsSafe | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [cutoffDraft, setCutoffDraft] = useState('')
  const [phoneDraft, setPhoneDraft] = useState('')
  const [formError, setFormError] = useState<string | null>(null)

  const [dialog, setDialog] = useState<
    | { kind: 'open'; nextOpen: boolean }
    | { kind: 'save' }
    | null
  >(null)
  const [busy, setBusy] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    const res = await fetchStoreSettings()
    if (res.ok) {
      setSettings(res.data)
      setCutoffDraft(res.data.order_cutoff_minutes == null ? '' : String(res.data.order_cutoff_minutes))
      setPhoneDraft(res.data.owner_display_phone ?? '')
    } else {
      setError(res.error)
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load, reloadKey])

  function validateDrafts(): { cutoff: number | null; phone: string | null } | null {
    const cutoffCheck = validateOrderCutoff(cutoffDraft)
    if (!cutoffCheck.ok) {
      setFormError(cutoffCheck.error)
      return null
    }
    const phoneCheck = validateOwnerDisplayPhone(phoneDraft)
    if (!phoneCheck.ok) {
      setFormError(phoneCheck.error)
      return null
    }
    setFormError(null)
    return { cutoff: cutoffCheck.value, phone: phoneCheck.value }
  }

  function toggleOpen() {
    if (!settings) return
    setDialog({ kind: 'open', nextOpen: !settings.is_open })
  }

  function confirmDialog() {
    if (!dialog || !settings) return
    setBusy(true)
    const action =
      dialog.kind === 'open'
        ? updateStoreSettings({ is_open: dialog.nextOpen }).then((res) => {
            if (res.ok) {
              setSettings(res.data)
              setNotice(`Store is now ${res.data.is_open ? 'OPEN — accepting orders' : 'CLOSED — the storefront shows the closed banner'}.`)
            } else {
              setError(res.error)
            }
          })
        : (() => {
            const drafts = validateDrafts()
            if (!drafts) return Promise.resolve()
            return updateStoreSettings({
              order_cutoff_minutes: drafts.cutoff,
              owner_display_phone: drafts.phone,
            }).then((res) => {
              if (res.ok) {
                setSettings(res.data)
                setCutoffDraft(res.data.order_cutoff_minutes == null ? '' : String(res.data.order_cutoff_minutes))
                setPhoneDraft(res.data.owner_display_phone ?? '')
                setNotice('Store settings saved.')
              } else {
                setError(res.error)
              }
            })
          })()
    void action.then(() => {
      setBusy(false)
      setDialog(null)
    })
  }

  if (loading) return <Spinner label="Loading store settings…" />

  return (
    <div className="space-y-6">
      <h1 className="font-display text-xl font-bold text-charcoal-900">Store settings</h1>

      {error && (
        <Banner kind="error">
          {error}{' '}
          <button type="button" className="ml-1 underline" onClick={() => setReloadKey((k) => k + 1)}>
            Retry
          </button>
        </Banner>
      )}
      {notice && !error && <Banner kind="success">{notice}</Banner>}
      {formError && !error && <Banner kind="error">{formError}</Banner>}

      {settings && (
        <>
          {/* open / closed */}
          <section className="rounded-2xl bg-white p-4 shadow-card">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-charcoal-900">Store status</h2>
                <p className="mt-0.5 text-xs text-charcoal-500">
                  Closed stores show a banner and stop new checkouts.
                </p>
              </div>
              <span
                className={`inline-block rounded-full px-3 py-1 text-sm font-bold ${
                  settings.is_open ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
                }`}
              >
                {settings.is_open ? 'OPEN' : 'CLOSED'}
              </span>
            </div>
            <button
              type="button"
              className={`mt-4 w-full ${settings.is_open ? 'btn-secondary' : 'btn-primary'}`}
              onClick={toggleOpen}
            >
              {settings.is_open ? 'Close the store' : 'Open the store'}
            </button>
          </section>

          {/* editable settings */}
          <section className="rounded-2xl bg-white p-4 shadow-card">
            <h2 className="font-display text-base font-bold text-charcoal-900">Order settings</h2>

            <div className="mt-3">
              <label htmlFor="cutoff" className="mb-1 block text-xs font-semibold text-charcoal-600">
                Order cutoff (minutes before the slot) — empty to disable
              </label>
              <input
                id="cutoff"
                type="number"
                inputMode="numeric"
                min={15}
                max={720}
                value={cutoffDraft}
                onChange={(e) => setCutoffDraft(e.target.value)}
                placeholder="e.g. 120"
                className="min-h-[44px] w-40 rounded-xl border border-charcoal-200 px-3 text-sm focus:border-brand-400"
              />
            </div>

            <div className="mt-3">
              <label htmlFor="ophone" className="mb-1 block text-xs font-semibold text-charcoal-600">
                Contact phone shown to customers (optional)
              </label>
              <input
                id="ophone"
                type="tel"
                inputMode="tel"
                value={phoneDraft}
                onChange={(e) => setPhoneDraft(e.target.value)}
                placeholder="10-digit mobile"
                className="min-h-[44px] w-48 rounded-xl border border-charcoal-200 px-3 text-sm focus:border-brand-400"
              />
            </div>

            <button type="button" className="btn-primary mt-4 w-full" onClick={() => setDialog({ kind: 'save' })}>
              Save settings
            </button>
          </section>

          {/* delivery configuration — READ-ONLY (M3 business rules) */}
          <section className="rounded-2xl bg-white p-4 shadow-card">
            <h2 className="font-display text-base font-bold text-charcoal-900">Delivery configuration</h2>
            <p className="mt-0.5 text-xs text-charcoal-500">
              View-only — these encode the confirmed delivery rules and are computed server-side.
            </p>
            <dl className="mt-3 space-y-1.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-charcoal-500">Delivery fee</dt>
                <dd className="font-medium text-charcoal-900">
                  ₹{settings.delivery_fee_rate_per_km.toFixed(2)} per KM (driving distance)
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-charcoal-500">Max delivery radius</dt>
                <dd className="font-medium text-charcoal-900">{settings.max_delivery_radius_km} KM</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-charcoal-500">Minimum order weight</dt>
                <dd className="font-medium text-charcoal-900">{formatWeight(settings.min_order_g)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-charcoal-500">Order number prefix</dt>
                <dd className="font-medium text-charcoal-900">{settings.order_prefix}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-charcoal-500">Distance provider</dt>
                <dd className="font-medium text-charcoal-900">{settings.routing_provider} (Google)</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-charcoal-500">Current cutoff</dt>
                <dd className="font-medium text-charcoal-900">
                  {settings.order_cutoff_minutes == null ? 'Disabled' : `${settings.order_cutoff_minutes} min`}
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-xs leading-relaxed text-charcoal-500">
              The shop's exact location and routing credentials are stored privately on the server
              only — they are never displayed here or anywhere in the customer-facing site.
            </p>
          </section>
        </>
      )}

      <ConfirmDialog
        open={dialog?.kind === 'open'}
        title={dialog?.kind === 'open' && dialog.nextOpen ? 'Open the store?' : 'Close the store?'}
        body={
          dialog?.kind === 'open' ? (
            <p>
              {dialog.nextOpen
                ? 'Customers will be able to place orders again.'
                : 'New checkouts stop immediately. Orders already placed and paid are unaffected and must still be fulfilled.'}
            </p>
          ) : null
        }
        confirmLabel={dialog?.kind === 'open' && dialog.nextOpen ? 'Open' : 'Close'}
        destructive={dialog?.kind === 'open' ? !dialog.nextOpen : false}
        busy={busy}
        onConfirm={confirmDialog}
        onCancel={() => setDialog(null)}
      />

      <ConfirmDialog
        open={dialog?.kind === 'save'}
        title="Save settings?"
        body={<p>Order cutoff: {validateOrderCutoff(cutoffDraft).value == null ? 'disabled' : `${validateOrderCutoff(cutoffDraft).value} minutes`} · Contact phone: {validateOwnerDisplayPhone(phoneDraft).value ?? 'none'}</p>}
        confirmLabel="Save"
        busy={busy}
        onConfirm={confirmDialog}
        onCancel={() => setDialog(null)}
      />
    </div>
  )
}
