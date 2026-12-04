-- CareRoute: Phase 7A — Support Hospital-Specific (Custom) Bed Categories
-- APPLIED: Successfully executed and verified in Supabase on 2026-12-04.
--
-- What this migration does:
--   1. Verifies preflight preconditions (expected constraints exist, no invalid or duplicate rows).
--   2. Drops ONLY `resources_category_check` (which restricted `category` to 4 fixed values).
--   3. Adds `resources_category_length_check` requiring trimmed, non-empty names of 2..60 chars.
--   4. Adds a case-insensitive unique index `resources_hospital_id_category_ci_uidx` on
--      `(hospital_id, lower(btrim(category)))` to prevent duplicates like 'ICU' vs 'icu'.
--   5. Keeps `resources_hospital_id_category_key` (UNIQUE (hospital_id, category)) intact:
--      removing it is unnecessary because `(hospital_id, lower(btrim(category)))` is strictly
--      stronger, and keeping it preserves `ON CONFLICT (hospital_id, category)` compatibility.
--   6. Preserves all existing rows, IDs, bed-count checks, source checks, FKs, PKs, RLS, triggers,
--      and Realtime publication settings.

BEGIN;

-- 1. Preflight checks (abort cleanly if preconditions do not match)
DO $$
DECLARE
  v_has_cat_check boolean;
  v_has_uniq_key boolean;
  v_bad_rows int;
  v_ci_dups int;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.resources'::regclass
      AND conname = 'resources_category_check'
      AND contype = 'c'
  ) INTO v_has_cat_check;

  IF NOT v_has_cat_check THEN
    RAISE EXCEPTION 'Aborting: expected CHECK constraint resources_category_check not found on public.resources.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.resources'::regclass
      AND conname = 'resources_hospital_id_category_key'
      AND contype = 'u'
  ) INTO v_has_uniq_key;

  IF NOT v_has_uniq_key THEN
    RAISE EXCEPTION 'Aborting: expected UNIQUE constraint resources_hospital_id_category_key not found on public.resources.';
  END IF;

  IF to_regclass('public.resources_hospital_id_category_ci_uidx') IS NOT NULL THEN
    RAISE EXCEPTION 'Aborting: index public.resources_hospital_id_category_ci_uidx already exists.';
  END IF;

  -- Confirm all existing rows satisfy trimmed 2..60 char rule
  SELECT count(*) INTO v_bad_rows
  FROM public.resources
  WHERE category IS NULL
     OR category <> btrim(category)
     OR char_length(category) < 2
     OR char_length(category) > 60;

  IF v_bad_rows <> 0 THEN
    RAISE EXCEPTION 'Aborting: % existing resource row(s) fail trimmed 2..60 char check.', v_bad_rows;
  END IF;

  -- Confirm no existing case-insensitive / trimmed duplicates
  SELECT count(*) INTO v_ci_dups
  FROM (
    SELECT hospital_id, lower(btrim(category))
    FROM public.resources
    GROUP BY hospital_id, lower(btrim(category))
    HAVING count(*) > 1
  ) d;

  IF v_ci_dups <> 0 THEN
    RAISE EXCEPTION 'Aborting: % existing case-insensitive duplicate (hospital_id, category) group(s) found.', v_ci_dups;
  END IF;
END $$;

-- 2. Drop ONLY the 4-value category CHECK constraint
ALTER TABLE public.resources
  DROP CONSTRAINT resources_category_check;

-- 3. Require non-null, trimmed, non-empty category names between 2 and 60 characters
ALTER TABLE public.resources
  ADD CONSTRAINT resources_category_length_check
  CHECK (
    category IS NOT NULL
    AND category = btrim(category)
    AND char_length(category) BETWEEN 2 AND 60
  );

-- 4. Prevent duplicate categories per hospital regardless of case or surrounding spaces
CREATE UNIQUE INDEX resources_hospital_id_category_ci_uidx
  ON public.resources (hospital_id, lower(btrim(category)));

-- 5. Post-migration verification
DO $$
DECLARE
  v_has_len_check boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.resources'::regclass
      AND conname = 'resources_category_length_check'
      AND contype = 'c'
  ) INTO v_has_len_check;

  IF NOT v_has_len_check OR to_regclass('public.resources_hospital_id_category_ci_uidx') IS NULL THEN
    RAISE EXCEPTION 'Post-check failed: expected constraint or index missing.';
  END IF;
END $$;

COMMIT;

-- ROLLBACK (only if needed, and only if no custom category rows exist yet):
-- BEGIN;
-- DROP INDEX IF EXISTS public.resources_hospital_id_category_ci_uidx;
-- ALTER TABLE public.resources DROP CONSTRAINT IF EXISTS resources_category_length_check;
-- ALTER TABLE public.resources ADD CONSTRAINT resources_category_check
--   CHECK (category IN ('General', 'Semi-special', 'Special', 'ICU'));
-- COMMIT;
