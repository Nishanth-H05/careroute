// Public patient search page – shown at the root route (/)
// Design: light theme, mobile-first, one accent colour (cyan-700), system font, WCAG AA.
// Data flow: raw hospitals + resources live in state; the visible list is DERIVED from them
// (search.ts), so realtime updates can never reset or fight the user's filter.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import {
  TOWNS,
  RADII_KM,
  STALE_MINUTES,
  formatRelativeTime,
  getActiveFilterCategories,
  getFreshness,
  getServiceCapabilityStatus,
  hasRealReports,
  normalizeKind,
  normalizeSource,
  searchHospitals,
  sortByCategoryOrder,
  type CategoryFilter,
  type Hospital,
  type HospitalView,
  type Origin,
  type Resource,
  type ResourceKind,
  type SourceKey,
} from '../lib/search'

const HOSPITAL_COLS = 'id, name, address, phone, lat, lng, verified'
const RESOURCE_COLS = 'id, hospital_id, category, kind, available, total, updated_at, source'

const SOURCE_CONFIG: Record<SourceKey, { label: string; className: string }> = {
  demo: { label: 'Demo data', className: 'bg-slate-100 text-slate-600 border-slate-300' },
  hospital_reported: { label: 'Reported by hospital', className: 'bg-cyan-50 text-cyan-800 border-cyan-300' },
  hospital_confirmed: { label: 'Independently confirmed', className: 'bg-emerald-50 text-emerald-800 border-emerald-300' },
  unknown: { label: 'Source unknown', className: 'bg-amber-50 text-amber-800 border-amber-300' },
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function formatDistance(km: number | null): string {
  if (km == null) return ''
  return km < 1 ? `${Math.round(km * 1000)} m away` : `${km.toFixed(1)} km away`
}

function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, '')}`
}

// Only the hospital's coordinates are sent to the maps app; the user's position is not
// included – the maps app uses its own "current location" as the start point.
function directionsHref(h: Hospital): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${h.lat},${h.lng}`
}

function mapsByNameHref(h: Hospital): string {
  const q = [h.name, h.address].filter(Boolean).join(', ')
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`
}

// ── Bed row ────────────────────────────────────────────────────────────────────

function BedRow({ category, res, highlight, now, unit = 'beds' }: { category: string; res: Resource | undefined; highlight: boolean; now: number; unit?: 'beds' | 'units' }) {
  const src = normalizeSource(res?.source)
  const cfg = SOURCE_CONFIG[src]
  const unreported = !res || res.available == null
  const freshness = !unreported ? getFreshness(res.updated_at, now) : 'unknown'
  const fresh = !unreported && freshness === 'fresh'
  const stale = !unreported && freshness === 'stale'
  const unknownTime = !unreported && freshness === 'unknown'
  const updatedLabel = !unreported ? formatRelativeTime(res.updated_at, now) : null
  const pct =
    !unreported && res.total != null && res.total > 0
      ? Math.max(0, Math.min(100, Math.round((res.available! / res.total) * 100)))
      : null

  return (
    <li
      className={`flex flex-col gap-1.5 py-3 px-3 rounded-lg border ${
        highlight ? 'border-cyan-500 bg-cyan-50/50' : 'border-slate-200 bg-white'
      } ${stale || unknownTime ? 'opacity-85' : ''}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="font-semibold text-slate-900 text-base">{category}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {unreported ? (
            <span className="text-xs font-medium px-2 py-0.5 rounded border bg-slate-100 text-slate-700 border-slate-300">
              Not reported
            </span>
          ) : (
            <>
              <span
                className={`text-xs font-semibold px-2 py-0.5 rounded border ${
                  fresh
                    ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                    : 'bg-amber-50 text-amber-900 border-amber-300'
                }`}
              >
                {fresh ? (src === 'hospital_confirmed' ? '✓ Confirmed' : '✓ Reported') : stale ? '⚠ Outdated' : '⚠ Time unknown'}
              </span>
              <span className={`text-xs font-medium px-2 py-0.5 rounded border ${cfg.className}`}>{cfg.label}</span>
            </>
          )}
        </div>
      </div>

      {unreported ? (
        <p className="text-sm text-slate-600 italic">Not reported – call to ask</p>
      ) : (
        <>
          <div className="flex items-baseline gap-2">
            <span className={`text-2xl font-bold tabular-nums leading-none ${stale || unknownTime ? 'text-slate-600' : 'text-slate-900'}`}>
              {res.available}
            </span>
            <span className="text-sm font-medium text-slate-700">
              available{res.total != null ? ` of ${res.total} ${unit}` : ` ${unit}`}
              {res.available === 0 && <span className="font-normal text-slate-600"> – none reported free</span>}
            </span>
          </div>
          {pct !== null && (
            <div
              role="progressbar"
              aria-label={`${category} bed availability`}
              aria-valuenow={res.available!}
              aria-valuemin={0}
              aria-valuemax={res.total!}
              className="w-full h-2 rounded-full bg-slate-200 overflow-hidden"
            >
              <div
                className={`h-full rounded-full ${
                  stale || unknownTime ? 'bg-amber-500' : res.available === 0 ? 'bg-slate-400' : 'bg-cyan-700'
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>
          )}
          {updatedLabel && (
            <p className="text-xs text-slate-600">
              {src === 'hospital_confirmed' ? 'Confirmed' : 'Reported'} {updatedLabel}
            </p>
          )}
          {stale && (
            <p
              role="note"
              className="mt-0.5 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-300 rounded px-2 py-1"
            >
              Hospital confirmation needed (over {STALE_MINUTES / 60} h) – call to confirm
            </p>
          )}
          {unknownTime && (
            <p
              role="note"
              className="mt-0.5 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-300 rounded px-2 py-1"
            >
              Update time unknown — call to confirm
            </p>
          )}
        </>
      )}
    </li>
  )
}

// ── Hospital card ──────────────────────────────────────────────────────────────

function HospitalCard({ hospital, category, now, activeTab }: { hospital: HospitalView; category: CategoryFilter; now: number; activeTab: ResourceKind }) {
  const orderedResources = sortByCategoryOrder(hospital.resources)
  const bedResources = orderedResources.filter((r) => normalizeKind(r.kind) === 'bed')
  const equipmentResources = orderedResources.filter((r) => normalizeKind(r.kind) === 'equipment')

  return (
    <li className="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-sm">
      <div className="px-4 py-3 border-b border-slate-100 bg-slate-50">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h2 className="text-lg font-bold text-slate-900 leading-tight">{hospital.name}</h2>
          {hospital.verified && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-300 rounded-full px-2 py-0.5">
              ✓ Listing verified
            </span>
          )}
        </div>
        {hospital.address && <p className="text-sm text-slate-600 mt-0.5">{hospital.address}</p>}
        {hospital.distanceKm != null && (
          <p className="text-sm font-semibold text-cyan-800 mt-0.5">
            {formatDistance(hospital.distanceKm)} <span className="font-normal text-slate-500">(straight line)</span>
          </p>
        )}
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
          {hospital.phone ? (
            <a
              href={telHref(hospital.phone)}
              className="inline-flex items-center justify-center gap-1.5 min-h-12 px-3 text-sm font-semibold text-white bg-cyan-700 hover:bg-cyan-800 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-700"
              aria-label={`Call ${hospital.name} at ${hospital.phone}`}
            >
              📞 Call
            </a>
          ) : (
            <span className="inline-flex items-center justify-center min-h-12 px-3 text-sm text-slate-600 bg-slate-100 rounded-xl">
              No phone listed
            </span>
          )}
          <a
            href={directionsHref(hospital)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 min-h-12 px-3 text-sm font-semibold text-cyan-800 bg-white border border-cyan-300 hover:bg-cyan-50 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-700"
            aria-label={`Get directions to ${hospital.name}`}
          >
            🧭 Directions
          </a>
          <a
            href={mapsByNameHref(hospital)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 min-h-12 px-3 text-sm font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-700"
            aria-label={`Open ${hospital.name} in Google Maps by name`}
          >
            📍 Open in Maps (by name)
          </a>
        </div>
        {hospital.phone && (
          <p className="text-xs text-slate-500 mt-1.5">
            {hospital.phone} · <span className="text-slate-500">Number from public directories - please confirm with the hospital</span>
          </p>
        )}
      </div>

      <div className="px-4 py-3 flex flex-col gap-2">
        <p className="text-xs text-slate-700">
          Service capability: <span className="font-semibold text-slate-900">{getServiceCapabilityStatus(hospital)}</span>
        </p>

        {activeTab === 'bed' ? (
          <>
            <p className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Beds</p>
            {bedResources.length > 0 ? (
              <ul className="flex flex-col gap-1.5" aria-label={`Bed availability for ${hospital.name}`}>
                {bedResources.map((res) => (
                  <BedRow
                    key={res.id}
                    category={res.category}
                    res={res}
                    highlight={category === res.category}
                    now={now}
                  />
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-600 italic">Not reported – call to ask</p>
            )}
          </>
        ) : (
          <div className="flex flex-col gap-1.5">
            <p className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Equipment</p>
            <p className="text-xs text-slate-500">Reported equipment availability - phone the hospital to confirm.</p>
            {equipmentResources.length > 0 ? (
              <ul className="flex flex-col gap-1.5" aria-label={`Equipment availability for ${hospital.name}`}>
                {equipmentResources.map((res) => (
                  <BedRow
                    key={res.id}
                    category={res.category}
                    res={res}
                    highlight={false}
                    now={now}
                    unit="units"
                  />
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-600 italic">No equipment reported – call to ask</p>
            )}
          </div>
        )}
      </div>
    </li>
  )
}

// ── Page ───────────────────────────────────────────────────────────────────────

type GeoState = 'idle' | 'locating' | 'denied' | 'unavailable'
type LiveState = 'connecting' | 'live' | 'down'

export default function PatientSearch() {
  const [hospitals, setHospitals] = useState<Hospital[]>([])
  const [resources, setResources] = useState<Resource[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [origin, setOrigin] = useState<Origin | null>(null)
  const [originLabel, setOriginLabel] = useState('')
  const [geo, setGeo] = useState<GeoState>('idle')
  const [showLocationSheet, setShowLocationSheet] = useState(true)
  const [sheetManual, setSheetManual] = useState(false)

  const [activeTab, setActiveTab] = useState<ResourceKind>('bed')
  const [category, setCategory] = useState<CategoryFilter>('All')
  const [query, setQuery] = useState('')
  const [minRadiusIdx, setMinRadiusIdx] = useState(0)

  const [live, setLive] = useState<LiveState>('connecting')
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine)
  const [now, setNow] = useState(() => Date.now())
  const hospitalsSeqRef = useRef(0)
  const resourcesSeqRef = useRef(0)
  const resourcesInFlightRef = useRef(false)
  const pendingRefreshRef = useRef(false)

  // Fetch everything. A failed request is an ERROR state, never an empty result list.
  const load = useCallback(async (quiet: boolean) => {
    const hSeq = ++hospitalsSeqRef.current
    const rSeq = ++resourcesSeqRef.current
    if (!quiet) setLoading(true)
    const [h, r] = await Promise.all([
      supabase.from('hospitals').select(HOSPITAL_COLS),
      supabase.from('resources').select(RESOURCE_COLS),
    ])
    if (hSeq !== hospitalsSeqRef.current) return
    if (h.error || r.error) {
      if (!quiet) {
        setLoadError('Could not load hospital data. Check your connection and try again. In an emergency call 112.')
      }
    } else {
      setHospitals((h.data ?? []) as Hospital[])
      if (rSeq === resourcesSeqRef.current) {
        setResources((r.data ?? []) as Resource[])
      }
      setLoadError(null)
    }
    setLoading(false)
  }, [])

  // Refetch only current patient resources without overlapping requests or stale overwrites.
  const refreshResources = useCallback(async () => {
    if (resourcesInFlightRef.current) {
      pendingRefreshRef.current = true
      return
    }
    resourcesInFlightRef.current = true
    try {
      do {
        pendingRefreshRef.current = false
        const rSeq = ++resourcesSeqRef.current
        const { data, error } = await supabase.from('resources').select(RESOURCE_COLS)
        if (rSeq === resourcesSeqRef.current && !error && data) {
          setResources(data as Resource[])
          setNow(Date.now())
        }
      } while (pendingRefreshRef.current)
    } finally {
      resourcesInFlightRef.current = false
    }
  }, [])

  useEffect(() => {
    void load(false)
  }, [load])

  // Realtime: on every resources event, update clock and refetch current patient resources.
  useEffect(() => {
    const channel = supabase
      .channel('resources-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'resources' }, () => {
        setNow(Date.now())
        void refreshResources()
      })
      .subscribe((status) => {
        setLive(status === 'SUBSCRIBED' ? 'live' : status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED' ? 'down' : 'connecting')
      })
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [refreshResources])

  // Keep "x min ago" honest, run 30s fallback polling while visible, and re-sync on focus/online.
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 60_000)
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') {
        setNow(Date.now())
        void refreshResources()
      }
    }, 30_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        setNow(Date.now())
        void load(true)
      }
    }
    const goOnline = () => {
      setOnline(true)
      void load(true)
    }
    const goOffline = () => setOnline(false)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      clearInterval(tick)
      clearInterval(poll)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [load, refreshResources])

  const requestLocation = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setGeo('unavailable')
      setSheetManual(true)
      return
    }
    setGeo('locating')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // Held in memory only – never stored or sent to our servers.
        setOrigin({ lat: pos.coords.latitude, lng: pos.coords.longitude })
        setOriginLabel('your current location')
        setMinRadiusIdx(0)
        setGeo('idle')
        setShowLocationSheet(false)
        setSheetManual(false)
      },
      (err) => {
        setGeo(err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable')
        setSheetManual(true)
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    )
  }, [])

  // Auto-locate on first visit only when geolocation permission is already granted.
  useEffect(() => {
    if (!('permissions' in navigator) || typeof navigator.permissions?.query !== 'function') return
    let cancelled = false
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((status) => {
        if (!cancelled && status.state === 'granted') {
          setShowLocationSheet(false)
          requestLocation()
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [requestLocation])

  const chooseTown = (name: string) => {
    const t = TOWNS.find((x) => x.name === name)
    if (!t) return
    setOrigin({ lat: t.lat, lng: t.lng })
    setOriginLabel(`${t.name} (approximate)`)
    setMinRadiusIdx(0)
    setGeo('idle')
    setShowLocationSheet(false)
    setSheetManual(false)
  }

  const skipLocationSheet = () => {
    setShowLocationSheet(false)
    setSheetManual(false)
  }

  const anyRealReports = hasRealReports(resources)
  const filterChips = useMemo(() => getActiveFilterCategories(resources, now), [resources, now])
  const effectiveCategory: CategoryFilter = anyRealReports && filterChips.includes(category) ? category : 'All'

  const result = useMemo(
    () => searchHospitals({ hospitals, resources, origin, category: effectiveCategory, query, minRadiusIdx, now }),
    [hospitals, resources, origin, effectiveCategory, query, minRadiusIdx, now],
  )

  const anyDemoVisible = result.items.some((h) =>
    h.resources.some((r) => r.available != null && normalizeSource(r.source) === 'demo'),
  )
  const searching = query.trim().length > 0
  const showTownPicker = geo === 'denied' || geo === 'unavailable' || !origin

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <a
        href="#results"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:bg-cyan-700 focus:text-white focus:rounded"
      >
        Skip to results
      </a>

      {!online && (
        <div role="status" className="bg-amber-50 border-b border-amber-300 text-amber-900 text-sm px-4 py-3">
          You are offline. Hospital data shown may be out of date. In an emergency call 112.
        </div>
      )}
      {online && live === 'down' && (
        <div role="status" className="bg-amber-50 border-b border-amber-300 text-amber-900 text-sm px-4 py-3">
          Live updates are paused. Numbers refresh when you reopen this page.
        </div>
      )}

      <header className="sticky top-0 z-30 bg-slate-50/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-xl mx-auto px-4 py-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="flex items-center gap-2 min-w-0">
            <img src="/favicon.svg" alt="" width={34} height={34} className="rounded-lg flex-shrink-0" />
            <div className="min-w-0">
              <h1 className="text-lg sm:text-2xl font-bold text-slate-900 leading-tight">CareRoute</h1>
              <p className="text-xs sm:text-sm text-slate-600">Hospital beds in Tumakuru</p>
            </div>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto justify-end flex-shrink-0">
            <Link
              to="/staff"
              className="flex-1 sm:flex-initial inline-flex items-center justify-center min-h-12 px-3 text-xs sm:text-sm font-semibold text-cyan-800 bg-white border border-cyan-300 hover:bg-cyan-50 rounded-xl whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-700"
            >
              Hospital Staff
            </Link>
            <a
              href="tel:112"
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1 min-h-12 px-3 sm:px-4 text-xs sm:text-sm font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-sm whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
              aria-label="Call emergency number 112"
            >
              🚨 Call 112
            </a>
          </div>
        </div>
      </header>

      <main className="max-w-xl mx-auto px-4 pt-4 pb-16">
        {showLocationSheet && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="location-sheet-title"
            onKeyDown={(e) => { if (e.key === 'Escape') skipLocationSheet() }}
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-4"
          >
            <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-5 shadow-xl flex flex-col gap-3">
              <h2 id="location-sheet-title" className="text-lg font-bold text-slate-900">
                Find hospitals near me
              </h2>
              <p className="text-sm text-slate-600">
                Share your location to sort nearby hospitals by distance, or pick a town manually. Your location stays in memory on this device only.
              </p>

              {(geo === 'denied' || geo === 'unavailable') && (
                <p role="alert" className="text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-xl px-3 py-2">
                  {geo === 'denied'
                    ? 'Location permission is off. Choose your nearest town below, or skip to see all hospitals.'
                    : 'Could not get your location or it timed out. Choose your nearest town below, or skip to see all hospitals.'}
                </p>
              )}

              <button
                type="button"
                onClick={requestLocation}
                disabled={geo === 'locating'}
                className="w-full min-h-12 px-4 text-sm font-bold text-white bg-cyan-700 hover:bg-cyan-800 disabled:opacity-60 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-700"
              >
                {geo === 'locating' ? 'Finding your location…' : 'Allow location'}
              </button>

              {!sheetManual ? (
                <button
                  type="button"
                  onClick={() => setSheetManual(true)}
                  className="w-full min-h-12 px-4 text-sm font-semibold text-cyan-900 bg-cyan-50 border border-cyan-200 hover:bg-cyan-100 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-700"
                >
                  Choose location manually
                </button>
              ) : (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                  <label htmlFor="sheet-town" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Select your nearest town
                  </label>
                  <select
                    id="sheet-town"
                    value=""
                    onChange={(e) => chooseTown(e.target.value)}
                    className="w-full min-h-12 px-3 text-base bg-white border border-slate-300 rounded-xl focus-visible:outline-2 focus-visible:outline-cyan-700"
                  >
                    <option value="" disabled>
                      Select a town…
                    </option>
                    {TOWNS.map((t) => (
                      <option key={t.name} value={t.name}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <button
                type="button"
                onClick={skipLocationSheet}
                className="w-full min-h-11 px-4 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-700"
              >
                Skip, show all hospitals
              </button>
            </div>
          </div>
        )}

        <section aria-label="Find hospitals near you" className="mb-4 bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
          <p className="mb-3 text-sm text-slate-800 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
            <strong>In an emergency, call 112 first.</strong> Bed numbers are reported by hospitals and can be wrong or
            old. <strong>Always phone the hospital before travelling.</strong> CareRoute is information only.
          </p>

          <button
            type="button"
            onClick={requestLocation}
            disabled={geo === 'locating'}
            className="w-full min-h-14 text-base font-bold text-white bg-cyan-700 hover:bg-cyan-800 disabled:opacity-60 rounded-2xl shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-700"
          >
            {geo === 'locating' ? 'Finding your location…' : origin && originLabel === 'your current location' ? '📍 Update my location' : '📍 Find hospitals near me'}
          </button>

          {(geo === 'denied' || geo === 'unavailable') && (
            <p role="alert" className="mt-2 text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-xl px-3 py-2">
              {geo === 'denied'
                ? 'Location permission is off, so distances need a town. Pick the nearest one below.'
                : 'Your location could not be found. Pick the nearest town below.'}
            </p>
          )}

          {showTownPicker && (
            <div className="mt-2">
              <label htmlFor="town" className="block text-sm font-medium text-slate-700 mb-1">
                Or choose your town
              </label>
              <select
                id="town"
                value=""
                onChange={(e) => chooseTown(e.target.value)}
                className="w-full min-h-12 px-3 text-base bg-white border border-slate-300 rounded-xl focus-visible:outline-2 focus-visible:outline-cyan-700"
              >
                <option value="" disabled>
                  Select a town…
                </option>
                {TOWNS.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {origin && (
            <p className="mt-2 text-xs text-center text-slate-500" aria-live="polite">
              Distances from: <span className="font-medium text-slate-700">{originLabel}</span>
              {originLabel !== 'your current location' && (
                <button type="button" onClick={() => { setOrigin(null); setOriginLabel('') }} className="ml-2 underline text-cyan-800">
                  change
                </button>
              )}
            </p>
          )}
        </section>

        <section aria-label="Search and filter" className="sticky top-[116px] sm:top-[73px] z-20 bg-slate-50/95 backdrop-blur border-b border-slate-200 -mx-4 px-4 py-3 mb-4 flex flex-col gap-3">
          <div>
            <label htmlFor="q" className="block text-sm font-medium text-slate-700 mb-1">
              Search hospital by name
            </label>
            <input
              id="q"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. Charaka"
              autoComplete="off"
              className="w-full min-h-12 px-3 text-base bg-white border border-slate-300 rounded-xl focus-visible:outline-2 focus-visible:outline-cyan-700"
            />
          </div>

          <div>
            <p id="chips-label" className="text-sm font-medium text-slate-700 mb-1">
              Show hospitals with beds free in
            </p>
            <div role="group" aria-labelledby="chips-label" className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
              {filterChips.map((chip) => {
                const active = effectiveCategory === chip
                const disabled = !anyRealReports && chip !== 'All'
                return (
                  <button
                    key={chip}
                    type="button"
                    disabled={disabled}
                    aria-pressed={active}
                    onClick={() => { setCategory(chip); setMinRadiusIdx(0) }}
                    className={`flex-shrink-0 min-h-12 px-4 text-sm font-semibold rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-cyan-700 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-white ${
                      active ? 'bg-cyan-700 text-white border-cyan-700' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    {chip}
                  </button>
                )
              })}
            </div>
            {!anyRealReports && (
              <p className="mt-1.5 text-xs text-slate-600">
                Bed-category filtering will become available when hospitals begin reporting availability.
              </p>
            )}
          </div>
        </section>

        <section id="results" aria-label="Hospitals" aria-live="polite">
          <div
            role="tablist"
            aria-label="Resource view"
            className="mb-4 grid grid-cols-2 gap-2 bg-white border border-slate-200 p-1.5 rounded-2xl shadow-sm"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'bed'}
              onClick={() => setActiveTab('bed')}
              className={`min-h-11 px-4 rounded-xl text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-700 ${
                activeTab === 'bed' ? 'bg-cyan-700 text-white shadow-sm' : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              Beds
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'equipment'}
              onClick={() => setActiveTab('equipment')}
              className={`min-h-11 px-4 rounded-xl text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-700 ${
                activeTab === 'equipment' ? 'bg-cyan-700 text-white shadow-sm' : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              Equipment
            </button>
          </div>

          {loading ? (
            <div aria-busy="true" aria-label="Loading hospitals" className="flex flex-col gap-4">
              {[0, 1, 2].map((i) => (
                <div key={i} className="border border-slate-200 rounded-2xl bg-white p-4 animate-pulse">
                  <div className="h-5 w-2/3 bg-slate-200 rounded mb-2" />
                  <div className="h-4 w-5/6 bg-slate-100 rounded mb-4" />
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="h-12 bg-slate-200 rounded-xl" />
                    <div className="h-12 bg-slate-100 rounded-xl" />
                    <div className="h-12 bg-slate-100 rounded-xl" />
                  </div>
                </div>
              ))}
            </div>
          ) : loadError ? (
            <div role="alert" className="bg-red-50 border border-red-300 text-red-900 rounded-xl px-4 py-3 text-sm">
              <p>{loadError}</p>
              <button
                type="button"
                onClick={() => void load(false)}
                className="mt-2 min-h-12 px-4 font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg"
              >
                Try again
              </button>
            </div>
          ) : (
            <>
              {origin && !searching && result.expandedFromKm != null && result.radiusKm != null && (
                <p className="mb-3 text-sm text-blue-900 bg-blue-50 border border-blue-200 rounded-xl px-3 py-2">
                  Nothing within {result.expandedFromKm} km, so showing hospitals within {result.radiusKm} km.
                </p>
              )}
              {origin && !searching && result.radiusKm != null && result.expandedFromKm == null && (
                <p className="mb-3 text-xs text-slate-500">Showing hospitals within {result.radiusKm} km, nearest first.</p>
              )}
              {!origin && !searching && hospitals.length > 0 && (
                <p className="mb-3 text-sm text-slate-700 bg-white border border-slate-200 rounded-xl px-3 py-2">
                  Choose your location above to sort by distance.
                </p>
              )}
              {anyDemoVisible && (
                <p className="mb-3 text-sm text-slate-800 bg-slate-100 border border-slate-300 rounded-xl px-3 py-2">
                  Some numbers below are <strong>demonstration data</strong>, not real hospital reports.
                </p>
              )}
              {!anyRealReports && hospitals.length > 0 && (
                <p role="status" className="mb-3 text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-xl px-3 py-2">
                  No hospitals have submitted bed availability reports yet. Call hospitals directly to confirm capacity and services.
                </p>
              )}

              {result.items.length > 0 ? (
                <ul className="flex flex-col gap-4" aria-label="Hospitals">
                  {result.items.map((h) => (
                    <HospitalCard key={h.id} hospital={h} category={effectiveCategory} now={now} activeTab={activeTab} />
                  ))}
                </ul>
              ) : (
                <div className="text-center py-6 px-2 text-sm text-slate-700 bg-white border border-slate-200 rounded-xl">
                  {hospitals.length === 0 ? (
                    <p>No hospitals are listed yet.</p>
                  ) : searching ? (
                    <p>No hospital matches “{query.trim()}”.</p>
                  ) : result.nothingInRange ? (
                    <p>
                      No {category === 'All' ? '' : `${category} beds reported free at any `}listed hospital within {RADII_KM[RADII_KM.length - 1]} km.
                    </p>
                  ) : (
                    <p>No hospital has {category === 'All' ? 'data' : `${category} beds reported free`} right now.</p>
                  )}
                  <p className="mt-2 font-semibold">
                    Need help now?{' '}
                    <a href="tel:112" className="text-red-700 underline">
                      Call 112
                    </a>
                  </p>
                </div>
              )}

              {result.hiddenNoBeds > 0 && category !== 'All' && (
                <p className="mt-3 text-xs text-slate-500">
                  {result.hiddenNoBeds} hospital{result.hiddenNoBeds > 1 ? 's' : ''} hidden: no recent {category} report. Choose “All” to see them.
                </p>
              )}

              {origin && !searching && result.nextRadiusKm != null && (
                <button
                  type="button"
                  onClick={() => setMinRadiusIdx(RADII_KM.findIndex((r) => r === result.nextRadiusKm))}
                  className="mt-4 w-full min-h-12 text-sm font-semibold text-cyan-800 bg-white border border-cyan-300 hover:bg-cyan-50 rounded-xl"
                >
                  Search wider (up to {result.nextRadiusKm} km)
                </button>
              )}
            </>
          )}
        </section>

        <footer className="mt-8 pt-6 border-t border-slate-200 flex flex-col gap-5">
          <section aria-label="How it works" className="bg-white border border-slate-200 rounded-2xl p-4">
            <h2 className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1.5">How it works</h2>
            <p className="text-xs text-slate-700 leading-relaxed">
              Hospital listings come from public directories, and bed availability is reported directly by participating
              hospital staff. Numbers may be out of date or incomplete — always call the hospital to confirm beds and
              services before travelling.
            </p>
          </section>

          <div>
            <p className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-2">What the labels mean</p>
          <ul className="flex flex-col gap-1 text-xs text-slate-700">
            <li><strong>Listing verified</strong> – listing details (name, address, location) were checked; does <strong>not</strong> confirm medical services or bed availability.</li>
            <li><strong>Service capability: Not confirmed</strong> – emergency, ICU, maternity, trauma, or inpatient services are not verified; call the hospital to confirm.</li>
            <li><strong>Reported by hospital</strong> – bed availability entered by staff; not checked by us.</li>
            <li><strong>Independently confirmed</strong> – bed availability checked by the CareRoute team (for example by phone).</li>
            <li><strong>Outdated / Hospital confirmation needed</strong> – not confirmed for over {STALE_MINUTES / 60} hours.</li>
            <li><strong>Demo data</strong> – placeholder numbers, not real.</li>
            <li><strong>Not reported</strong> – the hospital has not shared this number.</li>
          </ul>
          <p className="text-xs text-slate-500">
            Your location stays on your device. Distances are straight-line, not road distance.
          </p>
          </div>
        </footer>
      </main>
    </div>
  )
}
