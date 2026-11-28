import { useEffect, useMemo, useRef, useState } from 'react'
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

/**
 * Delivery location picker (M3) — Leaflet + OpenStreetMap tiles.
 *
 * PRIVACY (owner hard rule §4.3):
 *  - NO Google Maps key, NO shop coordinates ever reach this component.
 *  - OSM tiles are free/public, no key.
 *  - The default center is a PUBLIC example locality from the delivery
 *    messaging (Kalyan region), NOT the shop origin. The actual driving
 *    distance is measured server-side from the private origin.
 */

/** Public example-area center for initial map view — NOT the shop location */
const DEFAULT_CENTER: [number, number] = [19.2403, 73.1305] // Kalyan region

/** region-level zoom (never street-level around the shop) */
const DEFAULT_ZOOM = 11
const PIN_ZOOM = 15

interface LocationPickerProps {
  value: { lat: number; lng: number } | null
  onChange: (pin: { lat: number; lng: number }) => void
  /** server-resolved point (e.g. after address geocode) moves the map */
  externalPoint?: { lat: number; lng: number } | null
}

/** drag marker (no default icon assets — avoids bundler path issues) */
const pinIcon = L.divIcon({
  className: 'kk-pin',
  html: '<div class="kk-pin-dot"></div>',
  iconSize: [28, 40],
  iconAnchor: [14, 38],
})

function ClickHandler({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({
    click(e) {
      onPick(e.latlng.lat, e.latlng.lng)
    },
  })
  return null
}

/** recenters + zooms when an external point arrives or the pin changes */
function Recenter({ point }: { point: { lat: number; lng: number } | null }) {
  const map = useMap()
  useEffect(() => {
    if (point) {
      map.setView([point.lat, point.lng], PIN_ZOOM, { animate: true })
    }
  }, [point, map])
  return null
}

export default function LocationPicker({ value, onChange, externalPoint }: LocationPickerProps) {
  const [geoLoading, setGeoLoading] = useState(false)
  const [geoError, setGeoError] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  /** leaflet needs a real height; stable key so React never remounts the map */
  const mapKey = useMemo(() => `kk-map-${Math.random().toString(36).slice(2)}`, [])

  const pick = (lat: number, lng: number) => {
    const rounded = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) }
    setGeoError(null)
    onChange(rounded)
  }

  const useMyLocation = () => {
    if (!('geolocation' in navigator)) {
      setGeoError('Your browser does not support location sharing — tap the map instead.')
      return
    }
    setGeoLoading(true)
    setGeoError(null)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoLoading(false)
        pick(pos.coords.latitude, pos.coords.longitude)
      },
      () => {
        setGeoLoading(false)
        setGeoError('Could not get your location — please tap your delivery spot on the map.')
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    )
  }

  // make sure the map repaints after layout changes (mobile keyboards etc.)
  useEffect(() => {
    const t = window.setTimeout(() => {
      window.dispatchEvent(new Event('resize'))
    }, 250)
    return () => window.clearTimeout(t)
  }, [])

  return (
    <div ref={containerRef} className="flex flex-col gap-2">
      <div className="relative h-64 sm:h-72 rounded-kk-md overflow-hidden border-[1.5px] border-kk-line bg-white">
        <MapContainer
          key={mapKey}
          center={DEFAULT_CENTER}
          zoom={DEFAULT_ZOOM}
          scrollWheelZoom={false}
          className="h-full w-full"
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <ClickHandler onPick={(lat, lng) => pick(lat, lng)} />
          <Recenter point={externalPoint ?? value} />
          {value && (
            <Marker
              position={[value.lat, value.lng]}
              icon={pinIcon}
              draggable
              eventHandlers={{
                dragend: (e) => {
                  const ll = (e.target as L.Marker).getLatLng()
                  pick(ll.lat, ll.lng)
                },
              }}
            />
          )}
        </MapContainer>
        {!value && (
          <p className="absolute inset-x-3 top-3 z-[500] rounded-lg bg-white/95 px-3 py-2 text-xs text-kk-ink-2 shadow-kk-sm">
            Tap your delivery spot on the map, or use the buttons below. Drag the pin to adjust.
          </p>
        )}
        {/* approved mockup corner chip — the map itself is keyless OpenStreetMap;
            no Google Maps key or billing is involved on the client */}
        <span
          className="absolute bottom-2 right-2.5 z-[500] bg-white/95 rounded-lg text-[8.5px] font-bold text-kk-muted px-2 py-1 tracking-[0.06em] shadow-kk-sm"
          aria-hidden="true"
        >
          MAP PIN
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={useMyLocation} disabled={geoLoading} className="btn-secondary text-[12px] px-3.5 min-h-[40px]">
          {geoLoading ? 'Locating…' : '📍 Use my current location'}
        </button>
        {value && (
          <span className="text-[11px] text-kk-green-deep font-bold inline-flex items-center gap-1.5">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="#1FA855" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <path d="M8.5 12.5 11 15l5-5.5" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" />
            </svg>
            Location pinned · {value.lat.toFixed(5)}, {value.lng.toFixed(5)}
          </span>
        )}
      </div>
      {geoError && (
        <p className="text-sm text-kk-red font-semibold" role="alert">
          {geoError}
        </p>
      )}
    </div>
  )
}
