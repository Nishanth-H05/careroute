// Pure validation helpers for staff bed-reporting – no React/Supabase so they can be unit-tested.
export const MAX_BEDS = 9999

export const CONFLICT_MSG = 'Another staff session changed this category. Review the latest count before saving.'
export const CAPACITY_MISMATCH_MSG =
  'Save rejected: available beds cannot exceed the hospital’s current total bed capacity. The latest capacity has been loaded.'

export function hasRowChanged(
  prev: { updated_at: string; total: number; available: number | null; category?: string },
  latest: { updated_at: string; total: number; available: number | null; category?: string },
): boolean {
  return (
    prev.updated_at !== latest.updated_at ||
    prev.total !== latest.total ||
    prev.available !== latest.available ||
    (prev.category !== undefined && latest.category !== undefined && prev.category !== latest.category)
  )
}

export type RefreshOutcome<T> = {
  row: T | null
  authFailed: boolean
  netFailed: boolean
}

export function classifyConstraintFailureRefresh<T>(
  refreshed: RefreshOutcome<T>,
  messages: { capacityMismatch: string; network: string; notSaved: string },
): 'auth' | { message: string } {
  if (refreshed.authFailed) return 'auth'
  if (refreshed.netFailed) return { message: messages.network }
  if (!refreshed.row) return { message: messages.notSaved }
  return { message: messages.capacityMismatch }
}

export function classifyZeroRowRefresh<T extends { updated_at: string; total: number; available: number | null; category?: string }>(
  prev: { updated_at: string; total: number; available: number | null; category?: string },
  refreshed: RefreshOutcome<T>,
  messages: { conflict: string; network: string; notSaved: string },
): 'auth' | { message: string } {
  if (refreshed.authFailed) return 'auth'
  if (refreshed.netFailed) return { message: messages.network }
  if (!refreshed.row) return { message: messages.notSaved }
  return hasRowChanged(prev, refreshed.row)
    ? { message: messages.conflict }
    : { message: messages.notSaved }
}

export type ValidationResult =
  | { ok: true }
  | { ok: false; error: string }

export type SetupValidationResult =
  | { ok: true; total: number; available: number }
  | { ok: false; error: string }

export type CapacityEditValidationResult =
  | { ok: true; total: number; available: number | null }
  | { ok: false; error: string }

/** Strict whole-number parser: "3" ok, "3.5", "-1", "1e3", "" and " " are rejected. */
export function parseBedInt(text: string, max: number = MAX_BEDS): number | null {
  const trimmed = text.trim()
  if (!/^\d{1,5}$/.test(trimmed)) return null
  const n = Number(trimmed)
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null
}

/** Validate a bed availability update against total beds. */
export function validateBedCountUpdate(available: number, total: number): ValidationResult {
  if (!Number.isInteger(total) || total < 0 || total > MAX_BEDS) {
    return { ok: false, error: `Total beds must be a whole number from 0 to ${MAX_BEDS}.` }
  }
  if (!Number.isInteger(available)) {
    return { ok: false, error: 'Available beds must be a whole number.' }
  }
  if (available < 0) {
    return { ok: false, error: 'Available beds cannot be negative.' }
  }
  if (available > total) {
    return { ok: false, error: `Available beds (${available}) cannot exceed total beds (${total}).` }
  }
  return { ok: true }
}

/** Normalize a custom or standard bed category name by trimming and collapsing whitespace. */
export function normalizeCategoryName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ')
}

/** Validate a bed category name: trimmed, 2–60 chars, non-blank, no case-insensitive duplicate. */
export function validateCategoryName(
  raw: string,
  existingCategories: string[],
): { ok: true; category: string } | { ok: false; error: string } {
  const category = normalizeCategoryName(raw)
  if (category.length === 0) {
    return { ok: false, error: 'Enter a bed category name.' }
  }
  if (category.length < 2) {
    return { ok: false, error: 'Category name must be at least 2 characters.' }
  }
  if (category.length > 60) {
    return { ok: false, error: 'Category name must be 60 characters or fewer.' }
  }
  const lower = category.toLowerCase()
  if (existingCategories.some((c) => normalizeCategoryName(c).toLowerCase() === lower)) {
    return { ok: false, error: `“${category}” is already listed for this hospital.` }
  }
  return { ok: true, category }
}

/** Validate renaming an existing bed category: excludes currentCategory from duplicate checks
 *  so case-only fixes work, and requires confirmation when available is non-NULL. */
export function validateCategoryRename(
  raw: string,
  existingCategories: string[],
  currentCategory: string,
  options: { wasAvailableNull: boolean; confirmedAvailable: boolean },
): { ok: true; category: string } | { ok: false; error: string } {
  const currentNorm = normalizeCategoryName(currentCategory).toLowerCase()
  let excludedSelf = false
  const others = existingCategories.filter((c) => {
    if (!excludedSelf && normalizeCategoryName(c).toLowerCase() === currentNorm) {
      excludedSelf = true
      return false
    }
    return true
  })
  const nameCheck = validateCategoryName(raw, others)
  if (!nameCheck.ok) return nameCheck
  if (!options.wasAvailableNull && !options.confirmedAvailable) {
    return { ok: false, error: 'Confirm that the available bed count is still accurate before renaming.' }
  }
  return nameCheck
}

/** Validate text inputs for setting up a new bed category row. */
export function validateCategorySetup(totalText: string, availableText: string): SetupValidationResult {
  const tTrim = totalText.trim()
  const aTrim = availableText.trim()
  if (tTrim === '' || aTrim === '') {
    return { ok: false, error: 'Enter both total beds and available beds.' }
  }
  const total = parseBedInt(tTrim, MAX_BEDS)
  if (total === null) {
    return { ok: false, error: `Total beds must be a whole number from 0 to ${MAX_BEDS}.` }
  }
  const available = parseBedInt(aTrim, MAX_BEDS)
  if (available === null) {
    return { ok: false, error: 'Available beds must be a whole number (0 or more).' }
  }
  const check = validateBedCountUpdate(available, total)
  if (!check.ok) return check
  return { ok: true, total, available }
}

/** Validate inline capacity edits (total + available), preserving NULL availability when unset
 *  and requiring explicit confirmation whenever a non-NULL availability count is saved. */
export function validateCapacityEdit(
  totalText: string,
  availableText: string,
  options: { wasAvailableNull: boolean; confirmedAvailable: boolean },
): CapacityEditValidationResult {
  const tTrim = totalText.trim()
  if (tTrim === '') {
    return { ok: false, error: `Enter total beds (0 to ${MAX_BEDS}).` }
  }
  const total = parseBedInt(tTrim, MAX_BEDS)
  if (total === null) {
    return { ok: false, error: `Total beds must be a whole number from 0 to ${MAX_BEDS}.` }
  }

  const aTrim = availableText.trim()
  if (aTrim === '') {
    if (!options.wasAvailableNull) {
      return { ok: false, error: 'Enter available beds (0 or more).' }
    }
    return { ok: true, total, available: null }
  }

  const available = parseBedInt(aTrim, MAX_BEDS)
  if (available === null) {
    return { ok: false, error: 'Available beds must be a whole number (0 or more).' }
  }
  const check = validateBedCountUpdate(available, total)
  if (!check.ok) return check
  if (!options.confirmedAvailable) {
    return { ok: false, error: 'Confirm that the available bed count is still accurate before saving.' }
  }
  return { ok: true, total, available }
}
