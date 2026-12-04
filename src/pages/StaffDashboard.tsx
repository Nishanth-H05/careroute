// Staff dashboard – protected page; staff update bed counts for THEIR hospital only.
// Security model: Row Level Security in Supabase decides what a staff account may touch.
// The browser never sets timestamps or the data source: database triggers set updated_at = now()
// and force source = 'hospital_reported' for every signed-in staff write.
import { useEffect, useState, useCallback, useRef } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import RequireAuth from '../components/RequireAuth'
import {
  CATEGORIES,
  CUSTOM_CATEGORY_PRESETS,
  EQUIPMENT_PRESETS,
  STALE_MINUTES,
  isStale,
  minutesSince,
  normalizeKind,
  normalizeSource,
  sortByCategoryOrder,
  type ResourceKind,
} from '../lib/search'
import {
  CAPACITY_MISMATCH_MSG,
  CONFLICT_MSG,
  MAX_BEDS,
  classifyConstraintFailureRefresh,
  classifyZeroRowRefresh,
  hasRowChanged,
  parseBedInt,
  validateBedCountUpdate,
  validateCapacityEdit,
  validateCategoryName,
  validateCategoryRename,
  validateCategorySetup,
} from '../lib/staffValidation'

interface Resource {
  id: string
  hospital_id: string
  category: string
  kind?: ResourceKind | null
  available: number | null
  total: number
  updated_at: string
  source: string | null
}

const COLS = 'id, hospital_id, category, kind, available, total, updated_at, source'

function timeAgo(iso: string): string {
  const mins = minutesSince(iso)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hrs = Math.floor(mins / 60)
  return `${hrs} hr ago`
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
  existingCategories: string[]
  isSaving: boolean
  error: string | undefined
  justSaved: boolean
  onSetCount: (resource: Resource, count: number) => Promise<boolean>
  onConfirmRow: (resource: Resource) => Promise<boolean>
  onUpdateCapacity: (resource: Resource, total: number, available: number | null) => Promise<boolean>
  onRenameCategory: (resource: Resource, newCategory: string) => Promise<boolean>
  onDeleteCategory: (resource: Resource) => Promise<boolean>
}

function BedRow({
  resource,
  existingCategories,
  isSaving,
  error,
  justSaved,
  onSetCount,
  onConfirmRow,
  onUpdateCapacity,
  onRenameCategory,
  onDeleteCategory,
}: RowProps) {
  const [draft, setDraft] = useState('')
  const [activePanel, setActivePanel] = useState<'none' | 'capacity' | 'rename' | 'delete'>('none')
  const [capTotal, setCapTotal] = useState('')
  const [capAvail, setCapAvail] = useState('')
  const [capConfirmed, setCapConfirmed] = useState(false)
  const [renameText, setRenameText] = useState('')
  const [renameConfirmed, setRenameConfirmed] = useState(false)
  const [renameSnapshot, setRenameSnapshot] = useState<{
    id: string
    updated_at: string
    total: number
    available: number | null
    category: string
  } | null>(null)
  const isUnreported = resource.available === null
  const isZero = resource.available === 0
  const stale = !isUnreported && isStale(resource.updated_at)
  const parsedDraft = parseBedInt(draft)
  const draftCheck = parsedDraft === null ? null : validateBedCountUpdate(parsedDraft, resource.total)
  const draftNum = draftCheck?.ok ? parsedDraft : null
  const draftError =
    draft.trim() === ''
      ? null
      : parsedDraft === null
        ? 'Enter a valid whole number (0 or more).'
        : draftCheck && !draftCheck.ok
          ? draftCheck.error
          : null
  const source = normalizeSource(resource.source)

  const capValidation = validateCapacityEdit(capTotal, capAvail, {
    wasAvailableNull: isUnreported,
    confirmedAvailable: capConfirmed,
  })
  const needsAvailConfirm = capAvail.trim() !== ''

  const renameValidation = validateCategoryRename(renameText, existingCategories, resource.category, {
    wasAvailableNull: isUnreported,
    confirmedAvailable: renameConfirmed,
  })
  const renameStale =
    activePanel === 'rename' &&
    renameSnapshot !== null &&
    (renameSnapshot.id !== resource.id || hasRowChanged(renameSnapshot, resource))

  function openCapacityEdit() {
    setCapTotal(String(resource.total))
    setCapAvail(resource.available === null ? '' : String(resource.available))
    setCapConfirmed(false)
    setActivePanel('capacity')
  }

  function openRename() {
    setRenameText(resource.category)
    setRenameConfirmed(false)
    setRenameSnapshot({
      id: resource.id,
      updated_at: resource.updated_at,
      total: resource.total,
      available: resource.available,
      category: resource.category,
    })
    setActivePanel('rename')
  }

  async function saveCapacityEdit() {
    if (isSaving || !capValidation.ok) return
    const ok = await onUpdateCapacity(resource, capValidation.total, capValidation.available)
    if (ok) {
      setActivePanel('none')
      setCapConfirmed(false)
    }
  }

  async function saveRename() {
    if (isSaving || renameStale || !renameValidation.ok) return
    const ok = await onRenameCategory(resource, renameValidation.category)
    if (ok) {
      setActivePanel('none')
      setRenameConfirmed(false)
      setRenameSnapshot(null)
    }
  }

  async function confirmDelete() {
    if (isSaving) return
    const ok = await onDeleteCategory(resource)
    if (ok) setActivePanel('none')
  }

  async function submitDraft() {
    if (isSaving || draftNum === null) return
    const ok = await onSetCount(resource, draftNum)
    if (ok) setDraft('')
  }

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-white font-semibold text-lg sm:text-xl flex-1">{resource.category}</h2>
        {isUnreported && (
          <span className="text-xs font-bold bg-amber-950 text-amber-200 border border-amber-700 rounded-full px-3 py-1 leading-tight">
            Not reported
          </span>
        )}
        {isZero && (
          <span className="text-xs font-bold bg-amber-900/60 text-amber-200 border border-amber-600 rounded-full px-3 py-1 leading-tight">
            0 beds free
          </span>
        )}
        {stale && (
          <span className="text-xs font-bold bg-red-600 text-white rounded-full px-3 py-1 leading-tight">
            Confirmation needed (&gt;{STALE_MINUTES / 60} h)
          </span>
        )}
      </div>

      {isUnreported ? (
        <p className="text-amber-200/90 text-sm">
          Not reported yet — patients see “Not reported – call to ask”.
        </p>
      ) : (
        <div className="flex flex-wrap items-baseline gap-3">
          <span className={`text-4xl font-bold tabular-nums leading-none ${isZero ? 'text-amber-300' : 'text-cyan-300'}`}>
            {resource.available}
            <span className="text-slate-400 text-xl font-normal"> / {resource.total}</span>
          </span>
          <span className="text-slate-400 text-xs">
            {isZero && <span className="text-amber-200 font-semibold mr-2">Reported full (0 available) ·</span>}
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
        <p role="status" className="text-emerald-200 text-sm font-semibold bg-emerald-950/60 border border-emerald-700 rounded-lg px-4 py-2">
          ✓ Saved – patients can see this now
        </p>
      )}

      {stale && activePanel === 'none' && (
        <div
          role="region"
          aria-label={`Confirm ${resource.category} bed counts`}
          className="bg-amber-950/50 border border-amber-600 rounded-xl px-4 py-3 flex flex-col gap-2.5"
        >
          <p className="text-amber-100 text-sm">
            <span className="font-semibold">{resource.category}</span> has not been confirmed in over{' '}
            {STALE_MINUTES / 60} hours. Current count:{' '}
            <span className="font-bold tabular-nums">
              {resource.available} available / {resource.total} total
            </span>
            . Are these numbers still accurate?
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void onConfirmRow(resource)}
              className="bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-semibold rounded-xl px-4 py-2.5 min-h-11 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-cyan-500 focus-visible:outline-offset-2 transition-colors"
            >
              {isSaving ? 'Confirming…' : 'Yes, still accurate'}
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={openCapacityEdit}
              className="bg-slate-700 hover:bg-slate-600 text-white text-sm font-semibold rounded-xl px-4 py-2.5 min-h-11 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-cyan-500 focus-visible:outline-offset-2 transition-colors"
            >
              Numbers have changed
            </button>
          </div>
        </div>
      )}

      {!isUnreported && (
        <div className="flex gap-3">
          <button
            aria-label={`Decrease ${resource.category}`}
            disabled={isSaving || (resource.available ?? 0) <= 0}
            onClick={() => onSetCount(resource, (resource.available ?? 0) - 1)}
            className="flex-1 min-h-16 h-16 sm:h-20 text-4xl font-bold rounded-2xl bg-slate-700 hover:bg-slate-600 text-white disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-cyan-500 focus-visible:outline-offset-2 transition-colors active:scale-95"
          >
            −
          </button>
          <button
            aria-label={`Increase ${resource.category}`}
            disabled={isSaving || (resource.available ?? 0) >= resource.total}
            onClick={() => onSetCount(resource, (resource.available ?? 0) + 1)}
            className="flex-1 min-h-16 h-16 sm:h-20 text-4xl font-bold rounded-2xl bg-cyan-700 hover:bg-cyan-600 text-white disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-cyan-500 focus-visible:outline-offset-2 transition-colors active:scale-95"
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
            aria-invalid={!!draftError}
            className="w-full rounded-xl border border-slate-700 bg-slate-800 text-white px-4 py-3 text-lg tabular-nums focus-visible:outline-2 focus-visible:outline-cyan-500 focus-visible:outline-offset-2 disabled:opacity-50"
          />
          {draftError && (
            <span className="text-xs text-red-300">
              {draftError}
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

      {activePanel === 'none' && (
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={isSaving}
            onClick={openCapacityEdit}
            className="min-h-11 px-4 rounded-xl text-xs font-semibold text-slate-200 bg-slate-800 border border-slate-700 hover:bg-slate-700 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-cyan-500 focus-visible:outline-offset-2"
          >
            Edit capacity
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={openRename}
            className="min-h-11 px-4 rounded-xl text-xs font-semibold text-slate-200 bg-slate-800 border border-slate-700 hover:bg-slate-700 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-cyan-500 focus-visible:outline-offset-2"
          >
            Rename
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => setActivePanel('delete')}
            className="min-h-11 px-4 rounded-xl text-xs font-semibold text-red-200 bg-red-950/50 border border-red-800 hover:bg-red-900/60 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-red-500 focus-visible:outline-offset-2"
          >
            Delete
          </button>
        </div>
      )}

      {activePanel === 'capacity' && (
        <div className="bg-slate-950/70 border border-slate-700 rounded-xl p-3 flex flex-col gap-3">
          <p className="text-xs font-semibold text-slate-200">Edit {resource.category} capacity</p>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor={`edit-total-${resource.id}`} className="text-xs text-slate-400 font-medium">
                Total beds (0 – {MAX_BEDS})
              </label>
              <input
                id={`edit-total-${resource.id}`}
                type="text"
                inputMode="numeric"
                value={capTotal}
                onChange={(e) => setCapTotal(e.target.value)}
                disabled={isSaving}
                className="rounded-xl border border-slate-700 bg-slate-800 text-white px-3 py-2.5 text-base tabular-nums focus-visible:outline-2 focus-visible:outline-cyan-500 disabled:opacity-50"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={`edit-avail-${resource.id}`} className="text-xs text-slate-400 font-medium">
                Available beds
              </label>
              <input
                id={`edit-avail-${resource.id}`}
                type="text"
                inputMode="numeric"
                value={capAvail}
                placeholder={isUnreported ? 'Not reported' : '0'}
                onChange={(e) => {
                  setCapAvail(e.target.value)
                  setCapConfirmed(false)
                }}
                disabled={isSaving}
                className="rounded-xl border border-slate-700 bg-slate-800 text-white px-3 py-2.5 text-base tabular-nums focus-visible:outline-2 focus-visible:outline-cyan-500 disabled:opacity-50"
              />
              {isUnreported && (
                <span className="text-[11px] text-slate-400">Leave blank to keep “Not reported”.</span>
              )}
            </div>
          </div>

          {needsAvailConfirm && (
            <label className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={capConfirmed}
                onChange={(e) => setCapConfirmed(e.target.checked)}
                disabled={isSaving}
                className="mt-0.5 w-4 h-4 accent-cyan-500"
              />
              <span>I confirm the available bed count above is still accurate right now.</span>
            </label>
          )}

          {!capValidation.ok && (
            <p className="text-xs text-red-300">{capValidation.error}</p>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              disabled={isSaving || !capValidation.ok}
              onClick={saveCapacityEdit}
              className="min-h-11 px-4 rounded-xl text-sm font-semibold bg-cyan-700 hover:bg-cyan-600 text-white disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-cyan-500"
            >
              {isSaving ? 'Saving…' : 'Save capacity'}
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => {
                setActivePanel('none')
                setCapConfirmed(false)
              }}
              className="min-h-11 px-4 rounded-xl text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 disabled:opacity-40"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {activePanel === 'rename' && (
        <div className="bg-slate-950/70 border border-slate-700 rounded-xl p-3 flex flex-col gap-3">
          <p className="text-xs font-semibold text-slate-200">Rename {resource.category}</p>
          <div className="flex flex-col gap-1">
            <label htmlFor={`rename-${resource.id}`} className="text-xs text-slate-400 font-medium">
              Category name (2–60 characters)
            </label>
            <input
              id={`rename-${resource.id}`}
              type="text"
              maxLength={80}
              value={renameText}
              onChange={(e) => setRenameText(e.target.value)}
              disabled={isSaving}
              className="rounded-xl border border-slate-700 bg-slate-800 text-white px-3 py-2.5 text-base focus-visible:outline-2 focus-visible:outline-cyan-500 disabled:opacity-50"
            />
          </div>

          {!isUnreported && (
            <label className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={renameConfirmed}
                onChange={(e) => setRenameConfirmed(e.target.checked)}
                disabled={isSaving}
                className="mt-0.5 w-4 h-4 accent-cyan-500"
              />
              <span>
                I confirm the displayed available count ({resource.available} / {resource.total}) is still accurate right now.
              </span>
            </label>
          )}

          {renameStale && (
            <p role="alert" className="text-xs text-amber-200 bg-amber-950/60 border border-amber-700 rounded-lg px-3 py-2">
              This row changed while the Rename panel was open. Cancel and reopen Rename to review the latest counts before saving.
            </p>
          )}
          {!renameStale && !renameValidation.ok && (
            <p className="text-xs text-red-300">{renameValidation.error}</p>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              disabled={isSaving || renameStale || !renameValidation.ok}
              onClick={saveRename}
              className="min-h-11 px-4 rounded-xl text-sm font-semibold bg-cyan-700 hover:bg-cyan-600 text-white disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-cyan-500"
            >
              {isSaving ? 'Saving…' : 'Save name'}
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => {
                setActivePanel('none')
                setRenameConfirmed(false)
                setRenameSnapshot(null)
              }}
              className="min-h-11 px-4 rounded-xl text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 disabled:opacity-40"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {activePanel === 'delete' && (
        <div className="bg-red-950/40 border border-red-700 rounded-xl p-3 flex flex-col gap-3">
          <p className="text-sm font-semibold text-red-100">
            Delete “{resource.category}”?
          </p>
          <p className="text-xs text-red-200">
            Current counts: <strong>{resource.total} total</strong> ·{' '}
            <strong>{resource.available === null ? 'Not reported' : `${resource.available} available`}</strong>.
          </p>
          <p className="text-xs text-red-200">
            Deleting removes this category and its reported availability from CareRoute and cannot be undone through the application.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={isSaving}
              onClick={confirmDelete}
              className="min-h-11 px-4 rounded-xl text-sm font-semibold bg-red-700 hover:bg-red-600 text-white disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-red-400"
            >
              {isSaving ? 'Deleting…' : 'Confirm delete'}
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => setActivePanel('none')}
              className="min-h-11 px-4 rounded-xl text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 disabled:opacity-40"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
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
  const validation = validateCategorySetup(total, avail)
  const showValidationError = (total.trim() !== '' || avail.trim() !== '') && !validation.ok

  return (
    <div className="bg-slate-900/60 border border-dashed border-slate-700 rounded-2xl p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-slate-200 font-semibold text-lg flex-1">{category}</h2>
        <span className="text-xs font-bold bg-amber-950 text-amber-200 border border-amber-700 rounded-full px-3 py-1 leading-tight">
          Not reported · not set up yet
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={`t-${category}`} className="text-xs text-slate-400 font-medium">Total beds</label>
          <input id={`t-${category}`} type="text" inputMode="numeric" value={total} onChange={(e) => setTotal(e.target.value)} disabled={busy}
            className="rounded-xl border border-slate-700 bg-slate-800 text-white px-4 py-3 text-lg tabular-nums focus-visible:outline-2 focus-visible:outline-cyan-500 disabled:opacity-50" />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`a-${category}`} className="text-xs text-slate-400 font-medium">Free right now</label>
          <input id={`a-${category}`} type="text" inputMode="numeric" value={avail} onChange={(e) => setAvail(e.target.value)} disabled={busy}
            className="rounded-xl border border-slate-700 bg-slate-800 text-white px-4 py-3 text-lg tabular-nums focus-visible:outline-2 focus-visible:outline-cyan-500 disabled:opacity-50" />
        </div>
      </div>
      {showValidationError && !validation.ok && <p className="text-xs text-red-300">{validation.error}</p>}
      {error && <p role="alert" className="text-red-200 text-sm bg-red-950/60 border border-red-700 rounded-lg px-4 py-2">{error}</p>}
      <button
        onClick={() => { if (!busy && validation.ok) void onCreate(category, validation.total, validation.available) }}
        disabled={busy || !validation.ok}
        className="min-h-12 px-5 rounded-xl font-semibold text-sm bg-cyan-700 hover:bg-cyan-600 text-white disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {busy ? 'Saving…' : `Add ${category} beds`}
      </button>
    </div>
  )
}

// ─── Add a hospital-specific bed category (preset or "Other") ─────────────────

const OTHER_OPTION = '__other__'

function CustomCategorySetup({ kind = 'bed', existingCategories, savingMap, rowErrors, onCreate }: {
  kind?: ResourceKind
  existingCategories: string[]
  savingMap: Record<string, boolean>
  rowErrors: Record<string, string>
  onCreate: (category: string, total: number, available: number, kind: ResourceKind) => Promise<boolean>
}) {
  const isEquip = kind === 'equipment'
  const presets: readonly string[] = isEquip ? EQUIPMENT_PRESETS : CUSTOM_CATEGORY_PRESETS
  const [selected, setSelected] = useState<string>(presets[0])
  const [customName, setCustomName] = useState('')
  const [total, setTotal] = useState('')
  const [avail, setAvail] = useState('')

  const rawName = selected === OTHER_OPTION ? customName : selected
  const nameValidation = validateCategoryName(rawName, existingCategories)
  const countValidation = validateCategorySetup(total, avail)
  const showNameError = (selected !== OTHER_OPTION || customName.trim() !== '' || total.trim() !== '' || avail.trim() !== '') && !nameValidation.ok
  const showCountError = (total.trim() !== '' || avail.trim() !== '') && !countValidation.ok

  const activeKey = nameValidation.ok ? nameValidation.category : rawName.trim()
  const busy = !!(activeKey && savingMap[activeKey])
  const serverError = activeKey ? rowErrors[activeKey] : undefined
  const canSubmit = !busy && nameValidation.ok && countValidation.ok

  async function handleAdd() {
    if (!nameValidation.ok || !countValidation.ok || busy) return
    const ok = await onCreate(nameValidation.category, countValidation.total, countValidation.available, kind)
    if (ok) {
      setCustomName('')
      setTotal('')
      setAvail('')
    }
  }

  return (
    <div className="bg-slate-900/60 border border-dashed border-cyan-800 rounded-2xl p-4 flex flex-col gap-3">
      <div>
        <h2 className="text-slate-100 font-semibold text-lg">
          {isEquip ? 'Add equipment' : 'Add another bed category'}
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">
          {isEquip
            ? 'Add hospital equipment (e.g. Ventilator, Oxygen cylinder, Ambulance) or enter a custom equipment name.'
            : 'Add hospital-specific wards or units (e.g. Maternity, Paediatric, Dialysis) or enter a custom name.'}
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor={`custom-cat-select-${kind}`} className="text-xs text-slate-400 font-medium">
          {isEquip ? 'Equipment' : 'Category'}
        </label>
        <select
          id={`custom-cat-select-${kind}`}
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
          disabled={busy}
          className="rounded-xl border border-slate-700 bg-slate-800 text-white px-4 py-3 text-base focus-visible:outline-2 focus-visible:outline-cyan-500 disabled:opacity-50"
        >
          {presets.map((preset) => {
            const exists = existingCategories.some((c) => c.trim().toLowerCase() === preset.toLowerCase())
            return (
              <option key={preset} value={preset}>
                {preset}{exists ? ' (already added)' : ''}
              </option>
            )
          })}
          <option value={OTHER_OPTION}>Other — enter name</option>
        </select>
      </div>

      {selected === OTHER_OPTION && (
        <div className="flex flex-col gap-1">
          <label htmlFor={`custom-cat-name-${kind}`} className="text-xs text-slate-400 font-medium">
            {isEquip ? 'Custom equipment name (2–60 characters)' : 'Custom category name (2–60 characters)'}
          </label>
          <input
            id={`custom-cat-name-${kind}`}
            type="text"
            maxLength={80}
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            placeholder={isEquip ? 'e.g. CPAP machine' : 'e.g. Burns Unit'}
            disabled={busy}
            className="rounded-xl border border-slate-700 bg-slate-800 text-white px-4 py-3 text-base focus-visible:outline-2 focus-visible:outline-cyan-500 disabled:opacity-50"
          />
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={`custom-cat-total-${kind}`} className="text-xs text-slate-400 font-medium">
            {isEquip ? 'Total units' : 'Total beds'}
          </label>
          <input
            id={`custom-cat-total-${kind}`}
            type="text"
            inputMode="numeric"
            value={total}
            onChange={(e) => setTotal(e.target.value)}
            disabled={busy}
            className="rounded-xl border border-slate-700 bg-slate-800 text-white px-4 py-3 text-lg tabular-nums focus-visible:outline-2 focus-visible:outline-cyan-500 disabled:opacity-50"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`custom-cat-avail-${kind}`} className="text-xs text-slate-400 font-medium">
            {isEquip ? 'Available units' : 'Free right now'}
          </label>
          <input
            id={`custom-cat-avail-${kind}`}
            type="text"
            inputMode="numeric"
            value={avail}
            onChange={(e) => setAvail(e.target.value)}
            disabled={busy}
            className="rounded-xl border border-slate-700 bg-slate-800 text-white px-4 py-3 text-lg tabular-nums focus-visible:outline-2 focus-visible:outline-cyan-500 disabled:opacity-50"
          />
        </div>
      </div>

      {showNameError && !nameValidation.ok && <p className="text-xs text-red-300">{nameValidation.error}</p>}
      {showCountError && !countValidation.ok && <p className="text-xs text-red-300">{countValidation.error}</p>}
      {serverError && <p role="alert" className="text-red-200 text-sm bg-red-950/60 border border-red-700 rounded-lg px-4 py-2">{serverError}</p>}

      <button
        type="button"
        onClick={handleAdd}
        disabled={!canSubmit}
        className="min-h-12 px-5 rounded-xl font-semibold text-sm bg-cyan-700 hover:bg-cyan-600 text-white disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-cyan-500"
      >
        {busy ? 'Saving…' : nameValidation.ok ? `Add ${nameValidation.category}` : isEquip ? 'Add equipment' : 'Add bed category'}
      </button>
    </div>
  )
}

// ─── Main dashboard content ──────────────────────────────────────────────────

function DashboardContent() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const requestedHospitalId = searchParams.get('hospital')?.trim() || null
  const [ownerMode, setOwnerMode] = useState(false)
  const [hospitalId, setHospitalId] = useState<string | null>(null)
  const [hospitalName, setHospitalName] = useState('')
  const [activeTab, setActiveTab] = useState<ResourceKind>('bed')
  const [resources, setResources] = useState<Resource[]>([])
  const [loading, setLoading] = useState(true)
  const [profileError, setProfileError] = useState<string | null>(null)
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState<Record<string, boolean>>({})
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({})
  const [, setTick] = useState(0)
  const inFlightRef = useRef<Set<string>>(new Set())
  const fetchSeqRef = useRef(0)

  useEffect(() => {
    const interval = setInterval(() => setTick((t) => t + 1), 60_000)
    return () => clearInterval(interval)
  }, [])

  const sessionExpired = useCallback(() => {
    void supabase.auth.signOut().finally(() => navigate('/staff', { replace: true }))
  }, [navigate])

  // Resolve target hospital: ?hospital=<id> is honoured ONLY after verifying admin_users membership.
  useEffect(() => {
    let cancelled = false
    async function fetchProfile() {
      const { data: { user }, error: userErr } = await supabase.auth.getUser()
      if (cancelled) return
      if (userErr || !user) {
        sessionExpired()
        return
      }

      if (requestedHospitalId) {
        const { data: adminRow, error: adminErr } = await supabase
          .from('admin_users')
          .select('user_id')
          .eq('user_id', user.id)
          .maybeSingle()
        if (cancelled) return
        if (!adminErr && adminRow) {
          const { data: hospRow, error: hospErr } = await supabase
            .from('hospitals')
            .select('id, name')
            .eq('id', requestedHospitalId)
            .maybeSingle()
          if (cancelled) return
          if (hospErr) {
            if (isAuthProblem(hospErr)) return sessionExpired()
            setOwnerMode(false)
            setHospitalId(null)
            setProfileError('Could not load the requested hospital. Check your connection and refresh.')
            setLoading(false)
            return
          }
          if (!hospRow) {
            setOwnerMode(false)
            setHospitalId(null)
            setProfileError('Requested hospital was not found.')
            setLoading(false)
            return
          }
          setProfileError(null)
          setOwnerMode(true)
          setHospitalName(hospRow.name)
          setHospitalId(hospRow.id)
          return
        }
      }

      const { data, error } = await supabase
        .from('staff_profiles')
        .select('hospital_id, hospitals(name)')
        .eq('user_id', user.id)
        .maybeSingle()
      if (cancelled) return

      if (error) {
        if (isAuthProblem(error)) return sessionExpired()
        setOwnerMode(false)
        setProfileError('Could not load your profile. Check your connection and refresh.')
        setLoading(false)
        return
      }
      if (!data) {
        setOwnerMode(false)
        setProfileError('This account is not linked to a hospital yet. Ask the CareRoute administrator to link it.')
        setLoading(false)
        return
      }
      const hospital = data.hospitals as unknown as { name: string } | null
      setProfileError(null)
      setOwnerMode(false)
      setHospitalName(hospital?.name ?? 'Your hospital')
      setHospitalId(data.hospital_id)
    }
    void fetchProfile()
    return () => {
      cancelled = true
    }
  }, [sessionExpired, requestedHospitalId])

  const fetchResources = useCallback(async (hid: string) => {
    const seq = ++fetchSeqRef.current
    const { data, error } = await supabase.from('resources').select(COLS).eq('hospital_id', hid)
    if (seq !== fetchSeqRef.current) return
    if (error) {
      if (isAuthProblem(error)) return sessionExpired()
      setProfileError('Could not load bed counts. Check your connection and refresh.')
    } else {
      setResources(sortByCategoryOrder((data ?? []) as Resource[]))
    }
    setLoading(false)
  }, [sessionExpired])

  useEffect(() => {
    if (!hospitalId) return
    void fetchResources(hospitalId)
    const channel = supabase
      .channel(`staff-resources-${hospitalId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'resources', filter: `hospital_id=eq.${hospitalId}` },
        () => {
          void fetchResources(hospitalId)
        },
      )
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [hospitalId, fetchResources])

  async function handleLogout() {
    await supabase.auth.signOut()
    navigate('/staff', { replace: true })
  }

  function mergeRows(rows: Resource[]) {
    setResources((rs) => sortByCategoryOrder(rs.map((r) => rows.find((n) => n.id === r.id) ?? r)))
  }

  async function refreshSingleRow(resourceId: string): Promise<{ row: Resource | null; authFailed: boolean; netFailed: boolean }> {
    const { data, error } = await supabase
      .from('resources')
      .select(COLS)
      .eq('id', resourceId)
      .maybeSingle()
    if (error) {
      if (isAuthProblem(error)) return { row: null, authFailed: true, netFailed: false }
      return { row: null, authFailed: false, netFailed: true }
    }
    const row = (data as Resource | null) ?? null
    if (row) mergeRows([row])
    return { row, authFailed: false, netFailed: false }
  }

  /** Save a conditional row update with optimistic concurrency control.
   *  The UPDATE only matches if id, updated_at, total, and available match the loaded row. */
  async function commitRowUpdate(resource: Resource, patch: { available?: number | null; total?: number; category?: string }): Promise<boolean> {
    if (inFlightRef.current.has(resource.id)) return false
    inFlightRef.current.add(resource.id)
    setSaving((s) => ({ ...s, [resource.id]: true }))
    setSavedIds((s) => ({ ...s, [resource.id]: false }))
    setRowErrors((e) => { const ne = { ...e }; delete ne[resource.id]; return ne })

    try {
      let query = supabase
        .from('resources')
        .update(patch)
        .eq('id', resource.id)
        .eq('updated_at', resource.updated_at)
        .eq('total', resource.total)

      query = resource.available === null
        ? query.is('available', null)
        : query.eq('available', resource.available)

      const { data, error } = await query.select(COLS)

      if (error) {
        if (isAuthProblem(error)) { sessionExpired(); return false }
        if (error.code === '23505') {
          if (hospitalId) await fetchResources(hospitalId)
          setRowErrors((e) => ({ ...e, [resource.id]: 'That category name already exists for this hospital.' }))
        } else if (error.code === '23514') {
          const refreshed = await refreshSingleRow(resource.id)
          const outcome = classifyConstraintFailureRefresh(refreshed, {
            capacityMismatch: CAPACITY_MISMATCH_MSG,
            network: NETWORK,
            notSaved: NOT_SAVED,
          })
          if (outcome === 'auth') { sessionExpired(); return false }
          setRowErrors((e) => ({ ...e, [resource.id]: outcome.message }))
        } else {
          setRowErrors((e) => ({ ...e, [resource.id]: NETWORK }))
        }
        return false
      }

      if (!data || data.length !== 1) {
        const refreshed = await refreshSingleRow(resource.id)
        const outcome = classifyZeroRowRefresh(resource, refreshed, {
          conflict: CONFLICT_MSG,
          network: NETWORK,
          notSaved: NOT_SAVED,
        })
        if (outcome === 'auth') { sessionExpired(); return false }
        setRowErrors((e) => ({ ...e, [resource.id]: outcome.message }))
        return false
      }

      fetchSeqRef.current += 1
      mergeRows(data as Resource[])
      setSavedIds((s) => ({ ...s, [resource.id]: true }))
      return true
    } catch {
      setRowErrors((e) => ({ ...e, [resource.id]: NETWORK }))
      return false
    } finally {
      inFlightRef.current.delete(resource.id)
      setSaving((s) => { const ns = { ...s }; delete ns[resource.id]; return ns })
    }
  }

  async function setCount(resource: Resource, count: number): Promise<boolean> {
    const check = validateBedCountUpdate(count, resource.total)
    if (!check.ok) {
      setRowErrors((e) => ({ ...e, [resource.id]: check.error }))
      return false
    }
    return commitRowUpdate(resource, { available: count })
  }

  async function updateCapacity(resource: Resource, total: number, available: number | null): Promise<boolean> {
    if (available === null) {
      if (!Number.isInteger(total) || total < 0 || total > MAX_BEDS) {
        setRowErrors((e) => ({ ...e, [resource.id]: `Total beds must be a whole number from 0 to ${MAX_BEDS}.` }))
        return false
      }
    } else {
      const check = validateBedCountUpdate(available, total)
      if (!check.ok) {
        setRowErrors((e) => ({ ...e, [resource.id]: check.error }))
        return false
      }
    }
    return commitRowUpdate(resource, { total, available })
  }

  async function renameCategory(resource: Resource, newCategory: string): Promise<boolean> {
    const check = validateCategoryName(
      newCategory,
      resources.filter((r) => r.id !== resource.id).map((r) => r.category),
    )
    if (!check.ok) {
      setRowErrors((e) => ({ ...e, [resource.id]: check.error }))
      return false
    }
    return commitRowUpdate(resource, { category: check.category })
  }

  /** Explicitly confirm displayed bed counts without changing total or available.
   *  The database touch_updated_at trigger refreshes updated_at while conditional
   *  matching on id, updated_at, total, and available rejects concurrent edits. */
  async function confirmRow(resource: Resource): Promise<boolean> {
    return commitRowUpdate(resource, { available: resource.available, total: resource.total })
  }

  async function deleteCategory(resource: Resource): Promise<boolean> {
    if (inFlightRef.current.has(resource.id)) return false
    inFlightRef.current.add(resource.id)
    setSaving((s) => ({ ...s, [resource.id]: true }))
    setSavedIds((s) => ({ ...s, [resource.id]: false }))
    setRowErrors((e) => { const ne = { ...e }; delete ne[resource.id]; return ne })

    try {
      let query = supabase
        .from('resources')
        .delete()
        .eq('id', resource.id)
        .eq('updated_at', resource.updated_at)
        .eq('total', resource.total)

      query = resource.available === null
        ? query.is('available', null)
        : query.eq('available', resource.available)

      const { data, error } = await query.select('id')

      if (error) {
        if (isAuthProblem(error)) { sessionExpired(); return false }
        setRowErrors((e) => ({ ...e, [resource.id]: NETWORK }))
        return false
      }

      if (!data || data.length !== 1) {
        const refreshed = await refreshSingleRow(resource.id)
        const outcome = classifyZeroRowRefresh(resource, refreshed, {
          conflict: CONFLICT_MSG,
          network: NETWORK,
          notSaved: NOT_SAVED,
        })
        if (outcome === 'auth') { sessionExpired(); return false }
        setRowErrors((e) => ({ ...e, [resource.id]: outcome.message }))
        return false
      }

      fetchSeqRef.current += 1
      setResources((rs) => rs.filter((r) => r.id !== resource.id))
      return true
    } catch {
      setRowErrors((e) => ({ ...e, [resource.id]: NETWORK }))
      return false
    } finally {
      inFlightRef.current.delete(resource.id)
      setSaving((s) => { const ns = { ...s }; delete ns[resource.id]; return ns })
    }
  }

  /** Add a bed category or equipment item (allowed for this hospital by RLS). */
  async function createCategory(
    category: string,
    total: number,
    available: number,
    kind: ResourceKind = 'bed',
  ): Promise<boolean> {
    if (!hospitalId) return false
    const nameCheck = validateCategoryName(category, resources.map((r) => r.category))
    if (!nameCheck.ok) {
      setRowErrors((e) => ({ ...e, [category.trim() || category]: nameCheck.error }))
      return false
    }
    const cleanCategory = nameCheck.category
    const lockKey = `create:${cleanCategory.toLowerCase()}`
    if (inFlightRef.current.has(lockKey)) return false

    const check = validateBedCountUpdate(available, total)
    if (!check.ok) {
      setRowErrors((e) => ({ ...e, [cleanCategory]: check.error }))
      return false
    }
    inFlightRef.current.add(lockKey)
    setSaving((s) => ({ ...s, [cleanCategory]: true }))
    setRowErrors((e) => { const ne = { ...e }; delete ne[cleanCategory]; return ne })
    try {
      const { data, error } = await supabase
        .from('resources')
        .insert({ hospital_id: hospitalId, category: cleanCategory, kind, total, available })
        .select(COLS)
      if (error) {
        if (isAuthProblem(error)) { sessionExpired(); return false }
        if (error.code === '23505') {
          await fetchResources(hospitalId)
          setRowErrors((e) => ({ ...e, [cleanCategory]: `${cleanCategory} already exists for this hospital (names must be unique across beds and equipment) — refreshed your counts.` }))
        } else if (error.code === '23514') {
          setRowErrors((e) => ({ ...e, [cleanCategory]: CAPACITY_MISMATCH_MSG }))
        } else {
          setRowErrors((e) => ({ ...e, [cleanCategory]: NETWORK }))
        }
        return false
      } else if (!data || data.length !== 1) {
        setRowErrors((e) => ({ ...e, [cleanCategory]: NOT_SAVED }))
        return false
      } else {
        fetchSeqRef.current += 1
        setResources((rs) => sortByCategoryOrder([...rs, ...(data as Resource[])]))
        setSavedIds((s) => ({ ...s, [(data as Resource[])[0].id]: true }))
        return true
      }
    } catch {
      setRowErrors((e) => ({ ...e, [cleanCategory]: NETWORK }))
      return false
    } finally {
      inFlightRef.current.delete(lockKey)
      setSaving((s) => { const ns = { ...s }; delete ns[cleanCategory]; return ns })
    }
  }

  const bedResources = resources.filter((r) => normalizeKind(r.kind) === 'bed')
  const equipmentResources = resources.filter((r) => normalizeKind(r.kind) === 'equipment')
  const visibleResources = activeTab === 'bed' ? bedResources : equipmentResources

  const reportedRows = resources.filter((r) => r.available !== null)
  const unreportedCategories = [
    ...bedResources.filter((r) => r.available === null).map((r) => r.category),
    ...CATEGORIES.filter((c) => !resources.some((r) => r.category.toLowerCase() === c.toLowerCase())),
  ]
  const newest = reportedRows.length
    ? reportedRows.reduce((a, r) => (new Date(r.updated_at) > new Date(a) ? r.updated_at : a), reportedRows[0].updated_at)
    : null
  const staleCategories = reportedRows.filter((r) => isStale(r.updated_at)).map((r) => r.category)
  const anyStale = staleCategories.length > 0
  const missing = CATEGORIES.filter((c) => !resources.some((r) => r.category.toLowerCase() === c.toLowerCase()))

  return (
    <main className="min-h-screen bg-slate-950 text-white flex flex-col gap-5 p-4 sm:p-8 max-w-2xl mx-auto w-full">
      {ownerMode && (
        <div className="bg-cyan-950/70 border border-cyan-700 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 w-full">
          <p className="text-cyan-100 text-sm font-semibold">
            Owner mode - Managing {hospitalName}
          </p>
          <Link
            to="/admin"
            className="text-xs font-semibold text-cyan-200 underline hover:text-white"
          >
            Back to Admin
          </Link>
        </div>
      )}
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
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/"
            className="inline-flex items-center justify-center bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-sm font-semibold rounded-xl px-4 py-2.5 min-h-11 focus-visible:outline-2 focus-visible:outline-cyan-500 focus-visible:outline-offset-2 transition-colors"
          >
            Patient Portal
          </Link>
          <button
            onClick={handleLogout}
            className="bg-slate-700 hover:bg-slate-600 text-white text-sm font-semibold rounded-xl px-5 py-2.5 min-h-11 focus-visible:outline-2 focus-visible:outline-cyan-500 focus-visible:outline-offset-2 transition-colors"
          >
            Logout
          </button>
        </div>
      </div>

      {profileError && (
        <p role="alert" className="text-red-200 text-sm bg-red-950/50 border border-red-700 rounded-xl px-4 py-3 w-full">
          {profileError}{' '}
          <a href="/admin" className="underline font-semibold">Administrator? Open admin dashboard</a>
        </p>
      )}
      {loading && <p className="text-slate-400 text-sm">Loading bed counts…</p>}

      {!loading && hospitalId && (
        <div role="tablist" aria-label="Resource type" className="grid grid-cols-2 gap-2 bg-slate-900 border border-slate-800 p-1.5 rounded-2xl">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'bed'}
            onClick={() => setActiveTab('bed')}
            className={`min-h-11 rounded-xl text-sm font-semibold transition-colors ${
              activeTab === 'bed' ? 'bg-cyan-700 text-white' : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            Beds ({bedResources.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'equipment'}
            onClick={() => setActiveTab('equipment')}
            className={`min-h-11 rounded-xl text-sm font-semibold transition-colors ${
              activeTab === 'equipment' ? 'bg-cyan-700 text-white' : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            Equipment ({equipmentResources.length})
          </button>
        </div>
      )}

      {!loading && hospitalId && activeTab === 'bed' && unreportedCategories.length > 0 && (
        <p role="status" className="text-amber-200 text-sm bg-amber-950/50 border border-amber-700 rounded-xl px-4 py-3 w-full">
          Not yet reported: <span className="font-semibold">{unreportedCategories.join(', ')}</span>
        </p>
      )}

      {!loading && hospitalId && staleCategories.length > 0 && (
        <p role="status" className="text-amber-200 text-sm bg-amber-950/60 border border-amber-600 rounded-xl px-4 py-3 w-full">
          24-hour confirmation needed: <span className="font-semibold">{staleCategories.join(', ')}</span>. Confirm below if counts are still accurate or update changed numbers.
        </p>
      )}

      {!loading && hospitalId && visibleResources.map((r) => (
        <BedRow
          key={r.id}
          resource={r}
          existingCategories={resources.map((x) => x.category)}
          isSaving={!!saving[r.id]}
          error={rowErrors[r.id]}
          justSaved={!!savedIds[r.id]}
          onSetCount={setCount}
          onConfirmRow={confirmRow}
          onUpdateCapacity={updateCapacity}
          onRenameCategory={renameCategory}
          onDeleteCategory={deleteCategory}
        />
      ))}

      {!loading && hospitalId && activeTab === 'bed' && missing.map((c) => (
        <SetupRow key={c} category={c} busy={!!saving[c]} error={rowErrors[c]} onCreate={(cat, t, a) => createCategory(cat, t, a, 'bed')} />
      ))}

      {!loading && hospitalId && (
        <CustomCategorySetup
          key={activeTab}
          kind={activeTab}
          existingCategories={resources.map((r) => r.category)}
          savingMap={saving}
          rowErrors={rowErrors}
          onCreate={createCategory}
        />
      )}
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
