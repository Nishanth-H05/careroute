// Admin dashboard (/admin) – network overview + add/edit hospitals.
// The page only DISPLAYS what the database allows: admin status comes from the admin_users table
// (RLS) and every write is checked by database policies using is_admin(). Hiding the page is not the security.
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import RequireAuth from '../components/RequireAuth'
import { buildOverview, validateHospitalForm, type HospitalForm, type ReportStatus } from '../lib/adminStats'
import { STALE_MINUTES, type Hospital, type Resource } from '../lib/search'

const STATUS_LABEL: Record<ReportStatus, { text: string; cls: string }> = {
  reporting: { text: 'Reporting', cls: 'bg-emerald-900 text-emerald-200 border-emerald-700' },
  stale: { text: 'Outdated', cls: 'bg-red-900 text-red-200 border-red-700' },
  demo_only: { text: 'Demo data only', cls: 'bg-slate-800 text-slate-300 border-slate-600' },
  unreported: { text: 'Unreported', cls: 'bg-amber-900 text-amber-200 border-amber-700' },
}
const EMPTY: HospitalForm = { name: '', address: '', phone: '', lat: '', lng: '' }
type Access = 'checking' | 'admin' | 'denied' | 'not_set_up' | 'error'

function ago(iso: string | null): string {
  if (!iso) return '—'
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  if (m < 1440) return `${Math.floor(m / 60)} h ago`
  return `${Math.floor(m / 1440)} d ago`
}

function AdminContent() {
  const navigate = useNavigate()
  const [access, setAccess] = useState<Access>('checking')
  const [hospitals, setHospitals] = useState<Hospital[]>([])
  const [resources, setResources] = useState<Resource[]>([])
  const [staffIds, setStaffIds] = useState<string[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [form, setForm] = useState<HospitalForm>(EMPTY)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [verified, setVerified] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [formOk, setFormOk] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Hospital | null>(null)
  const [deleteConfirmText, setDeleteConfirmText] = useState('')
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  const load = useCallback(async () => {
    const [h, r, s] = await Promise.all([
      supabase.from('hospitals').select('id, name, address, phone, lat, lng, verified').order('name'),
      supabase.from('resources').select('id, hospital_id, category, kind, available, total, updated_at, source'),
      supabase.from('staff_profiles').select('hospital_id'),
    ])
    if (h.error || r.error || s.error) {
      setLoadError('Could not load data. Check your connection and refresh.')
      return
    }
    setLoadError(null)
    setHospitals((h.data ?? []) as Hospital[])
    setResources((r.data ?? []) as Resource[])
    setStaffIds(((s.data ?? []) as { hospital_id: string }[]).map((x) => x.hospital_id))
  }, [])

  // Ask the DATABASE whether this login is an admin (RLS returns the row only for the signed-in user).
  useEffect(() => {
    async function check() {
      const { data: { user }, error: uErr } = await supabase.auth.getUser()
      if (uErr || !user) { navigate('/staff', { replace: true }); return }
      const { data, error } = await supabase.from('admin_users').select('user_id').eq('user_id', user.id).maybeSingle()
      if (error) { setAccess(/does not exist|schema cache|42P01|PGRST205/i.test(`${error.code} ${error.message}`) ? 'not_set_up' : 'error'); return }
      if (!data) { setAccess('denied'); return }
      setAccess('admin')
      void load()
    }
    void check()
  }, [navigate, load])

  async function save() {
    setFormError(null); setFormOk(null)
    const v = validateHospitalForm(form)
    if (!v.ok) { setFormError(v.error); return }
    setBusy(true)
    const q = editingId
      ? supabase.from('hospitals').update({ ...v.value, verified }).eq('id', editingId)
      : supabase.from('hospitals').insert({ ...v.value, verified })
    const { data, error } = await q.select('id')
    setBusy(false)
    if (error) { setFormError('Save failed: ' + error.message); return }
    if (!data || data.length !== 1) { setFormError('Not saved. The database refused this change (are you an admin?).'); return }
    setFormOk(editingId ? 'Hospital updated.' : 'Hospital added. Link a staff login to it in Supabase (staff_profiles) so it can report beds.')
    setForm(EMPTY); setEditingId(null); setVerified(false)
    void load()
  }

  function startEdit(h: Hospital) {
    setEditingId(h.id); setVerified(h.verified); setFormError(null); setFormOk(null)
    setForm({ name: h.name, address: h.address ?? '', phone: h.phone ?? '', lat: String(h.lat), lng: String(h.lng) })
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })
  }

  function openDeleteModal(h: Hospital) {
    setDeleteTarget(h)
    setDeleteConfirmText('')
    setDeleteError(null)
  }

  async function confirmDeleteHospital() {
    if (!deleteTarget || deleting || deleteConfirmText !== deleteTarget.name) return
    setDeleting(true)
    setDeleteError(null)
    const { data, error } = await supabase.from('hospitals').delete().eq('id', deleteTarget.id).select('id')
    setDeleting(false)
    if (error) {
      setDeleteError('Delete failed: ' + error.message)
      return
    }
    if (!data || data.length !== 1) {
      setDeleteError('Hospital was not deleted. Check database permissions or linked records.')
      return
    }
    if (editingId === deleteTarget.id) {
      setEditingId(null)
      setForm(EMPTY)
      setVerified(false)
    }
    setDeleteTarget(null)
    setDeleteConfirmText('')
    void load()
  }

  const shell = 'min-h-screen bg-slate-950 text-white p-4 sm:p-8 max-w-4xl mx-auto w-full flex flex-col gap-6'
  if (access === 'checking') return <main className={shell}><p className="text-slate-400 text-sm">Checking admin access…</p></main>
  if (access !== 'admin') {
    const msg = access === 'denied' ? 'This account is not an administrator.'
      : access === 'not_set_up' ? 'Admin access has not been set up in the database yet.'
      : 'Could not verify admin access. Check your connection and refresh.'
    return (
      <main className={shell}>
        <h1 className="text-2xl font-bold">Admin</h1>
        <p role="alert" className="text-red-200 bg-red-950/50 border border-red-700 rounded-xl px-4 py-3 text-sm">{msg}</p>
        <button onClick={() => navigate('/staff/dashboard')} className="self-start min-h-11 px-5 rounded-xl bg-slate-700 text-sm font-semibold">Staff dashboard</button>
      </main>
    )
  }

  const o = buildOverview(hospitals, resources, staffIds)
  const card = (label: string, value: number, cls = 'text-cyan-300') => (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
      <p className={`text-3xl font-bold tabular-nums ${cls}`}>{value}</p>
      <p className="text-slate-300 text-xs mt-1">{label}</p>
    </div>
  )
  const input = 'w-full rounded-xl border border-slate-700 bg-slate-800 text-white px-4 py-3 text-base focus-visible:outline-2 focus-visible:outline-cyan-500'

  return (
    <main className={shell}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold">CareRoute admin</h1>
          <p className="text-slate-400 text-sm">Network overview. Demo data is excluded from bed totals.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => void load()} className="min-h-12 px-4 rounded-xl bg-slate-700 hover:bg-slate-600 text-sm font-semibold">Refresh</button>
          <button onClick={async () => { await supabase.auth.signOut(); navigate('/staff', { replace: true }) }} className="min-h-12 px-4 rounded-xl bg-slate-700 hover:bg-slate-600 text-sm font-semibold">Logout</button>
        </div>
      </div>

      {loadError && <p role="alert" className="text-red-200 bg-red-950/50 border border-red-700 rounded-xl px-4 py-3 text-sm">{loadError}</p>}

      <section aria-label="Summary" className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {card('Registered hospitals', o.totalHospitals)}
        {card('Reporting (fresh)', o.counts.reporting, 'text-emerald-300')}
        {card(`Outdated (over ${STALE_MINUTES / 60} h)`, o.counts.stale, 'text-red-300')}
        {card('Unreported', o.counts.unreported, 'text-amber-300')}
        {card('Demo data only', o.counts.demo_only, 'text-slate-300')}
        {card('No staff login linked', o.noStaff, 'text-amber-300')}
      </section>

      <section aria-label="Beds by category">
        <h2 className="text-lg font-semibold mb-2">Reported beds by category</h2>
        <div className="overflow-x-auto bg-slate-900 border border-slate-800 rounded-2xl">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-slate-400"><th className="p-3">Category</th><th className="p-3">Free</th><th className="p-3">Total</th><th className="p-3">Hospitals reporting</th></tr></thead>
            <tbody>{o.beds.map((b) => (
              <tr key={b.category} className="border-t border-slate-800">
                <td className="p-3 font-medium">{b.category}</td>
                <td className="p-3 tabular-nums text-cyan-300 font-semibold">{b.available}</td>
                <td className="p-3 tabular-nums">{b.total}</td>
                <td className="p-3 tabular-nums">{b.hospitals}</td>
              </tr>))}</tbody>
          </table>
        </div>
      </section>

      {o.equipment.length > 0 && (
        <section aria-label="Equipment by type">
          <h2 className="text-lg font-semibold mb-2">Reported equipment by type</h2>
          <div className="overflow-x-auto bg-slate-900 border border-slate-800 rounded-2xl">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-slate-400"><th className="p-3">Equipment</th><th className="p-3">Available</th><th className="p-3">Total</th><th className="p-3">Hospitals reporting</th></tr></thead>
              <tbody>{o.equipment.map((eq) => (
                <tr key={eq.category} className="border-t border-slate-800">
                  <td className="p-3 font-medium">{eq.category}</td>
                  <td className="p-3 tabular-nums text-cyan-300 font-semibold">{eq.available}</td>
                  <td className="p-3 tabular-nums">{eq.total}</td>
                  <td className="p-3 tabular-nums">{eq.hospitals}</td>
                </tr>))}</tbody>
            </table>
          </div>
        </section>
      )}

      <section aria-label="Hospitals">
        <h2 className="text-lg font-semibold mb-2">Hospitals</h2>
        <ul className="flex flex-col gap-2">
          {o.rows.map(({ hospital: h, status, lastUpdate, staffCount }) => (
            <li key={h.id} className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold">{h.name} {h.verified && <span className="text-emerald-300 text-xs">✓ listing verified</span>}</p>
                <p className="text-slate-400 text-xs">{h.address ?? 'No address'} · {h.phone ?? 'No phone'}</p>
                <p className="text-slate-400 text-xs">Last real update: {ago(lastUpdate)} · Staff logins: {staffCount}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${STATUS_LABEL[status].cls}`}>{STATUS_LABEL[status].text}</span>
                <Link
                  to={`/staff/dashboard?hospital=${encodeURIComponent(h.id)}`}
                  className="inline-flex items-center min-h-12 px-4 rounded-xl bg-cyan-800 hover:bg-cyan-700 text-white text-sm font-semibold"
                >
                  Manage beds &amp; equipment
                </Link>
                <button onClick={() => startEdit(h)} className="min-h-12 px-4 rounded-xl bg-slate-700 hover:bg-slate-600 text-sm font-semibold">Edit</button>
                <button onClick={() => openDeleteModal(h)} className="min-h-12 px-4 rounded-xl bg-red-950/70 border border-red-800 hover:bg-red-900/70 text-red-200 text-sm font-semibold">Delete hospital</button>
              </div>
            </li>))}
          {hospitals.length === 0 && !loadError && <li className="text-slate-400 text-sm">No hospitals yet.</li>}
        </ul>
      </section>

      <section aria-label="Add or edit hospital" className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{editingId ? 'Edit hospital' : 'Add hospital'}</h2>
        <div><label htmlFor="hn" className="text-xs text-slate-300">Name *</label><input id="hn" className={input} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
        <div><label htmlFor="ha" className="text-xs text-slate-300">Address</label><input id="ha" className={input} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
        <div><label htmlFor="hp" className="text-xs text-slate-300">Phone</label><input id="hp" className={input} inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label htmlFor="hl" className="text-xs text-slate-300">Latitude *</label><input id="hl" className={input} inputMode="decimal" placeholder="13.3379" value={form.lat} onChange={(e) => setForm({ ...form, lat: e.target.value })} /></div>
          <div><label htmlFor="hg" className="text-xs text-slate-300">Longitude *</label><input id="hg" className={input} inputMode="decimal" placeholder="77.1173" value={form.lng} onChange={(e) => setForm({ ...form, lng: e.target.value })} /></div>
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-200"><input type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} className="w-5 h-5" /> Mark hospital listing as verified (name, address, phone &amp; location checked — does not confirm medical services or bed availability)</label>
        {formError && <p role="alert" className="text-red-200 bg-red-950/60 border border-red-700 rounded-lg px-4 py-2 text-sm">{formError}</p>}
        {formOk && <p role="status" className="text-emerald-300 text-sm font-semibold">✓ {formOk}</p>}
        <div className="flex gap-2">
          <button onClick={save} disabled={busy} className="min-h-12 px-6 rounded-xl bg-cyan-700 hover:bg-cyan-600 font-semibold disabled:opacity-50">{busy ? 'Saving…' : editingId ? 'Save changes' : 'Add hospital'}</button>
          {editingId && <button onClick={() => { setEditingId(null); setForm(EMPTY); setVerified(false) }} className="min-h-12 px-5 rounded-xl bg-slate-700 text-sm font-semibold">Cancel</button>}
        </div>
      </section>

      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-hospital-title"
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-slate-900 border border-red-800 rounded-2xl p-5 flex flex-col gap-3 shadow-xl">
            <h2 id="delete-hospital-title" className="text-lg font-bold text-red-200">
              Delete {deleteTarget.name}?
            </h2>
            <p className="text-sm text-slate-200">
              This action is <strong>permanent</strong> and cannot be undone.
            </p>
            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3 text-xs text-slate-300 flex flex-col gap-1">
              <p>
                <strong>Resource categories affected:</strong>{' '}
                {(() => {
                  const cats = resources.filter((r) => r.hospital_id === deleteTarget.id).map((r) => r.category)
                  return cats.length > 0 ? cats.join(', ') : 'None'
                })()}
              </p>
              <p>
                <strong>Staff links affected:</strong>{' '}
                {staffIds.filter((id) => id === deleteTarget.id).length}
              </p>
            </div>
            <div>
              <label htmlFor="confirm-delete-name" className="block text-xs text-slate-300 mb-1">
                Type <span className="font-semibold text-white">{deleteTarget.name}</span> to confirm:
              </label>
              <input
                id="confirm-delete-name"
                type="text"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                disabled={deleting}
                className={input}
                placeholder={deleteTarget.name}
              />
            </div>
            {deleteError && (
              <p role="alert" className="text-red-200 bg-red-950/60 border border-red-700 rounded-lg px-3 py-2 text-xs">
                {deleteError}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2 mt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={() => { setDeleteTarget(null); setDeleteConfirmText(''); setDeleteError(null) }}
                className="min-h-11 px-4 rounded-xl bg-slate-700 hover:bg-slate-600 text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting || deleteConfirmText !== deleteTarget.name}
                onClick={() => void confirmDeleteHospital()}
                className="min-h-11 px-4 rounded-xl bg-red-700 hover:bg-red-600 text-white text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {deleting ? 'Deleting…' : 'Delete hospital permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}

export default function AdminDashboard() {
  return (
    <RequireAuth>
      <AdminContent />
    </RequireAuth>
  )
}
