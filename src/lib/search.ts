// Pure helpers for patient search (distance, radius expansion, bed filtering, realtime merge) – no React/Supabase so they can be unit-tested
export type BedCategory = 'General' | 'Semi-special' | 'Special' | 'ICU'
export const CATEGORIES: BedCategory[] = ['General', 'Semi-special', 'Special', 'ICU']
export const CUSTOM_CATEGORY_PRESETS = [
  'Maternity',
  'Paediatric',
  'Neonatal',
  'Emergency observation',
  'Dialysis',
] as const
export const EQUIPMENT_PRESETS = [
  'Ventilator',
  'Oxygen cylinder',
  'Defibrillator',
  'Cardiac monitor',
  'Suction machine',
  'Infusion pump',
  'ECG machine',
  'Ambulance',
] as const
export type ResourceKind = 'bed' | 'equipment'
export type CategoryFilter = 'All' | (string & {})
export type SourceKey = 'demo' | 'hospital_reported' | 'hospital_confirmed' | 'unknown'
export type FreshnessStatus = 'fresh' | 'stale' | 'unknown'

export function normalizeKind(kind: string | null | undefined): ResourceKind {
  return kind === 'equipment' ? 'equipment' : 'bed'
}

export const RADII_KM = [5, 10, 20, 50] as const
export const STALE_MINUTES = 1440
export const MAX_FUTURE_SKEW_MS = 60_000
export const UNCONFIRMED_CAPABILITY_LABEL = 'Not confirmed'

export interface Hospital {
  id: string
  name: string
  address: string | null
  phone: string | null
  lat: number
  lng: number
  verified: boolean
}

export interface Resource {
  id: string
  hospital_id: string
  category: string
  kind?: ResourceKind | null
  available: number | null
  total: number | null
  updated_at: string
  source: string | null
}

export interface HospitalView extends Hospital {
  resources: Resource[]
  distanceKm: number | null
}

export interface Origin {
  lat: number
  lng: number
}

/** Town centres (approximate) for people who deny GPS – plain coordinates, nothing sent to any server. */
export const TOWNS: { name: string; lat: number; lng: number }[] = [
  { name: 'Tumakuru (city centre)', lat: 13.3379, lng: 77.1173 },
  { name: 'Gubbi', lat: 13.313, lng: 76.94 },
  { name: 'Kunigal', lat: 13.023, lng: 77.025 },
  { name: 'Sira', lat: 13.741, lng: 76.904 },
  { name: 'Tiptur', lat: 13.258, lng: 76.478 },
  { name: 'Madhugiri', lat: 13.66, lng: 77.211 },
  { name: 'Koratagere', lat: 13.523, lng: 77.234 },
  { name: 'Pavagada', lat: 14.1, lng: 77.283 },
  { name: 'Chikkanayakanahalli', lat: 13.415, lng: 76.618 },
  { name: 'Turuvekere', lat: 13.163, lng: 76.667 },
]

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLng = ((lng2 - lng1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export function minutesSince(iso: string, now: number = Date.now()): number {
  return Math.floor((now - new Date(iso).getTime()) / 60_000)
}

export function getFreshness(iso: string | null | undefined, now: number = Date.now()): FreshnessStatus {
  if (typeof iso !== 'string' || iso.trim() === '') return 'unknown'
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return 'unknown'
  const diffMs = now - ts
  if (diffMs < -MAX_FUTURE_SKEW_MS) return 'unknown'
  if (diffMs <= 0) return 'fresh'
  return diffMs > STALE_MINUTES * 60_000 ? 'stale' : 'fresh'
}

export function isStale(iso: string | null | undefined, now: number = Date.now()): boolean {
  return getFreshness(iso, now) === 'stale'
}

export function formatRelativeTime(iso: string | null | undefined, now: number = Date.now()): string | null {
  if (getFreshness(iso, now) === 'unknown') return null
  const ts = Date.parse(iso as string)
  const diffMs = now - ts
  if (diffMs <= 60_000) return 'just now'
  const mins = Math.floor(diffMs / 60_000)
  if (mins < 60) return `${mins} min ago`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m === 0 ? `${h}h ago` : `${h}h ${m}m ago`
}

export function normalizeSource(s: string | null | undefined): SourceKey {
  return s === 'demo' || s === 'hospital_reported' || s === 'hospital_confirmed' ? s : 'unknown'
}

export function hasRealReports(resources: Resource[]): boolean {
  return resources.some((r) => normalizeSource(r.source) !== 'demo')
}

/** Sort resource rows: standard CATEGORIES first in fixed order, then custom categories alphabetically. */
export function sortByCategoryOrder<T extends { category: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const ia = CATEGORIES.indexOf(a.category as BedCategory)
    const ib = CATEGORIES.indexOf(b.category as BedCategory)
    if (ia !== -1 && ib !== -1) return ia - ib
    if (ia !== -1) return -1
    if (ib !== -1) return 1
    return a.category.localeCompare(b.category, undefined, { sensitivity: 'base' }) || a.category.localeCompare(b.category)
  })
}

/** Build filter chips: 'All', the 4 standard categories, plus any custom categories with fresh real beds > 0. */
export function getActiveFilterCategories(resources: Resource[], now: number = Date.now()): CategoryFilter[] {
  const custom = new Map<string, string>()
  for (const r of resources) {
    if (normalizeKind(r.kind) !== 'bed') continue
    if (CATEGORIES.includes(r.category as BedCategory)) continue
    if (normalizeSource(r.source) === 'demo') continue
    if (r.available == null || r.available < 0) continue
    if (getFreshness(r.updated_at, now) !== 'fresh') continue
    const key = r.category.trim().toLowerCase()
    if (!custom.has(key)) custom.set(key, r.category)
  }
  const sortedCustom = [...custom.values()].sort(
    (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }) || a.localeCompare(b),
  )
  return ['All', ...CATEGORIES, ...sortedCustom]
}

/**
 * CareRoute does not currently store verified per-hospital medical service capabilities.
 * Never infer capabilities from hospital name, verified listing flag, or bed records.
 */
export function getServiceCapabilityStatus(_hospital: Pick<Hospital, 'id' | 'name' | 'verified'>): string {
  return UNCONFIRMED_CAPABILITY_LABEL
}

/** Apply one Supabase realtime payload to the flat resource list (immutable). */
export function applyResourceChange(
  list: Resource[],
  payload: { eventType: 'INSERT' | 'UPDATE' | 'DELETE'; new: Partial<Resource>; old: Partial<Resource> },
): Resource[] {
  if (payload.eventType === 'DELETE') {
    return list.filter((r) => r.id !== payload.old.id)
  }
  const row = payload.new as Resource
  if (!row || !row.id) return list
  const exists = list.some((r) => r.id === row.id)
  return exists ? list.map((r) => (r.id === row.id ? { ...r, ...row } : r)) : [...list, row]
}

export interface SearchInput {
  hospitals: Hospital[]
  resources: Resource[]
  origin: Origin | null
  category: CategoryFilter
  query: string
  minRadiusIdx: number
  now?: number
}

export interface SearchResult {
  items: HospitalView[]
  radiusKm: number | null // radius actually used (null = no radius applied)
  expandedFromKm: number | null // set when the chosen radius is larger than the one requested
  nextRadiusKm: number | null // next radius that would reveal more hospitals
  hiddenNoBeds: number // hospitals in range hidden because the chosen category has no beds reported available
  nothingInRange: boolean // nothing within 50 km
}

function byDistanceThenName(a: HospitalView, b: HospitalView): number {
  if (a.distanceKm != null && b.distanceKm != null && a.distanceKm !== b.distanceKm) {
    return a.distanceKm - b.distanceKm
  }
  if (a.distanceKm == null && b.distanceKm != null) return 1
  if (a.distanceKm != null && b.distanceKm == null) return -1
  return a.name.localeCompare(b.name)
}

export function searchHospitals(input: SearchInput): SearchResult {
  const { hospitals, resources, origin, category, query, minRadiusIdx, now = Date.now() } = input
  const q = query.trim().toLowerCase()

  const views: HospitalView[] = hospitals
    .map((h) => ({
      ...h,
      resources: resources.filter((r) => r.hospital_id === h.id),
      distanceKm: origin ? haversineKm(origin.lat, origin.lng, h.lat, h.lng) : null,
    }))
    .sort(byDistanceThenName)

  const matched = q
    ? views.filter((h) => h.name.toLowerCase().includes(q) || (h.address ?? '').toLowerCase().includes(q))
    : views

  const hasBeds = (h: HospitalView): boolean => {
    if (category === 'All') return true
    return h.resources.some(
      (x) =>
        normalizeKind(x.kind) === 'bed' &&
        x.category === category &&
        normalizeSource(x.source) !== 'demo' &&
        x.available != null &&
        x.available >= 0 &&
        getFreshness(x.updated_at, now) === 'fresh',
    )
  }
  const eligible = matched.filter(hasBeds)

  // Name search ignores distance: the person knows which hospital they want.
  // Without a location there is no radius to apply either.
  if (q || !origin) {
    return {
      items: eligible,
      radiusKm: null,
      expandedFromKm: null,
      nextRadiusKm: null,
      hiddenNoBeds: matched.length - eligible.length,
      nothingInRange: false,
    }
  }

  const startIdx = Math.min(Math.max(minRadiusIdx, 0), RADII_KM.length - 1)
  let chosenIdx = -1
  for (let i = startIdx; i < RADII_KM.length; i++) {
    if (eligible.some((h) => h.distanceKm != null && h.distanceKm <= RADII_KM[i])) {
      chosenIdx = i
      break
    }
  }

  if (chosenIdx === -1) {
    return {
      items: [],
      radiusKm: null,
      expandedFromKm: null,
      nextRadiusKm: null,
      hiddenNoBeds: 0,
      nothingInRange: true,
    }
  }

  const radius = RADII_KM[chosenIdx]
  const items = eligible.filter((h) => h.distanceKm != null && h.distanceKm <= radius)
  const inRange = matched.filter((h) => h.distanceKm != null && h.distanceKm <= radius)

  let nextRadiusKm: number | null = null
  for (let i = chosenIdx + 1; i < RADII_KM.length; i++) {
    const n = eligible.filter((h) => h.distanceKm != null && h.distanceKm <= RADII_KM[i]).length
    if (n > items.length) {
      nextRadiusKm = RADII_KM[i]
      break
    }
  }

  return {
    items,
    radiusKm: radius,
    expandedFromKm: chosenIdx > startIdx ? RADII_KM[startIdx] : null,
    nextRadiusKm,
    hiddenNoBeds: inRange.length - items.length,
    nothingInRange: false,
  }
}
