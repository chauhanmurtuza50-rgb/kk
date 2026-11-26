/**
 * Delivery management (M6 §4 + §6): delivery slots CRUD and the delivery
 * areas display list.
 *
 * Booking safety:
 *  - Edits modify the slot ROW in place — the id never changes, so existing
 *    orders keep pointing at the same slot (nothing is orphaned).
 *  - Slots are never deleted; they are disabled (is_active=false), which
 *    removes them from checkout without breaking history.
 *  - Disabling a slot or lowering capacity below today's bookings warns with
 *    the real booked count first; the edit itself stays possible because it
 *    only affects NEW bookings (create-order enforces daily capacity).
 *  - end_time > start_time and max_orders >= 1 are enforced (same rules as
 *    the DB constraints in 0001_schema.sql).
 *
 * Areas (v3.2): a display-only EXAMPLE list, never a whitelist — eligibility
 * always comes from the live Google driving-distance check, so adding,
 * renaming or disabling areas is safe by design.
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  createArea,
  createSlot,
  fetchAdminAreas,
  fetchAdminSlots,
  fetchSlotBookings,
  updateArea,
  updateSlot,
} from '@/lib/adminData'
import {
  capacityBelowBookings,
  istDateString,
  validateAreaInput,
  validateSlotInput,
} from '@/lib/adminLogic'
import { Banner, ConfirmDialog, Spinner } from '@/components/admin/Feedback'
import type { DeliveryArea, DeliverySlot, SlotBookingCount } from '@/types/domain'

// ---------------------------------------------------------------------------
// Slots
// ---------------------------------------------------------------------------

interface SlotDialog {
  kind: 'toggle' | 'capacity'
  payload?: {
    slot?: DeliverySlot
    nextActive?: boolean
    newCapacity?: number
  }
}

function SlotForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  busy,
}: {
  initial?: { label: string; start_time: string; end_time: string; max_orders: number }
  submitLabel: string
  onSubmit: (label: string, start: string, end: string, capacity: string) => void
  onCancel: () => void
  busy: boolean
}) {
  const [label, setLabel] = useState(initial?.label ?? '')
  const [start, setStart] = useState(initial?.start_time ?? '')
  const [end, setEnd] = useState(initial?.end_time ?? '')
  const [capacity, setCapacity] = useState(initial ? String(initial.max_orders) : '10')
  const [error, setError] = useState<string | null>(null)

  return (
    <div className="space-y-3">
      <div>
        <label className="mb-1 block text-xs font-semibold text-charcoal-600">Slot name</label>
        <input
          type="text"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="e.g. Morning (9 AM – 12 PM)"
          className="min-h-[44px] w-full rounded-xl border border-charcoal-200 px-3 text-sm focus:border-brand-400"
        />
      </div>
      <div className="flex gap-3">
        <div className="flex-1">
          <label className="mb-1 block text-xs font-semibold text-charcoal-600">Start time</label>
          <input
            type="time"
            value={start}
            onChange={(e) => setStart(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-charcoal-200 px-3 text-sm focus:border-brand-400"
          />
        </div>
        <div className="flex-1">
          <label className="mb-1 block text-xs font-semibold text-charcoal-600">End time</label>
          <input
            type="time"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-charcoal-200 px-3 text-sm focus:border-brand-400"
          />
        </div>
      </div>
      <div>
        <label className="mb-1 block text-xs font-semibold text-charcoal-600">
          Max orders per day (capacity)
        </label>
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={500}
          value={capacity}
          onChange={(e) => setCapacity(e.target.value)}
          className="min-h-[44px] w-32 rounded-xl border border-charcoal-200 px-3 text-sm focus:border-brand-400"
        />
      </div>
      {error && <p className="text-xs font-semibold text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          className="btn-primary flex-1"
          disabled={busy}
          onClick={() => {
            const check = validateSlotInput(label, start, end, capacity)
            if (!check.ok) {
              setError(check.error)
              return
            }
            setError(null)
            onSubmit(label, start, end, capacity)
          }}
        >
          {submitLabel}
        </button>
        <button type="button" className="btn-secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function Delivery() {
  // slots
  const [slots, setSlots] = useState<DeliverySlot[]>([])
  const [bookings, setBookings] = useState<SlotBookingCount[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [formMode, setFormMode] = useState<'none' | 'add' | { edit: DeliverySlot }>('none')
  const [dialog, setDialog] = useState<SlotDialog | null>(null)
  const [busy, setBusy] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  // areas
  const [areas, setAreas] = useState<DeliveryArea[]>([])
  const [areaName, setAreaName] = useState('')
  const [areaPin, setAreaPin] = useState('')
  const [areaError, setAreaError] = useState<string | null>(null)
  const [areaBusy, setAreaBusy] = useState(false)
  const [areaDialog, setAreaDialog] = useState<{ area: DeliveryArea; nextActive: boolean } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    const today = istDateString()
    const [slotsRes, bookingsRes, areasRes] = await Promise.all([
      fetchAdminSlots(),
      fetchSlotBookings(today),
      fetchAdminAreas(),
    ])
    if (slotsRes.ok) setSlots(slotsRes.data)
    else setError(slotsRes.error)
    if (bookingsRes.ok) setBookings(bookingsRes.data)
    if (areasRes.ok) setAreas(areasRes.data)
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load, reloadKey])

  const bookingMap = useMemo(() => {
    const m = new Map<string, number>()
    for (const b of bookings) m.set(b.delivery_slot_id, b.count)
    return m
  }, [bookings])

  function confirmDialogAction() {
    if (!dialog) return
    setBusy(true)
    const action =
      dialog.kind === 'toggle'
        ? (() => {
            const slot = dialog.payload?.slot!
            const nextActive = dialog.payload?.nextActive!
            return updateSlot(slot.id, { is_active: nextActive }).then((res) => {
              if (res.ok) {
                setSlots((prev) => prev.map((s) => (s.id === res.data.id ? res.data : s)))
                setNotice(
                  `Slot “${res.data.label}” is now ${res.data.is_active ? 'active in checkout' : 'hidden from checkout'}.`,
                )
              } else {
                setError(res.error)
              }
            })
          })()
        : (() => {
            const slot = dialog.payload?.slot!
            const newCapacity = dialog.payload?.newCapacity!
            return updateSlot(slot.id, { max_orders: newCapacity }).then((res) => {
              if (res.ok) {
                setSlots((prev) => prev.map((s) => (s.id === res.data.id ? res.data : s)))
                setNotice(`Capacity of “${res.data.label}” set to ${res.data.max_orders} orders/day.`)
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

  function submitSlotEdit(slot: DeliverySlot, label: string, start: string, end: string, capacity: string) {
    const check = validateSlotInput(label, start, end, capacity)
    if (!check.ok || !check.value) return
    const booked = bookingMap.get(slot.id) ?? 0
    if (capacityBelowBookings(check.value.max_orders, booked)) {
      // important change — confirm with the real booking count
      setDialog({
        kind: 'capacity',
        payload: { slot, newCapacity: check.value.max_orders },
      })
      // apply full edit together with the capacity change after confirm
      setPendingEdit({ slot, values: check.value })
      return
    }
    void updateSlot(slot.id, check.value).then((res) => {
      if (res.ok) {
        setSlots((prev) => prev.map((s) => (s.id === res.data.id ? res.data : s)))
        setNotice(`Slot “${res.data.label}” saved.`)
      } else {
        setError(res.error)
      }
    })
  }

  const [pendingEdit, setPendingEdit] = useState<{
    slot: DeliverySlot
    values: { label: string; start_time: string; end_time: string; max_orders: number }
  } | null>(null)

  function confirmCapacityDialog() {
    setBusy(true)
    const action = pendingEdit
      ? updateSlot(pendingEdit.slot.id, pendingEdit.values).then((res) => {
          if (res.ok) {
            setSlots((prev) => prev.map((s) => (s.id === res.data.id ? res.data : s)))
            setNotice(
              `Slot “${res.data.label}” saved (capacity ${res.data.max_orders}/day — below today's ${bookingMap.get(res.data.id) ?? 0} booked orders).`,
            )
          } else {
            setError(res.error)
          }
        })
      : Promise.resolve()
    void action.then(() => {
      setBusy(false)
      setDialog(null)
      setPendingEdit(null)
      setFormMode('none')
    })
  }

  function submitAddSlot(label: string, start: string, end: string, capacity: string) {
    const check = validateSlotInput(label, start, end, capacity)
    if (!check.ok || !check.value) return
    setBusy(true)
    void createSlot({ ...check.value, sort_order: slots.length + 1 }).then((res) => {
      setBusy(false)
      if (res.ok) {
        setSlots((prev) => [...prev, res.data].sort((a, b) => a.start_time.localeCompare(b.start_time)))
        setNotice(`Slot “${res.data.label}” added and active.`)
        setFormMode('none')
      } else {
        setError(res.error)
      }
    })
  }

  function toggleSlot(slot: DeliverySlot) {
    const nextActive = !slot.is_active
    const booked = bookingMap.get(slot.id) ?? 0
    if (!nextActive && booked > 0) {
      setDialog({ kind: 'toggle', payload: { slot, nextActive: false } })
      return
    }
    setDialog({ kind: 'toggle', payload: { slot, nextActive } })
  }

  // areas actions
  function submitAddArea() {
    const check = validateAreaInput(areaName, areaPin)
    if (!check.ok || !check.value) {
      setAreaError(check.error)
      return
    }
    setAreaError(null)
    setAreaBusy(true)
    void createArea(check.value.area_name, check.value.pincode).then((res) => {
      setAreaBusy(false)
      if (res.ok) {
        setAreas((prev) => [...prev, res.data].sort((a, b) => a.area_name.localeCompare(b.area_name)))
        setNotice(`Area “${res.data.area_name}” added.`)
        setAreaName('')
        setAreaPin('')
      } else {
        setAreaError(res.error)
      }
    })
  }

  function toggleArea(area: DeliveryArea) {
    setAreaDialog({ area, nextActive: !area.is_active })
  }

  function confirmAreaToggle() {
    if (!areaDialog) return
    setAreaBusy(true)
    void updateArea(areaDialog.area.id, { is_active: areaDialog.nextActive }).then((res) => {
      setAreaBusy(false)
      setAreaDialog(null)
      if (res.ok) {
        setAreas((prev) => prev.map((a) => (a.id === res.data.id ? res.data : a)))
        setNotice(`Area “${res.data.area_name}” is now ${res.data.is_active ? 'shown' : 'hidden'} on the storefront.`)
      } else {
        setAreaError(res.error)
      }
    })
  }

  if (loading) return <Spinner label="Loading delivery settings…" />

  return (
    <div className="space-y-6">
      <h1 className="font-display text-xl font-bold text-charcoal-900">Delivery</h1>

      {error && (
        <Banner kind="error">
          {error}{' '}
          <button type="button" className="ml-1 underline" onClick={() => setReloadKey((k) => k + 1)}>
            Retry
          </button>
        </Banner>
      )}
      {notice && !error && <Banner kind="success">{notice}</Banner>}

      {/* ------------------------------------------------ slots --------- */}
      <section className="rounded-2xl bg-white p-4 shadow-card">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-charcoal-900">Delivery slots</h2>
          <button
            type="button"
            className="btn-primary !min-h-[40px] !px-3 text-sm"
            onClick={() => setFormMode(formMode === 'add' ? 'none' : 'add')}
          >
            {formMode === 'add' ? 'Close' : 'Add slot'}
          </button>
        </div>

        {formMode === 'add' && (
          <div className="mt-4 rounded-xl border border-charcoal-100 bg-cream p-3">
            <SlotForm submitLabel="Add slot" onSubmit={submitAddSlot} onCancel={() => setFormMode('none')} busy={busy} />
          </div>
        )}

        <ul className="mt-4 divide-y divide-charcoal-100">
          {slots.map((slot) => {
            const booked = bookingMap.get(slot.id) ?? 0
            return (
              <li key={slot.id} className="py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-charcoal-900">{slot.label}</p>
                    <p className="text-xs text-charcoal-500">
                      {slot.start_time} – {slot.end_time} · capacity {slot.max_orders}/day
                    </p>
                    <p className="text-xs text-charcoal-500">
                      Booked today: <span className="font-semibold text-charcoal-700">{booked}</span>
                      {booked >= slot.max_orders && (
                        <span className="ml-1 font-semibold text-amber-700">(full)</span>
                      )}
                    </p>
                  </div>
                  <span
                    className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      slot.is_active ? 'bg-green-100 text-green-800' : 'bg-charcoal-100 text-charcoal-600'
                    }`}
                  >
                    {slot.is_active ? 'Active' : 'Off'}
                  </span>
                </div>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    className="btn-secondary !min-h-[38px] flex-1 !px-2 text-sm"
                    onClick={() =>
                      setFormMode(
                        formMode !== 'none' && typeof formMode === 'object' && formMode.edit.id === slot.id
                          ? 'none'
                          : { edit: slot },
                      )
                    }
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="btn-secondary !min-h-[38px] flex-1 !px-2 text-sm"
                    onClick={() => toggleSlot(slot)}
                  >
                    {slot.is_active ? 'Disable' : 'Enable'}
                  </button>
                </div>
                {typeof formMode === 'object' && formMode.edit.id === slot.id && (
                  <div className="mt-3 rounded-xl border border-charcoal-100 bg-cream p-3">
                    <SlotForm
                      initial={{
                        label: slot.label,
                        start_time: slot.start_time,
                        end_time: slot.end_time,
                        max_orders: slot.max_orders,
                      }}
                      submitLabel="Save changes"
                      onSubmit={(l, s, e, c) => submitSlotEdit(slot, l, s, e, c)}
                      onCancel={() => setFormMode('none')}
                      busy={busy}
                    />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
        <p className="mt-3 text-xs leading-relaxed text-charcoal-500">
          Slots are never deleted — existing bookings always keep their slot. Disabling only removes
          a slot from checkout for NEW orders. Capacity is enforced per day at order creation.
        </p>
      </section>

      {/* ------------------------------------------------ areas --------- */}
      <section className="rounded-2xl bg-white p-4 shadow-card">
        <h2 className="font-display text-base font-bold text-charcoal-900">Delivery areas</h2>
        <p className="mt-1 text-xs leading-relaxed text-charcoal-500">
          Display-only examples for the storefront (“For example: …”). This is NOT a delivery
          whitelist — any address within 30 KM driving distance is served, whether listed here or not.
        </p>
        <ul className="mt-3 divide-y divide-charcoal-100">
          {areas.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-2 py-2.5">
              <div>
                <p className="text-sm font-semibold text-charcoal-900">
                  {a.area_name}
                  {a.pincode ? <span className="text-charcoal-500"> · {a.pincode}</span> : null}
                </p>
              </div>
              <button
                type="button"
                className="btn-secondary !min-h-[36px] !px-3 text-xs"
                onClick={() => toggleArea(a)}
              >
                {a.is_active ? 'Hide' : 'Show'}
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-4 space-y-2">
          <div className="flex gap-2">
            <input
              type="text"
              value={areaName}
              onChange={(e) => setAreaName(e.target.value)}
              placeholder="Area name"
              className="min-h-[44px] flex-1 rounded-xl border border-charcoal-200 px-3 text-sm focus:border-brand-400"
            />
            <input
              type="text"
              inputMode="numeric"
              value={areaPin}
              onChange={(e) => setAreaPin(e.target.value)}
              placeholder="PIN (optional)"
              maxLength={6}
              className="min-h-[44px] w-32 rounded-xl border border-charcoal-200 px-3 text-sm focus:border-brand-400"
            />
          </div>
          {areaError && <p className="text-xs font-semibold text-red-700">{areaError}</p>}
          <button type="button" className="btn-secondary w-full" onClick={submitAddArea} disabled={areaBusy}>
            {areaBusy ? 'Adding…' : 'Add area'}
          </button>
        </div>
      </section>

      {/* dialogs */}
      <ConfirmDialog
        open={dialog?.kind === 'toggle'}
        title={
          dialog?.kind === 'toggle' && dialog.payload?.nextActive === false
            ? 'Disable this slot?'
            : 'Enable this slot?'
        }
        body={
          dialog?.kind === 'toggle' ? (
            <p>
              {dialog.payload?.nextActive === false ? (
                <>
                  “{dialog.payload.slot?.label}” will disappear from checkout for new orders
                  {(bookingMap.get(dialog.payload.slot?.id ?? '') ?? 0) > 0 ? (
                    <>
                      {' '}— it still has <span className="font-semibold">{bookingMap.get(dialog.payload.slot?.id ?? '') ?? 0}</span>{' '}
                      booked orders today, which are unaffected.
                    </>
                  ) : null}
                  .
                </>
              ) : (
                <>“{dialog.payload?.slot?.label}” will be selectable in checkout again.</>
              )}
            </p>
          ) : null
        }
        confirmLabel={dialog?.kind === 'toggle' && dialog.payload?.nextActive ? 'Enable' : 'Disable'}
        destructive={dialog?.kind === 'toggle' && dialog.payload?.nextActive === false}
        busy={busy}
        onConfirm={confirmDialogAction}
        onCancel={() => setDialog(null)}
      />

      <ConfirmDialog
        open={dialog?.kind === 'capacity'}
        title="Confirm capacity reduction"
        body={
          dialog?.kind === 'capacity' ? (
            <p>
              New capacity <span className="font-semibold">{dialog.payload?.newCapacity}</span>/day
              is below the <span className="font-semibold">{bookingMap.get(dialog.payload?.slot?.id ?? '') ?? 0}</span>{' '}
              orders already booked today for “{dialog.payload?.slot?.label}”. Existing bookings are
              kept; only new bookings are limited.
            </p>
          ) : null
        }
        confirmLabel="Save slot"
        busy={busy}
        onConfirm={confirmCapacityDialog}
        onCancel={() => {
          setDialog(null)
          setPendingEdit(null)
        }}
      />

      <ConfirmDialog
        open={areaDialog !== null}
        title={areaDialog?.nextActive ? 'Show this area?' : 'Hide this area?'}
        body={
          areaDialog ? (
            <p>
              {areaDialog.nextActive
                ? `“${areaDialog.area.area_name}” will appear in the storefront delivery examples.`
                : `“${areaDialog.area.area_name}” will be hidden from the storefront examples. Delivery eligibility is not affected either way.`}
            </p>
          ) : null
        }
        confirmLabel={areaDialog?.nextActive ? 'Show' : 'Hide'}
        destructive={areaDialog ? !areaDialog.nextActive : false}
        busy={areaBusy}
        onConfirm={confirmAreaToggle}
        onCancel={() => setAreaDialog(null)}
      />
    </div>
  )
}
