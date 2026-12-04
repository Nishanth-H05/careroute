// Pure admin overview maths (reporting status, bed totals) – no React/Supabase, unit-tested
import { CATEGORIES, isStale, normalizeKind, sortByCategoryOrder, type Hospital, type Resource } from './search.ts'

export type ReportStatus = 'reporting' | 'stale' | 'demo_only' | 'unreported'

export interface HospitalStatus {
  hospital: Hospital
  status: ReportStatus
  lastUpdate: string | null // newest updated_at among real (non-demo) reported rows
  staffCount: number
}

export interface Overview {
  rows: HospitalStatus[]
  totalHospitals: number
  counts: Record<ReportStatus, number>
  noStaff: number
  beds: { category: string; total: number; available: number; hospitals: number }[]
  equipment: { category: string; total: number; available: number; hospitals: number }[]
}

/** Real = a number was actually reported and it is not placeholder demo data. */
const isReal = (r: Resource) => r.available != null && r.source !== 'demo'

export function buildOverview(
  hospitals: Hospital[],
  resources: Resource[],
  staffHospitalIds: string[],
  now: number = Date.now(),
): Overview {
  const rows: HospitalStatus[] = hospitals.map((h) => {
    const mine = resources.filter((r) => r.hospital_id === h.id)
    const real = mine.filter(isReal)
    const reported = mine.filter((r) => r.available != null)
    let status: ReportStatus
    if (real.length > 0) status = real.some((r) => isStale(r.updated_at, now)) ? 'stale' : 'reporting'
    else if (reported.length > 0) status = 'demo_only'
    else status = 'unreported'
    const lastUpdate = real.length ? real.reduce((a, r) => (r.updated_at > a ? r.updated_at : a), real[0].updated_at) : null
    return { hospital: h, status, lastUpdate, staffCount: staffHospitalIds.filter((id) => id === h.id).length }
  })

  const counts: Record<ReportStatus, number> = { reporting: 0, stale: 0, demo_only: 0, unreported: 0 }
  rows.forEach((r) => { counts[r.status]++ })

  const realBedResources = resources.filter((r) => isReal(r) && normalizeKind(r.kind) === 'bed')
  const extraBedCategories = [...new Set(realBedResources.map((r) => r.category))]
    .filter((c) => !(CATEGORIES as readonly string[]).includes(c))
  const allBedCategories = [
    ...CATEGORIES,
    ...sortByCategoryOrder(extraBedCategories.map((category) => ({ category }))).map((x) => x.category),
  ]

  const beds = allBedCategories.map((category) => {
    const real = realBedResources.filter((r) => r.category === category)
    return {
      category,
      total: real.reduce((s, r) => s + (r.total ?? 0), 0),
      available: real.reduce((s, r) => s + (r.available ?? 0), 0),
      hospitals: new Set(real.map((r) => r.hospital_id)).size,
    }
  })

  const realEquipResources = resources.filter((r) => isReal(r) && normalizeKind(r.kind) === 'equipment')
  const equipCategories = [...new Set(realEquipResources.map((r) => r.category))].sort(
    (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }) || a.localeCompare(b),
  )
  const equipment = equipCategories.map((category) => {
    const real = realEquipResources.filter((r) => r.category === category)
    return {
      category,
      total: real.reduce((s, r) => s + (r.total ?? 0), 0),
      available: real.reduce((s, r) => s + (r.available ?? 0), 0),
      hospitals: new Set(real.map((r) => r.hospital_id)).size,
    }
  })

  return { rows, totalHospitals: hospitals.length, counts, noStaff: rows.filter((r) => r.staffCount === 0).length, beds, equipment }
}

export interface HospitalForm { name: string; address: string; phone: string; lat: string; lng: string }

/** Validates the add/edit hospital form. Coordinates must be inside the Tumakuru district area to catch typos. */
export function validateHospitalForm(f: HospitalForm):
  | { ok: true; value: { name: string; address: string | null; phone: string | null; lat: number; lng: number } }
  | { ok: false; error: string } {
  const name = f.name.trim()
  if (name.length < 2 || name.length > 120) return { ok: false, error: 'Name must be 2 to 120 characters.' }
  const phone = f.phone.trim()
  if (phone && !/^[+\d][\d\s-]{5,19}$/.test(phone)) return { ok: false, error: 'Phone may contain only digits, spaces, "-" and a leading "+".' }
  if (!/^-?\d{1,3}(\.\d+)?$/.test(f.lat.trim()) || !/^-?\d{1,3}(\.\d+)?$/.test(f.lng.trim()))
    return { ok: false, error: 'Latitude and longitude must be plain numbers like 13.3379 and 77.1173.' }
  const lat = Number(f.lat), lng = Number(f.lng)
  if (lat < 12.5 || lat > 14.3 || lng < 76.3 || lng > 77.9)
    return { ok: false, error: 'Coordinates are outside the Tumakuru area. Check that latitude and longitude are not swapped.' }
  return { ok: true, value: { name, address: f.address.trim() || null, phone: phone || null, lat, lng } }
}
