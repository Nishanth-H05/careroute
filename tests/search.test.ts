// Unit tests for src/lib/search.ts – run with: npx tsx --test tests/search.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  searchHospitals, applyResourceChange, haversineKm, isStale, normalizeSource,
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

test('category filter keeps only hospitals with beds > 0 and counts the hidden ones', () => {
  const resources = [R('a', 'ICU', 0), R('b', 'ICU', 3), R('c', 'ICU', null)]
  const r = searchHospitals({ hospitals, resources, origin, category: 'ICU', query: '', minRadiusIdx: 0 })
  assert.deepEqual(r.items.map((h) => h.id), ['b'])           // 'a' has 0, so radius expands to reach 'b'
  assert.equal(r.radiusKm, 10)
  assert.equal(r.expandedFromKm, 5)
  assert.equal(r.hiddenNoBeds, 1)                             // 'a' is in range but has no ICU bed reported
})

test('unreported (null) is never treated as available', () => {
  const r = searchHospitals({ hospitals: [near], resources: [R('a', 'General', null)], origin, category: 'General', query: '', minRadiusIdx: 0 })
  assert.equal(r.items.length, 0)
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
  assert.equal(isStale(new Date(now - 119 * 60_000).toISOString(), now), false)
  assert.equal(isStale(new Date(now - 121 * 60_000).toISOString(), now), true)
  assert.equal(normalizeSource('hospital_reported'), 'hospital_reported')
  assert.equal(normalizeSource('hospital'), 'unknown')        // old code's wrong value is no longer mistaken for real data
  assert.equal(normalizeSource(null), 'unknown')
})

// ── admin overview ─────────────────────────────────────────────────────────────
import { buildOverview, validateHospitalForm } from '../src/lib/adminStats.ts'

test('admin overview: status, bed totals exclude demo data, unreported and no-staff counted', () => {
  const old = new Date(Date.now() - 5 * 3600_000).toISOString()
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
