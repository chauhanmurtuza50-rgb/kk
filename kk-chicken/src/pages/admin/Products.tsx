/**
 * Product management (M6 §3): view + edit price per KG, enable/disable
 * availability. Prices are NEVER overwritten automatically — the page shows
 * exactly what is stored (₹0 seed placeholder renders as "Not set"). Every
 * edit is validated client-side (adminLogic) and applied through an RLS-guarded,
 * column-restricted server update.
 */

import { useCallback, useEffect, useState } from 'react'
import { fetchAdminProducts, updateProductActive, updateProductPrice } from '@/lib/adminData'
import { validatePricePerKg, isPriceUnset } from '@/lib/adminLogic'
import { formatMoney, formatPricePerKg } from '@/lib/money'
import { Banner, ConfirmDialog, Spinner } from '@/components/admin/Feedback'
import type { Product } from '@/types/domain'

type Dialog =
  | { kind: 'price'; product: Product; newValue: number; raw: string }
  | { kind: 'availability'; product: Product; nextActive: boolean }
  | null

export default function Products() {
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  // price edit state (per product id)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [priceDraft, setPriceDraft] = useState('')
  const [priceError, setPriceError] = useState<string | null>(null)

  const [dialog, setDialog] = useState<Dialog>(null)
  const [busy, setBusy] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    const res = await fetchAdminProducts()
    if (res.ok) setProducts(res.data)
    else setError(res.error)
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load, reloadKey])

  function startEdit(product: Product) {
    setEditingId(product.id)
    setPriceDraft(isPriceUnset(product.price_per_kg) ? '' : String(product.price_per_kg))
    setPriceError(null)
    setNotice(null)
  }

  function submitPrice(product: Product) {
    const check = validatePricePerKg(priceDraft)
    if (!check.ok || check.value === null) {
      setPriceError(check.error)
      return
    }
    if (check.value === product.price_per_kg) {
      setPriceError('That is already the saved price.')
      return
    }
    setPriceError(null)
    setDialog({ kind: 'price', product, newValue: check.value, raw: priceDraft.trim() })
  }

  function confirmDialog() {
    if (!dialog) return
    setBusy(true)
    const action =
      dialog.kind === 'price'
        ? updateProductPrice(dialog.product.id, dialog.newValue).then((res) => {
            if (res.ok) {
              setProducts((prev) => prev.map((p) => (p.id === res.data.id ? res.data : p)))
              setNotice(
                `${res.data.name}: price updated to ${formatPricePerKg(res.data.price_per_kg)}.`,
              )
            } else {
              setError(res.error)
            }
          })
        : updateProductActive(dialog.product.id, dialog.nextActive).then((res) => {
            if (res.ok) {
              setProducts((prev) => prev.map((p) => (p.id === res.data.id ? res.data : p)))
              setNotice(
                `${res.data.name} is now ${res.data.is_active ? 'AVAILABLE on the storefront' : 'HIDDEN from the storefront'}.`,
              )
            } else {
              setError(res.error)
            }
          })
    void action.then(() => {
      setBusy(false)
      setDialog(null)
      setEditingId(null)
    })
  }

  if (loading) return <Spinner label="Loading products…" />

  return (
    <div className="space-y-5">
      <h1 className="font-display text-xl font-bold text-charcoal-900">Products</h1>

      {error && (
        <Banner kind="error">
          {error}{' '}
          <button type="button" className="ml-1 underline" onClick={() => setReloadKey((k) => k + 1)}>
            Retry
          </button>
        </Banner>
      )}
      {notice && !error && <Banner kind="success">{notice}</Banner>}

      <p className="text-xs leading-relaxed text-charcoal-500">
        Prices here are the live storefront prices per KG. Nothing changes until you confirm an
        edit — the panel never adjusts prices automatically.
      </p>

      {products.map((p) => {
        const unset = isPriceUnset(p.price_per_kg)
        return (
          <section key={p.id} className="rounded-2xl bg-white p-4 shadow-card">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-base font-bold text-charcoal-900">{p.name}</h2>
                <p className="mt-0.5 text-xs text-charcoal-500">
                  {p.step_g} g steps · {p.min_weight_g} g – {p.max_weight_g} g
                </p>
              </div>
              <span
                className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold ${
                  p.is_active ? 'bg-green-100 text-green-800' : 'bg-charcoal-100 text-charcoal-600'
                }`}
              >
                {p.is_active ? 'Available' : 'Disabled'}
              </span>
            </div>

            <div className="mt-3 flex items-baseline gap-2">
              <p className="font-display text-2xl font-bold text-charcoal-900">
                {unset ? 'Not set' : formatPricePerKg(p.price_per_kg)}
              </p>
              {unset && (
                <span className="text-xs font-semibold text-amber-700">
                  Set the price before selling — the storefront cannot take orders at ₹0.
                </span>
              )}
            </div>

            {/* price editor */}
            {editingId === p.id ? (
              <div className="mt-3 space-y-2">
                <div className="flex gap-2">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={priceDraft}
                    onChange={(e) => setPriceDraft(e.target.value)}
                    placeholder="e.g. 400"
                    className="min-h-[44px] w-36 rounded-xl border border-charcoal-200 px-3 text-charcoal-900 focus:border-brand-400"
                    aria-label={`New price per KG for ${p.name}`}
                  />
                  <button type="button" className="btn-primary flex-1" onClick={() => submitPrice(p)}>
                    Review change
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      setEditingId(null)
                      setPriceError(null)
                    }}
                  >
                    Cancel
                  </button>
                </div>
                {priceError && <p className="text-xs font-semibold text-red-700">{priceError}</p>}
              </div>
            ) : (
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  className="btn-primary flex-1"
                  onClick={() => startEdit(p)}
                >
                  Edit price
                </button>
                <button
                  type="button"
                  className="btn-secondary flex-1"
                  onClick={() => {
                    setNotice(null)
                    setDialog({
                      kind: 'availability',
                      product: p,
                      nextActive: !p.is_active,
                    })
                  }}
                >
                  {p.is_active ? 'Disable' : 'Enable'}
                </button>
              </div>
            )}
          </section>
        )
      })}

      <ConfirmDialog
        open={dialog?.kind === 'price'}
        title="Confirm price change"
        body={
          dialog?.kind === 'price' ? (
            <p>
              {dialog.product.name}:{' '}
              <span className="font-semibold">
                {isPriceUnset(dialog.product.price_per_kg)
                  ? 'Not set'
                  : formatMoney(dialog.product.price_per_kg)}
              </span>{' '}
              → <span className="font-semibold">{formatMoney(dialog.newValue)}</span> per KG.
              New orders are priced at the new rate immediately.
            </p>
          ) : null
        }
        confirmLabel="Save price"
        busy={busy}
        onConfirm={confirmDialog}
        onCancel={() => setDialog(null)}
      />

      <ConfirmDialog
        open={dialog?.kind === 'availability'}
        title={dialog?.kind === 'availability' && dialog.nextActive ? 'Enable product?' : 'Disable product?'}
        body={
          dialog?.kind === 'availability' ? (
            <p>
              {dialog.nextActive
                ? `${dialog.product.name} will appear on the storefront again.`
                : `${dialog.product.name} will be hidden from the storefront immediately. Orders already placed are not affected.`}
            </p>
          ) : null
        }
        confirmLabel={dialog?.kind === 'availability' && dialog.nextActive ? 'Enable' : 'Disable'}
        destructive={dialog?.kind === 'availability' && !dialog.nextActive}
        busy={busy}
        onConfirm={confirmDialog}
        onCancel={() => setDialog(null)}
      />
    </div>
  )
}
