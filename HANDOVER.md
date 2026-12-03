# CareRoute – handover (read first)

Tumakuru hospital-bed availability app. React 19 + TypeScript + Vite + Tailwind 4 + Supabase + Vercel. Do NOT rewrite or change framework.
Repo: https://github.com/Nishanth-H05/careroute · Live: https://careroute-gamma.vercel.app · Supabase project ref: `zfwgcnsmkkuzcpslvmcn` (ap-southeast-2)
Env (Vercel + local `.env`): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (anon/publishable key only – NEVER the service-role key).

## Rules
No destructive SQL without the owner's approval. Never weaken RLS. No fake data/verification. Patient location stays on-device (do NOT use the `nearby_hospitals` RPC). Hospital data is "reported by hospital", never "verified" unless `source = hospital_confirmed`.

## Database (verified by read-only audit on 2026-12-02)
- `hospitals(id, name, address, phone, lat, lng, geom geography(Point,4326), created_at, verified)` – columns are **lat/lng**.
- `resources(id, hospital_id, category, total, available, updated_at, source)`; unique (hospital_id, category); category ∈ General | Semi-special | Special | ICU; `source` ∈ demo | hospital_reported | hospital_confirmed; CHECK 0 ≤ available ≤ total.
- `staff_profiles(user_id PK → auth.users, hospital_id)` – one hospital per staff login. `doctor_availability` exists but is unused (deferred).
- RLS ON everywhere. Public SELECT on hospitals/resources. Staff ALL on `resources` only where `hospital_id` = their own. Staff read own `staff_profiles` row. No write policy on hospitals.
- Triggers (already in DB): `touch_updated_at` (BEFORE UPDATE → updated_at = now()), `force_reported_source` (signed-in writes always become `hospital_reported`). So the browser must NOT send updated_at/source.
- Realtime publication includes `resources`.
- Test data only: Charaka Hospital (real-looking), `Clinic B (test)`, `TEST Hospital (delete later)`. 3 auth users (2 → TEST Hospital, 1 → Clinic B). Ask owner before deleting anything.

## Done in code (local build OK: tsc + vite build + 13 unit tests via `npx tsx --test tests/search.test.ts`)
- Patient page: correct columns, name search, 5→10→20→50 km expansion, directions/call links, manual town picker, realtime-safe filter (derived state), error ≠ empty.
- Staff dashboard: DB-generated timestamps, success judged by returned row (RLS-blocked write = error), **conditional-update concurrency protection** (`.eq('updated_at', resource.updated_at).eq('total', resource.total)` with `classifyZeroRowRefresh` / `classifyConstraintFailureRefresh` in `src/lib/staffValidation.ts` so concurrent edits never silently overwrite), strict validation, add missing bed category, expired-session handling. **The `"Counts are still correct"` bulk-confirm button was intentionally removed** because a bulk timestamp refresh could make stale counts look fresh without staff actually re-verifying each category.
- Freshness rules (`src/lib/search.ts`): `STALE_MINUTES = 120`. `getFreshness(updated_at, now)` classifies timestamps as `'fresh'` ($\le 120$ min), `'stale'` ($> 120$ min), or `'unknown'` (missing/invalid/future). Category filtering (`General`, `Semi-special`, `Special`, `ICU`) only matches rows with `source !== 'demo'`, `available > 0`, and `freshness === 'fresh'`.
- Patient page (`/`): separates `Service capability: Not confirmed` from bed availability (`Not reported – call to ask`), disables category chips when no real reports exist, includes both coordinate `Directions` and `Open in Maps (by name)` links, and lazy-loads `/staff`, `/staff/dashboard`, and `/admin` in `App.tsx`.
- Admin dashboard `/admin` (`src/pages/AdminDashboard.tsx`): overview + add/edit hospitals. It needs the migration below; without it the page says "Admin access has not been set up".
- Fixed text corruption (UTF-8 double-encoding + BOM) in 3 files.

## NOT done / NOT verified – do these next
1. **Apply admin migration** `supabase/proposed/20261202_admin_authorization.sql` (additive; has rollback in comments) – owner approval required. Then insert the first admin row (see step 7 in the file).
2. **Test in a real browser** (nothing has been browser-tested):
   - Patient: allow location → list sorted by distance; deny location → town picker works; search "Charaka"; ICU chip hides hospitals with 0/unreported ICU; Call and Directions links open; offline banner.
   - Staff (log in as each test user): +/- and exact-number save show "✓ Saved"; patient page in a second tab updates WITHOUT reload and keeps its filter; "Counts are still correct" refreshes timestamps with counts unchanged; negative / decimal / over-total input rejected; the Clinic B staff cannot change TEST Hospital rows (RLS).
   - Admin: non-admin login sees "not an administrator"; admin sees counts; add + edit a hospital.
   - Mobile width ~375px; check the PWA installs.
3. Run `security-test.mjs` (needs real test credentials in env) and confirm it passes.
4. Hardening (needs owner approval): revoke TRUNCATE from anon/authenticated on public tables; set `search_path` on `force_reported_source`, `touch_updated_at`; enable leaked-password protection in Supabase Auth settings; confirm public sign-ups are disabled (staff accounts are created by the owner only).
5. Housekeeping: stray `~$ackage.json` file in repo root (Word lock file) can be deleted; `leaflet` is installed but unused (map = future work); ESLint has no config.
6. Deferred by design: oxygen/ventilator equipment, doctor availability, map view.
