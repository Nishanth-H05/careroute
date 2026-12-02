// Staff dashboard – protected page; staff update bed counts for THEIR hospital only.
// Security model: Row Level Security in Supabase decides what a staff account may touch.
// The browser never sets timestamps or the data source: database triggers set updated_at = now()
// and force source = 'hospital_reported' for every signed-in staff write.
import { useEffect, useState, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import RequireAuth from '../components/RequireAuth'
import { CATEGORIES, STALE_MINUTES, isStale, minutesSince, normalizeSource } from '../lib/search'

interface Resource {
  id: string
  hospital_id: string
  category: string
  available: number | null
  total: number
  updated_at: string
  source: string | null
}

const COLS = 'id, hospital_id, category, available, total, updated_at, source'
const MAX_BEDS = 9999

function timeAgo(iso: string): string {
  const mins = minutesSince(iso)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hrs = Math.floor(mins / 60)
  return `${hrs} hr ago`
}

/** Strict whole-number parser: "3" ok, "3.5", "-1", "1e3", "" and " " are rejected. */
function parseCount(text: string, max: number): number | null {
  if (!/^\d{1,5}$/.test(text.trim())) return null
  const n = Number(text.trim())
  return n >= 0 && n <= max ? n : null
}

function byCategoryOrder(a: Resource, b: Resource): number {
  return CATEGORIES.indexOf(a.category as never) - CATEGORIES.indexOf(b.category as never)
}

/** True when a Supabase error means the login has expired / is invalid. */
function isAuthProblem(err: { message?: string; code?: string; status?: number } | null): boolean {
  if (!err) return false
  return err.status === 401 || err.code === 'PGRST301' || /jwt|expired|not authenticated/i.test(err.message ?? '')
}

const NOT_SAVED = 'Not saved. You may not have permission, or your session expired. Sign in again.'
const NETWORK = 'Save failed. Check your connection and try again.'

// ─── Single bed-category row ────────────────────────────────────────────────

interface RowProps {
  resource: Resource
  isSaving: boolean
  error: string | undefined
  justSaved: boolean
  onSetCount: (resource: Resource, count: number) => void
}

function BedRow({ resource, isSaving, error, justSaved, onSetCount }: RowProps) {
  const [draft, setDraft] = useState('')
  const isUnreported = resource.available === null
  const stale = !isUnreported && isStale(resource.updated_at)
  const draftNum = parseCount(draft, resource.total)
  const draftBad = draft.trim() !== '' && draftNum === null
  const source = normalizeSource(resource.source)

  function submitDraft() {
    if (draftNum === null) return
    onSetCount(resource, draftNum)
    setDraft('')
  }

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-white font-semibold text-lg sm:text-xl flex-1">{resource.category}</h2>
        {stale && (
          <span className="text-xs font-bold bg-red-600 text-white rounded-full px-3 py-1 leading-tight">
            Stale – please update
          </span>
        )}
      </div>

      {isUnreported ? (
        <p className="text-slate-400 text-sm italic">Not reported yet</p>
      ) : (
        <div className="flex flex-wrap items-baseline gap-3">
          <span className="text-4xl font-bold text-cyan-300 tabular-nums leading-none">
            {resource.available}
            <span className="text-slate-400 text-xl font-normal"> / {resource.total}</span>
          </span>
          <span className="text-slate-400 text-xs">
            Updated {timeAgo(resource.updated_at)}
            {source === 'hospital_reported' ? ' · shown to patients as “Reported by hospital”' : ''}
          </span>
        </div>
      )}

      {error && (
        <p role="alert" className="text-red-200 text-sm font-medium bg-red-950/60 border border-red-700 rounded-lg px-4 py-2">
          {error}
        </p>
      )}
      {justSaved && !error && (
        <p role="status" className="text-emerald-300 text-sm font-semibold">
          ✓ Saved – patients can see this now
        </p>
      )}

      {!isUnreported && (
        <div className="flex gap-3">
          <button
            aria-label={`Decrease ${resource.category}`}
            disabled={isSaving || (resource.available ?? 0) <= 0}
            onClick={() => onSetCount(resource, (resource.available ?? 0) - 1)}
            className="flex-1 min-h-14 h-14 sm:h-16 text-3xl font-bold rounded-2xl bg-slate-700 hover:bg-slate-600 text-white disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-cyan-500 focus-visible:outline-offset-2 transition-colors active:scale-95"
          >
            −
          </button>
          <button
            aria-label={`Increase ${resource.category}`}
            disabled={isSaving || (resource.available ?? 0) >= resource.total}
            onClick={() => onSetCount(resource, (resource.available ?? 0) + 1)}
            className="flex-1 min-h-14 h-14 sm:h-16 text-3xl font-bold rounded-2xl bg-cyan-700 hover:bg-cyan-600 text-white disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-cyan-500 focus-visible:outline-offset-2 transition-colors active:scale-95"
          >
            +
          </button>
        </div>
      )}

      <div className="flex gap-3 items-end">
        <div className="flex flex-col gap-1 flex-1">
          <label htmlFor={`count-${resource.id}`} className="text-xs text-slate-400 font-medium">
            {isUnreported ? 'Current count' : 'Or type exact number'} (0 – {resource.total})
          </label>
          <input
            id={`count-${resource.id}`}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') submitDraft() }}
            disabled={isSaving}
            placeholder="0"
            aria-invalid={draftBad}
            className="w-full rounded-xl border border-slate-700 bg-slate-800 text-white px-4 py-3 text-lg tabular-nums focus-visible:outline-2 focus-visible:outline-cyan-500 focus-visible:outline-offset-2 disabled:opacity-50"
          />
          {draftBad && (
            <span className="text-xs text-red-300">
              Enter a whole number from 0 to {resource.total}.
            </span>
          )}
        </div>
        <button
          onClick={submitDraft}
          disabled={isSaving || draftNum === null}
          className="h-14 px-5 rounded-xl font-semibold text-sm bg-cyan-700 hover:bg-cyan-600 text-white disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-cyan-500 focus-visible:outline-offset-2 transition-colors"
        >
          {isSaving ? 'Saving…' : isUnreported ? 'Save count' : 'Set'}
        </button>
      </div>
    </div>
  )
}

// ─── Add a bed category the hospital has not set up yet ──────────────────────

function SetupRow({ category, busy, error, onCreate }: {
  category: string
  busy: boolean
  error: string | undefined
  onCreate: (category: string, total: number, available: number) => void
}) {
  const [total, setTotal] = useState('')
  const [avail, setAvail] = useState('')
  const t = parseCount(total, MAX_BEDS)
  const a = t === null ? null : parseCount(avail, t)
  const bad = (total.trim() !== '' && t === null) || (avail.trim() !== '' && a === null)

  return (
    <div className="bg-slate-900/60 border border-dashed border-slate-700 rounded-2xl p-4 flex flex-col gap-3">
      <h2 className="text-slate-200 font-semibold text-lg">{category} <span className="text-slate-400 text-sm font-normal">– not set up yet</span></h2>
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={`t-${category}`} className="text-xs text-slate-400 font-medium">Total beds</label>
          <input id={`t-${category}`} type="text" inputMode="numeric" value={total} onChange={(e) => setTotal(e.target.value)} disabled={busy}
            className="rounded-xl border border-slate-700 bg-slate-800 text-white px-4 py-3 text-lg tabular-nums focus-visible:outline-2 focus-visible:outline-cyan-500" />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`a-${category}`} className="text-xs text-slate-400 font-medium">Free right now</label>
          <input id={`a-${category}`} type="text" inputMode="numeric" value={avail} onChange={(e) => setAvail(e.target.value)} disabled={busy}
            className="rounded-xl border border-slate-700 bg-slate-800 text-white px-4 py-3 text-lg tabular-nums focus-visible:outline-2 focus-visible:outline-cyan-500" />
        </div>
      </div>
      {bad && <p className="text-xs text-red-300">Whole numbers only; free beds cannot be more than total beds.</p>}
      {error && <p role="alert" className="text-red-200 text-sm bg-red-950/60 border border-red-700 rounded-lg px-4 py-2">{error}</p>}
      <button
        onClick={() => { if (t !== null && a !== null) onCreate(category, t, a) }}
        disabled={busy || t === null || a === null}
        className="min-h-12 px-5 rounded-xl font-semibold text-sm bg-cyan-700 hover:bg-cyan-600 text-white disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {busy ? 'Saving…' : `Add ${category} beds`}
      </button>
    </div>
  )
}

// ─── Main dashboard content ──────────────────────────────────────────────────

function DashboardContent() {
  const navigate = useNavigate()
  const [hospitalId, setHospitalId] = useState<string | null>(null)
  const [hospitalName, setHospitalName] = useState('')
  const [resources, setResources] = useState<Resource[]>([])
  const [loading, setLoading] = useState(true)
  const [profileError, setProfileError] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState<Record<string, boolean>>({})
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({})
  const [confirming, setConfirming] = useState(false)
  const [confirmMsg, setConfirmMsg] = useState<string | null>(null)
  const [confirmError, setConfirmError] = useState<string | null>(null)
  const [, setTick] = useState(0)

  useEffect(() => {
    const interval = setInterval(() => setTick((t) => t + 1), 60_000)
    return () => clearInterval(interval)
  }, [])

  const sessionExpired = useCallback(() => {
    void supabase.auth.signOut().finally(() => navigate('/staff', { replace: true }))
  }, [navigate])

  // Which hospital does this login belong to? (staff_profiles: one row per staff user)
  useEffect(() => {
    async function fetchProfile() {
      const { data: { user }, error: userErr } = await supabase.auth.getUser()
      if (userErr || !user) {
        sessionExpired()
        return
      }
      const { data, error } = await supabase
        .from('staff_profiles')
        .select('hospital_id, hospitals(name)')
        .eq('user_id', user.id)
        .maybeSingle()

      if (error) {
        if (isAuthProblem(error)) return sessionExpired()
        setProfileError('Could not load your profile. Check your connection and refresh.')
        setLoading(false)
        return
      }
      if (!data) {
        setProfileError('This account is not linked to a hospital yet. Ask the CareRoute administrator to link it.')
        setLoading(false)
        return
      }
      const hospital = data.hospitals as unknown as { name: string } | null
      setHospitalName(hospital?.name ?? 'Your hospital')
      setHospitalId(data.hospital_id)
    }
    void fetchProfile()
  }, [sessionExpired])

  const fetchResources = useCallback(async (hid: string) => {
    const { data, error } = await supabase.from('resources').select(COLS).eq('hospital_id', hid)
    if (error) {
      if (isAuthProblem(error)) return sessionExpired()
      setProfileError('Could not load bed counts. Check your connection and refresh.')
    } else {
      setResources(((data ?? []) as Resource[]).sort(byCategoryOrder))
    }
    setLoading(false)
  }, [sessionExpired])

  useEffect(() => {
    if (hospitalId) void fetchResources(hospitalId)
  }, [hospitalId, fetchResources])

  async function handleLogout() {
    await supabase.auth.signOut()
    navigate('/staff', { replace: true })
  }

  function mergeRows(rows: Resource[]) {
    setResources((rs) => rs.map((r) => rows.find((n) => n.id === r.id) ?? r))
  }

  /** Save one count. Success is judged by the row the DATABASE returns, not by the absence of an error:
   *  a row blocked by RLS comes back as zero rows with no error, which must never look like success. */
  async function setCount(resource: Resource, count: number) {
    if (!Number.isInteger(count) || count < 0 || count > resource.total) return
    setSaving((s) => ({ ...s, [resource.id]: true }))
    setSavedIds((s) => ({ ...s, [resource.id]: false }))
    setRowErrors((e) => { const ne = { ...e }; delete ne[resource.id]; return ne })

    const { data, error } = await supabase
      .from('resources')
      .update({ available: count })
      .eq('id', resource.id)
      .select(COLS)

    if (error) {
      if (isAuthProblem(error)) { sessionExpired(); return }
      setRowErrors((e) => ({ ...e, [resource.id]: NETWORK }))
    } else if (!data || data.length !== 1) {
      setRowErrors((e) => ({ ...e, [resource.id]: NOT_SAVED }))
    } else {
      mergeRows(data as Resource[])
      setSavedIds((s) => ({ ...s, [resource.id]: true }))
    }
    setSaving((s) => { const ns = { ...s }; delete ns[resource.id]; return ns })
  }

  /** Add a bed category that has no row yet (allowed only for this staff member's own hospital by RLS). */
  async function createCategory(category: string, total: number, available: number) {
    if (!hospitalId) return
    setSaving((s) => ({ ...s, [category]: true }))
    setRowErrors((e) => { const ne = { ...e }; delete ne[category]; return ne })
    const { data, error } = await supabase
      .from('resources')
      .insert({ hospital_id: hospitalId, category, total, available })
      .select(COLS)
    if (error) {
      if (isAuthProblem(error)) { sessionExpired(); return }
      setRowErrors((e) => ({ ...e, [category]: NETWORK }))
    } else if (!data || data.length !== 1) {
      setRowErrors((e) => ({ ...e, [category]: NOT_SAVED }))
    } else {
      setResources((rs) => [...rs, ...(data as Resource[])].sort(byCategoryOrder))
      setSavedIds((s) => ({ ...s, [(data as Resource[])[0].id]: true }))
    }
    setSaving((s) => { const ns = { ...s }; delete ns[category]; return ns })
  }

  /** "Counts are still correct": ONE atomic update that touches no counts. The database trigger
   *  refreshes updated_at; counts are untouched because only `source` is (re)written. */
  async function confirmAllCounts() {
    const reported = resources.filter((r) => r.available !== null)
    if (reported.length === 0 || !hospitalId) return
    setConfirming(true)
    setConfirmMsg(null)
    setConfirmError(null)

    const { data, error } = await supabase
      .from('resources')
      .update({ source: 'hospital_reported' })
      .eq('hospital_id', hospitalId)
      .not('available', 'is', null)
      .select(COLS)

    if (error) {
      if (isAuthProblem(error)) { sessionExpired(); return }
      setConfirmError(NETWORK)
    } else if (!data || data.length !== reported.length) {
      setConfirmError(NOT_SAVED)
    } else {
      mergeRows(data as Resource[])
      setConfirmMsg('✓ Confirmed. Patients now see these counts as updated just now.')
    }
    setConfirming(false)
  }

  const reportedRows = resources.filter((r) => r.available !== null)
  const newest = reportedRows.length
    ? reportedRows.reduce((a, r) => (new Date(r.updated_at) > new Date(a) ? r.updated_at : a), reportedRows[0].updated_at)
    : null
  const anyStale = reportedRows.some((r) => isStale(r.updated_at))
  const missing = CATEGORIES.filter((c) => !resources.some((r) => r.category === c))

  return (
    <main className="min-h-screen bg-slate-950 text-white flex flex-col gap-5 p-4 sm:p-8 max-w-2xl mx-auto w-full">
      <div className="flex flex-wrap items-center justify-between gap-3 w-full">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white leading-tight">
            {hospitalName || 'Staff Dashboard'}
          </h1>
          {hospitalName && <p className="text-slate-400 text-sm mt-0.5">Staff Dashboard</p>}
          {newest && (
            <p className="text-slate-400 text-xs mt-1">
              Last update: {timeAgo(newest)}
              {anyStale && <span className="text-red-300 font-semibold"> · some counts are over {STALE_MINUTES / 60} h old</span>}
            </p>
          )}
        </div>
        <button
          onClick={handleLogout}
          className="bg-slate-700 hover:bg-slate-600 text-white text-sm font-semibold rounded-xl px-5 py-2.5 min-h-11 focus-visible:outline-2 focus-visible:outline-cyan-500 focus-visible:outline-offset-2 transition-colors"
        >
          Logout
        </button>
      </div>

      {profileError && (
        <p role="alert" className="text-red-200 text-sm bg-red-950/50 border border-red-700 rounded-xl px-4 py-3 w-full">
          {profileError}{' '}
          <a href="/admin" className="underline font-semibold">Administrator? Open admin dashboard</a>
        </p>
      )}
      {loading && <p className="text-slate-400 text-sm">Loading bed counts…</p>}

      {!loading && hospitalId && reportedRows.length > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col gap-2">
          <p className="text-slate-300 text-sm">Nothing has changed since your last update?</p>
          <button
            onClick={confirmAllCounts}
            disabled={confirming}
            className="min-h-14 w-full text-base font-bold rounded-2xl bg-emerald-700 hover:bg-emerald-600 text-white disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-emerald-400 focus-visible:outline-offset-2"
          >
            {confirming ? 'Confirming…' : 'Counts are still correct'}
          </button>
          {confirmMsg && <p role="status" className="text-emerald-300 text-sm font-semibold">{confirmMsg}</p>}
          {confirmError && <p role="alert" className="text-red-200 text-sm bg-red-950/60 border border-red-700 rounded-lg px-4 py-2">{confirmError}</p>}
        </div>
      )}

      {!loading && hospitalId && resources.map((r) => (
        <BedRow
          key={r.id}
          resource={r}
          isSaving={!!saving[r.id]}
          error={rowErrors[r.id]}
          justSaved={!!savedIds[r.id]}
          onSetCount={setCount}
        />
      ))}

      {!loading && hospitalId && missing.map((c) => (
        <SetupRow key={c} category={c} busy={!!saving[c]} error={rowErrors[c]} onCreate={createCategory} />
      ))}
    </main>
  )
}

export default function StaffDashboard() {
  return (
    <RequireAuth>
      <DashboardContent />
    </RequireAuth>
  )
}
