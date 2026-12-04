// Unit tests for src/lib/search.ts – run with: npx tsx --test tests/search.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  searchHospitals, applyResourceChange, haversineKm, isStale, normalizeSource, hasRealReports,
  getFreshness, formatRelativeTime, getServiceCapabilityStatus, UNCONFIRMED_CAPABILITY_LABEL, STALE_MINUTES,
  sortByCategoryOrder, getActiveFilterCategories, EQUIPMENT_PRESETS, normalizeKind,
  type Hospital, type Resource,
} from '../src/lib/search.ts'

const H = (id: string, name: string, lat: number, lng: number, address = 'Tumakuru'): Hospital =>
  ({ id, name, address, phone: '1', lat, lng, verified: false })
const R = (hid: string, category: string, available: number | null, id = `${hid}-${category}`): Resource =>
  ({ id, hospital_id: hid, category, available, total: 10, updated_at: new Date().toISOString(), source: 'hospital_reported' })

const origin = { lat: 13.3379, lng: 77.1173 }
const near = H('a', 'Near Hospital', 13.3380, 77.1170)      // ~0 km
const mid = H('b', 'Mid Hospital', 13.40, 77.12)             // ~7 km
const far = H('c', 'Far Hospital', 13.60, 77.12)             // ~29 km
const hospitals = [far, mid, near]

test('haversine: same point is 0, ~111 km per degree latitude', () => {
  assert.equal(haversineKm(13, 77, 13, 77), 0)
  assert.ok(Math.abs(haversineKm(13, 77, 14, 77) - 111.2) < 1)
})

test('sorted by distance, nearest first', () => {
  const r = searchHospitals({ hospitals, resources: [], origin, category: 'All', query: '', minRadiusIdx: 0 })
  assert.deepEqual(r.items.map((h) => h.id), ['a'])           // only 'near' is within 5 km
  assert.equal(r.radiusKm, 5)
  assert.equal(r.nextRadiusKm, 10)                            // next step reveals 'mid'
})

test('radius expands 5 -> 10 -> 20 -> 50 until something is found', () => {
  const onlyFar = searchHospitals({ hospitals: [far], resources: [], origin, category: 'All', query: '', minRadiusIdx: 0 })
  assert.equal(onlyFar.radiusKm, 50)
  assert.equal(onlyFar.expandedFromKm, 5)
  assert.equal(onlyFar.items.length, 1)
  const onlyMid = searchHospitals({ hospitals: [mid], resources: [], origin, category: 'All', query: '', minRadiusIdx: 0 })
  assert.equal(onlyMid.radiusKm, 10)
})

test('nothing within 50 km is reported, not shown as an error', () => {
  const veryFar = H('z', 'Bengaluru Hospital', 12.97, 77.59)
  const r = searchHospitals({ hospitals: [veryFar], resources: [], origin, category: 'All', query: '', minRadiusIdx: 0 })
  assert.equal(r.nothingInRange, true)
  assert.equal(r.items.length, 0)
})

test('manual "search wider" floor is respected', () => {
  const r = searchHospitals({ hospitals, resources: [], origin, category: 'All', query: '', minRadiusIdx: 1 })
  assert.deepEqual(r.items.map((h) => h.id), ['a', 'b'])
  assert.equal(r.radiusKm, 10)
})

test('category filter keeps hospitals with reported beds >= 0 and excludes null (unreported)', () => {
  const resources = [R('a', 'ICU', 0), R('b', 'ICU', 3), R('c', 'ICU', null)]
  const r = searchHospitals({ hospitals, resources, origin, category: 'ICU', query: '', minRadiusIdx: 0 })
  assert.deepEqual(r.items.map((h) => h.id), ['a'])           // 'a' has 0 beds reported within 24h, so it remains visible
  assert.equal(r.radiusKm, 5)
  assert.equal(r.expandedFromKm, null)
  assert.equal(r.hiddenNoBeds, 0)
})

test('unreported (null) is never treated as available', () => {
  const r = searchHospitals({ hospitals: [near], resources: [R('a', 'General', null)], origin, category: 'General', query: '', minRadiusIdx: 0 })
  assert.equal(r.items.length, 0)
})

test('category filter excludes demo beds while allowing hospital_reported, hospital_confirmed, and unknown >= 0', () => {
  const hs = [
    H('demo-h', 'Demo Hospital', 13.338, 77.117),
    H('rep-h', 'Reported Hospital', 13.338, 77.117),
    H('conf-h', 'Confirmed Hospital', 13.338, 77.117),
    H('unk-h', 'Unknown Source Hospital', 13.338, 77.117),
    H('zero-h', 'Zero Hospital', 13.338, 77.117),
    H('null-h', 'Null Hospital', 13.338, 77.117),
  ]
  const rs: Resource[] = [
    { ...R('demo-h', 'ICU', 5), source: 'demo' },
    { ...R('rep-h', 'ICU', 2), source: 'hospital_reported' },
    { ...R('conf-h', 'ICU', 1), source: 'hospital_confirmed' },
    { ...R('unk-h', 'ICU', 3), source: null },
    { ...R('zero-h', 'ICU', 0), source: 'hospital_confirmed' },
    { ...R('null-h', 'ICU', null), source: 'hospital_reported' },
  ]
  const filtered = searchHospitals({ hospitals: hs, resources: rs, origin, category: 'ICU', query: '', minRadiusIdx: 0 })
  assert.deepEqual(filtered.items.map((h) => h.id), ['conf-h', 'rep-h', 'unk-h', 'zero-h'])
  assert.equal(filtered.hiddenNoBeds, 2)

  const all = searchHospitals({ hospitals: [hs[0]], resources: [rs[0]], origin, category: 'All', query: '', minRadiusIdx: 0 })
  assert.deepEqual(all.items.map((h) => h.id), ['demo-h'])
})

test('hasRealReports excludes demo, includes reported/confirmed/unknown/null, and does not require available != null', () => {
  assert.equal(hasRealReports([]), false)
  assert.equal(hasRealReports([{ ...R('a', 'ICU', 5), source: 'demo' }]), false)
  assert.equal(hasRealReports([{ ...R('a', 'ICU', null), source: 'hospital_reported' }]), true)
  assert.equal(hasRealReports([{ ...R('a', 'ICU', null), source: 'hospital_confirmed' }]), true)
  assert.equal(hasRealReports([{ ...R('a', 'ICU', null), source: null }]), true)
  assert.equal(hasRealReports([{ ...R('a', 'ICU', 0), source: 'unknown' }]), true)
})

test('stale bed availability handling in category filter and All view', () => {
  assert.equal(STALE_MINUTES, 1440)
  const now = Date.now()
  const freshAt = new Date(now - 30 * 60_000).toISOString()
  const staleAt = new Date(now - 1441 * 60_000).toISOString()

  const hs = [
    H('fresh-rep', 'Fresh Reported', 13.338, 77.117),
    H('stale-rep', 'Stale Reported', 13.338, 77.117),
    H('fresh-zero', 'Fresh Zero', 13.338, 77.117),
    H('stale-zero', 'Stale Zero', 13.338, 77.117),
    H('demo-h', 'Demo Hospital', 13.338, 77.117),
    H('unk-fresh', 'Unknown Fresh', 13.338, 77.117),
    H('null-avail', 'Null Avail', 13.338, 77.117),
  ]
  const rs: Resource[] = [
    { ...R('fresh-rep', 'ICU', 3), source: 'hospital_reported', updated_at: freshAt },
    { ...R('stale-rep', 'ICU', 5), source: 'hospital_reported', updated_at: staleAt },
    { ...R('fresh-zero', 'ICU', 0), source: 'hospital_reported', updated_at: freshAt },
    { ...R('stale-zero', 'ICU', 0), source: 'hospital_reported', updated_at: staleAt },
    { ...R('demo-h', 'ICU', 4), source: 'demo', updated_at: freshAt },
    { ...R('unk-fresh', 'ICU', 2), source: null, updated_at: freshAt },
    { ...R('null-avail', 'ICU', null), source: 'hospital_reported', updated_at: freshAt },
  ]

  // Category filtering excludes stale, demo, and null availability while keeping 0-available within 24h
  const filtered = searchHospitals({ hospitals: hs, resources: rs, origin, category: 'ICU', query: '', minRadiusIdx: 0, now })
  assert.deepEqual(filtered.items.map((h) => h.id), ['fresh-rep', 'fresh-zero', 'unk-fresh'])
  assert.equal(filtered.hiddenNoBeds, 4)

  // "All" view still shows stale reports (with their resources and timestamps intact)
  const all = searchHospitals({ hospitals: hs, resources: rs, origin, category: 'All', query: '', minRadiusIdx: 0, now })
  assert.equal(all.items.length, 7)
  const staleItem = all.items.find((h) => h.id === 'stale-rep')!
  assert.equal(staleItem.resources[0].available, 5)
  assert.equal(staleItem.resources[0].updated_at, staleAt)
  assert.equal(isStale(staleItem.resources[0].updated_at, now), true)
})

test('service capability is always Not confirmed regardless of hospital name, verified flag, or bed records', () => {
  const verifiedEmergency: Hospital = { ...H('v1', 'City Emergency ICU Maternity Trauma Hospital', 13.338, 77.117), verified: true }
  const unverified: Hospital = { ...H('u1', 'Clinic', 13.338, 77.117), verified: false }
  assert.equal(getServiceCapabilityStatus(verifiedEmergency), 'Not confirmed')
  assert.equal(getServiceCapabilityStatus(unverified), UNCONFIRMED_CAPABILITY_LABEL)

  // hospitals.verified does not grant bed availability in category filtering
  const r = searchHospitals({ hospitals: [verifiedEmergency], resources: [], origin, category: 'ICU', query: '', minRadiusIdx: 0 })
  assert.equal(r.items.length, 0)
  assert.equal(r.nothingInRange, true)
})

test('name search ignores distance and matches address too', () => {
  const r = searchHospitals({ hospitals, resources: [], origin, category: 'All', query: '  far ', minRadiusIdx: 0 })
  assert.deepEqual(r.items.map((h) => h.id), ['c'])
  assert.equal(r.radiusKm, null)
  const byAddr = searchHospitals({ hospitals: [H('d', 'X', 13.3, 77.1, 'Sira Gate road')], resources: [], origin, category: 'All', query: 'sira gate', minRadiusIdx: 0 })
  assert.equal(byAddr.items.length, 1)
})

test('without a location, all hospitals are listed alphabetically-stable with no distance', () => {
  const r = searchHospitals({ hospitals, resources: [], origin: null, category: 'All', query: '', minRadiusIdx: 0 })
  assert.equal(r.items.length, 3)
  assert.ok(r.items.every((h) => h.distanceKm === null))
})

test('realtime merge keeps the filter-independent list correct (INSERT / UPDATE / DELETE)', () => {
  let list = [R('a', 'ICU', 1, 'r1')]
  list = applyResourceChange(list, { eventType: 'UPDATE', new: { id: 'r1', available: 7 }, old: { id: 'r1' } })
  assert.equal(list[0].available, 7)
  assert.equal(list[0].hospital_id, 'a')                      // partial payload merged, not replaced
  list = applyResourceChange(list, { eventType: 'INSERT', new: R('b', 'General', 2, 'r2'), old: {} })
  assert.equal(list.length, 2)
  list = applyResourceChange(list, { eventType: 'DELETE', new: {}, old: { id: 'r1' } })
  assert.deepEqual(list.map((r) => r.id), ['r2'])
})

test('freshness and source labels', () => {
  const now = Date.now()
  assert.equal(isStale(new Date(now - 1439 * 60_000).toISOString(), now), false)
  assert.equal(isStale(new Date(now - 1441 * 60_000).toISOString(), now), true)
  assert.equal(normalizeSource('hospital_reported'), 'hospital_reported')
  assert.equal(normalizeSource('hospital'), 'unknown')        // old code's wrong value is no longer mistaken for real data
  assert.equal(normalizeSource(null), 'unknown')
})

// ── admin overview ─────────────────────────────────────────────────────────────
import { buildOverview, validateHospitalForm } from '../src/lib/adminStats.ts'

test('admin overview: status, bed totals exclude demo data, unreported and no-staff counted', () => {
  const old = new Date(Date.now() - 25 * 3600_000).toISOString()
  const hs = [H('a', 'A', 13.3, 77.1), H('b', 'B', 13.3, 77.1), H('c', 'C', 13.3, 77.1), H('d', 'D', 13.3, 77.1)]
  const rs: Resource[] = [
    R('a', 'ICU', 2),                                                            // fresh, real
    { ...R('b', 'ICU', 4), updated_at: old },                                   // stale, real
    { ...R('c', 'ICU', 9), source: 'demo' },                                    // demo only
    R('d', 'ICU', null),                                                        // unreported
  ]
  const o = buildOverview(hs, rs, ['a'])
  assert.deepEqual(o.counts, { reporting: 1, stale: 1, demo_only: 1, unreported: 1 })
  assert.equal(o.totalHospitals, 4)
  assert.equal(o.noStaff, 3)
  const icu = o.beds.find((b) => b.category === 'ICU')!
  assert.equal(icu.available, 6)                                                // 2 + 4, demo 9 excluded
  assert.equal(icu.total, 20)
})

test('hospital form validation rejects bad input', () => {
  const ok = { name: 'Test', address: 'x', phone: '+91 98455 88925', lat: '13.3379', lng: '77.1173' }
  assert.equal(validateHospitalForm(ok).ok, true)
  assert.equal(validateHospitalForm({ ...ok, name: ' ' }).ok, false)
  assert.equal(validateHospitalForm({ ...ok, lat: '77.1', lng: '13.3' }).ok, false)   // swapped
  assert.equal(validateHospitalForm({ ...ok, lat: 'abc' }).ok, false)
  assert.equal(validateHospitalForm({ ...ok, phone: 'call me' }).ok, false)
  assert.equal(validateHospitalForm({ ...ok, phone: '' }).ok, true)
})

// ── staff bed-reporting validation ──────────────────────────────────────────────
import {
  CONFLICT_MSG, CAPACITY_MISMATCH_MSG,
  classifyConstraintFailureRefresh, classifyZeroRowRefresh,
  hasRowChanged, parseBedInt, validateBedCountUpdate, validateCapacityEdit, validateCategoryName, validateCategoryRename, validateCategorySetup,
} from '../src/lib/staffValidation.ts'

test('staff bed validation rejects negative, non-integer, and available > total', () => {
  assert.equal(parseBedInt('0'), 0)
  assert.equal(parseBedInt('12'), 12)
  assert.equal(parseBedInt('-1'), null)
  assert.equal(parseBedInt('3.5'), null)
  assert.equal(parseBedInt('1e3'), null)
  assert.equal(parseBedInt(''), null)

  assert.equal(validateBedCountUpdate(0, 0).ok, true)
  assert.equal(validateBedCountUpdate(5, 10).ok, true)
  assert.equal(validateBedCountUpdate(-1, 10).ok, false)
  assert.equal(validateBedCountUpdate(11, 10).ok, false)
  assert.equal(validateBedCountUpdate(0, -1).ok, false)
  assert.equal(validateBedCountUpdate(2.5, 10).ok, false)

  assert.deepEqual(validateCategorySetup('10', '4'), { ok: true, total: 10, available: 4 })
  assert.equal(validateCategorySetup('10', '11').ok, false)
  assert.equal(validateCategorySetup('-5', '0').ok, false)
  assert.equal(validateCategorySetup('10.5', '2').ok, false)
  assert.equal(validateCategorySetup('', '2').ok, false)
})

test('hasRowChanged detects concurrent changes to updated_at, total, or available', () => {
  const base = { updated_at: '2026-12-02T10:00:00Z', total: 10, available: 4 }
  assert.equal(hasRowChanged(base, { ...base }), false)
  assert.equal(hasRowChanged(base, { ...base, updated_at: '2026-12-02T10:01:00Z' }), true)
  assert.equal(hasRowChanged(base, { ...base, total: 8 }), true)
  assert.equal(hasRowChanged(base, { ...base, available: 3 }), true)
  assert.equal(hasRowChanged({ ...base, available: null }, { ...base, available: 0 }), true)
  assert.ok(CONFLICT_MSG.includes('Another staff session changed this category'))
  assert.ok(CAPACITY_MISMATCH_MSG.length > 0)
})

test('refresh error classification handles authFailed, netFailed, missing row, and success separately', () => {
  const prev = { updated_at: '2026-12-02T10:00:00Z', total: 10, available: 4 }
  const msgs = {
    capacityMismatch: CAPACITY_MISMATCH_MSG,
    conflict: CONFLICT_MSG,
    network: 'NET_ERR',
    notSaved: 'NOT_SAVED',
  }

  assert.equal(classifyConstraintFailureRefresh({ row: null, authFailed: true, netFailed: false }, msgs), 'auth')
  assert.deepEqual(classifyConstraintFailureRefresh({ row: null, authFailed: false, netFailed: true }, msgs), { message: 'NET_ERR' })
  assert.deepEqual(classifyConstraintFailureRefresh({ row: null, authFailed: false, netFailed: false }, msgs), { message: 'NOT_SAVED' })
  assert.deepEqual(classifyConstraintFailureRefresh({ row: { ...prev, total: 3 }, authFailed: false, netFailed: false }, msgs), { message: CAPACITY_MISMATCH_MSG })

  assert.equal(classifyZeroRowRefresh(prev, { row: null, authFailed: true, netFailed: false }, msgs), 'auth')
  assert.deepEqual(classifyZeroRowRefresh(prev, { row: null, authFailed: false, netFailed: true }, msgs), { message: 'NET_ERR' })
  assert.deepEqual(classifyZeroRowRefresh(prev, { row: null, authFailed: false, netFailed: false }, msgs), { message: 'NOT_SAVED' })
  assert.deepEqual(classifyZeroRowRefresh(prev, { row: { ...prev }, authFailed: false, netFailed: false }, msgs), { message: 'NOT_SAVED' })
  assert.deepEqual(classifyZeroRowRefresh(prev, { row: { ...prev, available: 2, updated_at: '2026-12-02T10:01:00Z' }, authFailed: false, netFailed: false }, msgs), { message: CONFLICT_MSG })
})

test('timestamp freshness classification, category filtering, All view, and relative time formatting', () => {
  const now = Date.now()
  const at1440 = new Date(now - 1440 * 60_000).toISOString()
  const at1441 = new Date(now - 1441 * 60_000).toISOString()
  const future = new Date(now + 10 * 60_000).toISOString()

  assert.equal(getFreshness(at1440, now), 'fresh')
  assert.equal(getFreshness(at1441, now), 'stale')
  assert.equal(getFreshness('', now), 'unknown')
  assert.equal(getFreshness('not-a-date', now), 'unknown')
  assert.equal(getFreshness(null, now), 'unknown')
  assert.equal(getFreshness(undefined, now), 'unknown')
  assert.equal(getFreshness(future, now), 'unknown')

  assert.equal(isStale(at1440, now), false)
  assert.equal(isStale(at1441, now), true)
  assert.equal(isStale('', now), false)
  assert.equal(isStale(future, now), false)

  // formatRelativeTime never returns NaN or Invalid Date
  for (const bad of ['', 'not-a-date', null, undefined, future]) {
    const out = formatRelativeTime(bad, now)
    assert.equal(out, null)
  }
  const rel1440 = formatRelativeTime(at1440, now)
  assert.equal(rel1440, '24h ago')
  assert.ok(!rel1440!.includes('NaN'))

  // Category filtering rejects unknown/invalid/future/stale timestamps while All preserves them
  const hs = [
    H('h-1440', 'Boundary 1440', 13.338, 77.117),
    H('h-1441', 'Stale 1441', 13.338, 77.117),
    H('h-empty', 'Empty Ts', 13.338, 77.117),
    H('h-bad', 'Bad Ts', 13.338, 77.117),
    H('h-null', 'Null Ts', 13.338, 77.117),
    H('h-future', 'Future Ts', 13.338, 77.117),
  ]
  const rs: Resource[] = [
    { ...R('h-1440', 'ICU', 2), updated_at: at1440 },
    { ...R('h-1441', 'ICU', 2), updated_at: at1441 },
    { ...R('h-empty', 'ICU', 2), updated_at: '' },
    { ...R('h-bad', 'ICU', 2), updated_at: 'invalid' },
    { ...R('h-null', 'ICU', 2), updated_at: null as unknown as string },
    { ...R('h-future', 'ICU', 2), updated_at: future },
  ]

  const filtered = searchHospitals({ hospitals: hs, resources: rs, origin, category: 'ICU', query: '', minRadiusIdx: 0, now })
  assert.deepEqual(filtered.items.map((h) => h.id), ['h-1440'])
  assert.equal(filtered.hiddenNoBeds, 5)

  const all = searchHospitals({ hospitals: hs, resources: rs, origin, category: 'All', query: '', minRadiusIdx: 0, now })
  assert.equal(all.items.length, 6)
})

test('validateCapacityEdit handles valid correction, confirmation, bounds, NULL availability, and rejects bad input', () => {
  // Valid total correction with non-NULL availability and confirmation
  assert.deepEqual(
    validateCapacityEdit('25', '6', { wasAvailableNull: false, confirmedAvailable: true }),
    { ok: true, total: 25, available: 6 },
  )

  // Missing explicit confirmation when availability is non-NULL must be rejected
  assert.equal(
    validateCapacityEdit('25', '6', { wasAvailableNull: false, confirmedAvailable: false }).ok,
    false,
  )

  // Total below available must be rejected (never silently reduced)
  assert.equal(
    validateCapacityEdit('5', '6', { wasAvailableNull: false, confirmedAvailable: true }).ok,
    false,
  )

  // Negative, decimal, and > 9999 values rejected
  assert.equal(validateCapacityEdit('-1', '0', { wasAvailableNull: false, confirmedAvailable: true }).ok, false)
  assert.equal(validateCapacityEdit('10', '-1', { wasAvailableNull: false, confirmedAvailable: true }).ok, false)
  assert.equal(validateCapacityEdit('10.5', '2', { wasAvailableNull: false, confirmedAvailable: true }).ok, false)
  assert.equal(validateCapacityEdit('10', '2.5', { wasAvailableNull: false, confirmedAvailable: true }).ok, false)
  assert.equal(validateCapacityEdit('10000', '2', { wasAvailableNull: false, confirmedAvailable: true }).ok, false)

  // NULL availability preserved when available is blank (no confirmation required)
  assert.deepEqual(
    validateCapacityEdit('30', '', { wasAvailableNull: true, confirmedAvailable: false }),
    { ok: true, total: 30, available: null },
  )

  // Non-NULL availability cannot be silently cleared to blank
  assert.equal(
    validateCapacityEdit('30', '', { wasAvailableNull: false, confirmedAvailable: true }).ok,
    false,
  )

  // Concurrent capacity/timestamp change triggers conflict classification
  const prev = { updated_at: '2026-12-03T10:00:00Z', total: 20, available: 5 }
  const remoteChanged = { updated_at: '2026-12-03T10:01:00Z', total: 18, available: 5 }
  assert.equal(hasRowChanged(prev, remoteChanged), true)
  assert.deepEqual(
    classifyZeroRowRefresh(prev, { row: remoteChanged, authFailed: false, netFailed: false }, {
      conflict: CONFLICT_MSG,
      network: 'NET',
      notSaved: 'NOT_SAVED',
    }),
    { message: CONFLICT_MSG },
  )
})

test('validateCategoryName trims, collapses whitespace, enforces 2-60 chars, and blocks case-insensitive duplicates', () => {
  assert.deepEqual(validateCategoryName('  Maternity  ', ['General', 'ICU']), { ok: true, category: 'Maternity' })
  assert.deepEqual(validateCategoryName('Emergency   observation', ['General']), { ok: true, category: 'Emergency observation' })

  // Blank, <2 chars, >60 chars
  assert.equal(validateCategoryName('', []).ok, false)
  assert.equal(validateCategoryName('   ', []).ok, false)
  assert.equal(validateCategoryName('A', []).ok, false)
  assert.equal(validateCategoryName('X'.repeat(61), []).ok, false)
  assert.equal(validateCategoryName('X'.repeat(60), []).ok, true)

  // Case-insensitive & whitespace duplicates
  assert.equal(validateCategoryName('maternity', ['Maternity']).ok, false)
  assert.equal(validateCategoryName('  icu ', ['ICU']).ok, false)
  assert.equal(validateCategoryName('emergency  observation', ['Emergency observation']).ok, false)
})

test('custom categories sort after standard categories, appear in active chips only when fresh >= 0, and do not imply capability', () => {
  const now = Date.now()
  const freshAt = new Date(now - 10 * 60_000).toISOString()
  const staleAt = new Date(now - 1500 * 60_000).toISOString()

  const sorted = sortByCategoryOrder([
    { category: 'Paediatric' },
    { category: 'ICU' },
    { category: 'Dialysis' },
    { category: 'General' },
    { category: 'Maternity' },
    { category: 'Special' },
  ])
  assert.deepEqual(sorted.map((x) => x.category), ['General', 'Special', 'ICU', 'Dialysis', 'Maternity', 'Paediatric'])

  const hMat = { ...H('h-mat', 'Maternity Care', 13.338, 77.117), verified: true }
  const hStale = H('h-stale', 'Stale Dialysis', 13.338, 77.117)
  const hDemo = H('h-demo', 'Demo Neonatal', 13.338, 77.117)
  const rs: Resource[] = [
    { ...R('h-mat', 'Maternity', 4), updated_at: freshAt, source: 'hospital_reported' },
    { ...R('h-mat', 'General', 5), updated_at: freshAt, source: 'hospital_reported' },
    { ...R('h-stale', 'Dialysis', 3), updated_at: staleAt, source: 'hospital_reported' },
    { ...R('h-demo', 'Neonatal', 2), updated_at: freshAt, source: 'demo' },
  ]

  // Only fresh, non-demo, >= 0 custom categories are added to filter chips
  assert.deepEqual(
    getActiveFilterCategories(rs, now),
    ['All', 'General', 'Semi-special', 'Special', 'ICU', 'Maternity'],
  )

  // Filtering by custom category works, while standard categories still work
  const matOnly = searchHospitals({ hospitals: [hMat, hStale, hDemo], resources: rs, origin, category: 'Maternity', query: '', minRadiusIdx: 0, now })
  assert.deepEqual(matOnly.items.map((h) => h.id), ['h-mat'])

  const genOnly = searchHospitals({ hospitals: [hMat, hStale, hDemo], resources: rs, origin, category: 'General', query: '', minRadiusIdx: 0, now })
  assert.deepEqual(genOnly.items.map((h) => h.id), ['h-mat'])

  // Custom categories never imply verified medical capability
  assert.equal(getServiceCapabilityStatus(hMat), UNCONFIRMED_CAPABILITY_LABEL)

  // Admin stats include custom categories alongside standard categories
  const overview = buildOverview([hMat, hStale, hDemo], rs, [], now)
  const matRow = overview.beds.find((b) => b.category === 'Maternity')
  assert.deepEqual(matRow, { category: 'Maternity', total: 10, available: 4, hospitals: 1 })
  assert.equal(overview.beds.some((b) => b.category === 'Neonatal'), false) // demo excluded
})

test('validateCategoryRename allows case-only fixes, requires confirmation for non-NULL availability, and rejects duplicates', () => {
  // Case-only fix allowed
  assert.deepEqual(
    validateCategoryRename('  ICU ', ['General', 'icu', 'Maternity'], 'icu', {
      wasAvailableNull: false,
      confirmedAvailable: true,
    }),
    { ok: true, category: 'ICU' },
  )

  // Valid rename to new name
  assert.deepEqual(
    validateCategoryRename('Maternity Ward', ['General', 'Maternity'], 'Maternity', {
      wasAvailableNull: false,
      confirmedAvailable: true,
    }),
    { ok: true, category: 'Maternity Ward' },
  )

  // Duplicate against another category rejected
  assert.equal(
    validateCategoryRename('general', ['General', 'Maternity'], 'Maternity', {
      wasAvailableNull: false,
      confirmedAvailable: true,
    }).ok,
    false,
  )

  // Missing confirmation when availability is non-NULL rejected
  assert.equal(
    validateCategoryRename('Maternity Ward', ['Maternity'], 'Maternity', {
      wasAvailableNull: false,
      confirmedAvailable: false,
    }).ok,
    false,
  )

  // NULL availability does not require confirmation
  assert.deepEqual(
    validateCategoryRename('Maternity Ward', ['Maternity'], 'Maternity', {
      wasAvailableNull: true,
      confirmedAvailable: false,
    }),
    { ok: true, category: 'Maternity Ward' },
  )
})

test('clock-skew freshness: +15s ahead is fresh, >60s ahead is unknown, stale/demo remain excluded', () => {
  const now = Date.now()
  const plus15s = new Date(now + 15_000).toISOString()
  const plus61s = new Date(now + 61_000).toISOString()
  const staleAt = new Date(now - 1445 * 60_000).toISOString()

  assert.equal(getFreshness(plus15s, now), 'fresh')
  assert.equal(formatRelativeTime(plus15s, now), 'just now')
  assert.equal(getFreshness(plus61s, now), 'unknown')
  assert.equal(formatRelativeTime(plus61s, now), null)
  assert.equal(getFreshness(staleAt, now), 'stale')

  const hs = [
    H('h-15s', 'Clock Skew 15s', 13.338, 77.117),
    H('h-61s', 'Future 61s', 13.338, 77.117),
    H('h-stale', 'Stale', 13.338, 77.117),
    H('h-demo', 'Demo', 13.338, 77.117),
  ]
  const rs: Resource[] = [
    { ...R('h-15s', 'Maternity', 3), updated_at: plus15s, source: 'hospital_reported' },
    { ...R('h-61s', 'Maternity', 3), updated_at: plus61s, source: 'hospital_reported' },
    { ...R('h-stale', 'Maternity', 3), updated_at: staleAt, source: 'hospital_reported' },
    { ...R('h-demo', 'Maternity', 3), updated_at: plus15s, source: 'demo' },
  ]

  const filtered = searchHospitals({ hospitals: hs, resources: rs, origin, category: 'Maternity', query: '', minRadiusIdx: 0, now })
  assert.deepEqual(filtered.items.map((h) => h.id), ['h-15s'])
})

test('applyResourceChange handles INSERT, UPDATE (rename), DELETE, and conflict detection catches concurrent rename', () => {
  const r1: Resource = { ...R('h1', 'Maternity', 4, 'r-1'), updated_at: '2026-12-04T01:00:00Z' }
  const afterInsert = applyResourceChange([], { eventType: 'INSERT', new: r1, old: {} })
  assert.equal(afterInsert.length, 1)
  assert.equal(afterInsert[0].category, 'Maternity')

  const r1Renamed: Resource = { ...r1, category: 'Maternity Ward', updated_at: '2026-12-04T01:02:00Z' }
  const afterUpdate = applyResourceChange(afterInsert, { eventType: 'UPDATE', new: r1Renamed, old: r1 })
  assert.equal(afterUpdate.length, 1)
  assert.equal(afterUpdate[0].category, 'Maternity Ward')

  const afterDelete = applyResourceChange(afterUpdate, { eventType: 'DELETE', new: {}, old: { id: 'r-1' } })
  assert.equal(afterDelete.length, 0)

  // Concurrent rename or delete conflict
  assert.equal(hasRowChanged(r1, r1Renamed), true)
  assert.deepEqual(
    classifyZeroRowRefresh(r1, { row: r1Renamed, authFailed: false, netFailed: false }, {
      conflict: CONFLICT_MSG,
      network: 'NET',
      notSaved: 'NOT_SAVED',
    }),
    { message: CONFLICT_MSG },
  )

  // Rename panel snapshot check: detects concurrent changes to category, total, available, or updated_at
  const snapshot = { id: 'r-1', updated_at: '2026-12-04T01:00:00Z', total: 10, available: 4, category: 'Maternity' }
  assert.equal(hasRowChanged(snapshot, { ...snapshot }), false)
  assert.equal(hasRowChanged(snapshot, { ...snapshot, category: 'Paediatric' }), true)
  assert.equal(hasRowChanged(snapshot, { ...snapshot, total: 12 }), true)
  assert.equal(hasRowChanged(snapshot, { ...snapshot, available: 3 }), true)
  assert.equal(hasRowChanged(snapshot, { ...snapshot, available: null }), true)
})

test('24-hour confirmation policy: 3h and 23h fresh, 24h boundary, >24h outdated, 0-available & custom categories visible, demo excluded', () => {
  const now = Date.now()
  const at3h = new Date(now - 3 * 3600_000).toISOString()
  const at23h = new Date(now - 23 * 3600_000).toISOString()
  const at24h = new Date(now - 24 * 3600_000).toISOString()
  const over24h = new Date(now - (24 * 3600_000 + 1)).toISOString()
  const future60s = new Date(now + 60_000).toISOString()
  const future61s = new Date(now + 61_000).toISOString()

  assert.equal(getFreshness(at3h, now), 'fresh')
  assert.equal(isStale(at3h, now), false)
  assert.equal(getFreshness(at23h, now), 'fresh')
  assert.equal(isStale(at23h, now), false)
  assert.equal(getFreshness(at24h, now), 'fresh')
  assert.equal(isStale(at24h, now), false)
  assert.equal(getFreshness(over24h, now), 'stale')
  assert.equal(isStale(over24h, now), true)
  assert.equal(getFreshness(future60s, now), 'fresh')
  assert.equal(getFreshness(future61s, now), 'unknown')

  const hs = [
    H('h-3h', 'Three Hours', 13.338, 77.117),
    H('h-23h', 'Twenty Three Hours', 13.338, 77.117),
    H('h-0beds', 'Zero Available', 13.338, 77.117),
    H('h-old', 'Over 24h', 13.338, 77.117),
    H('h-demo', 'Demo Only', 13.338, 77.117),
  ]
  const rs: Resource[] = [
    { ...R('h-3h', 'General', 4), source: 'hospital_reported', updated_at: at3h },
    { ...R('h-23h', 'General', 2), source: 'hospital_confirmed', updated_at: at23h },
    { ...R('h-0beds', 'General', 0), source: 'hospital_reported', updated_at: at23h },
    { ...R('h-0beds', 'Dialysis', 0), source: 'hospital_reported', updated_at: at3h },
    { ...R('h-old', 'General', 5), source: 'hospital_reported', updated_at: over24h },
    { ...R('h-demo', 'Demo Custom', 8), source: 'demo', updated_at: at3h },
  ]

  // Standard and zero-available custom categories within 24h remain in active filters; demo never appears
  const filters = getActiveFilterCategories(rs, now)
  assert.ok(filters.includes('General'))
  assert.ok(filters.includes('Dialysis'))
  assert.ok(!filters.includes('Demo Custom'))

  // 3h, 23h, and 0-available reports remain visible under category filter; >24h and demo do not
  const genSearch = searchHospitals({ hospitals: hs, resources: rs, origin, category: 'General', query: '', minRadiusIdx: 0, now })
  assert.deepEqual(genSearch.items.map((h) => h.id), ['h-3h', 'h-23h', 'h-0beds'])
  assert.equal(genSearch.items.find((h) => h.id === 'h-0beds')?.resources[0].available, 0)

  const customSearch = searchHospitals({ hospitals: hs, resources: rs, origin, category: 'Dialysis', query: '', minRadiusIdx: 0, now })
  assert.deepEqual(customSearch.items.map((h) => h.id), ['h-0beds'])

  // Demo source remains 'demo', never hospital_confirmed
  assert.equal(normalizeSource('demo'), 'demo')
})

test('24-hour staff confirmation preserves counts and rejects concurrent updates', () => {
  const prev = { id: 'r-stale', updated_at: '2026-12-03T08:00:00Z', total: 10, available: 4, category: 'General' }
  // Confirming same row when unchanged succeeds cleanly without altering counts
  assert.equal(hasRowChanged(prev, { ...prev }), false)
  // Concurrent edit by another staff member is rejected instead of overwriting
  assert.deepEqual(
    classifyZeroRowRefresh(
      prev,
      { row: { ...prev, available: 2, updated_at: '2026-12-04T09:00:00Z' }, authFailed: false, netFailed: false },
      { conflict: CONFLICT_MSG, network: 'NET', notSaved: 'NOT_SAVED' },
    ),
    { message: CONFLICT_MSG },
  )
})

test('equipment kind handling: normalizeKind, presets exclude CPR, excluded from bed filters and bed totals, cross-kind name uniqueness', () => {
  assert.equal(normalizeKind(undefined), 'bed')
  assert.equal(normalizeKind(null), 'bed')
  assert.equal(normalizeKind('bed'), 'bed')
  assert.equal(normalizeKind('equipment'), 'equipment')

  assert.deepEqual([...EQUIPMENT_PRESETS], [
    'Ventilator',
    'Oxygen cylinder',
    'Defibrillator',
    'Cardiac monitor',
    'Suction machine',
    'Infusion pump',
    'ECG machine',
    'Ambulance',
  ])
  assert.ok(!EQUIPMENT_PRESETS.some((p) => p.toLowerCase().includes('cpr')))

  const now = Date.now()
  const freshAt = new Date(now - 10 * 60_000).toISOString()
  const hs = [H('h-eq', 'Equip Hospital', 13.338, 77.117)]
  const rs: Resource[] = [
    { ...R('h-eq', 'General', 4), kind: 'bed', updated_at: freshAt },
    { ...R('h-eq', 'Ventilator', 3), kind: 'equipment', updated_at: freshAt },
    { ...R('h-eq', 'ICU', 2), updated_at: freshAt }, // missing kind defaults to 'bed'
  ]

  // Equipment never appears in bed filter chips
  const chips = getActiveFilterCategories(rs, now)
  assert.ok(!chips.includes('Ventilator'))

  // Bed search by equipment name does not match equipment rows
  const ventSearch = searchHospitals({ hospitals: hs, resources: rs, origin, category: 'Ventilator', query: '', minRadiusIdx: 0, now })
  assert.equal(ventSearch.items.length, 0)

  // Admin overview keeps beds and equipment totals separate
  const overview = buildOverview(hs, rs, ['h-eq'], now)
  assert.equal(overview.beds.find((b) => b.category === 'General')?.available, 4)
  assert.equal(overview.beds.find((b) => b.category === 'ICU')?.available, 2)
  assert.ok(!overview.beds.some((b) => b.category === 'Ventilator'))
  assert.deepEqual(overview.equipment, [{ category: 'Ventilator', total: 10, available: 3, hospitals: 1 }])

  // Cross-kind case-insensitive name uniqueness
  assert.equal(validateCategoryName('ventilator', ['General', 'Ventilator']).ok, false)
  assert.equal(validateCategoryName('icu', ['ICU', 'Ventilator']).ok, false)
})
