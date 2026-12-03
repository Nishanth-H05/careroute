# CareRoute — 5-Minute Live Demo Script

> **Note:** Any reported count or `Listing verified` badge on **Vinayaka Hospital** (`VINAYAKA HOSPITAL TUMKUR`) in the pilot environment is a **test entry** for demonstration only. Do not treat it as live clinical capacity.

## Minute 1 — Patient Search (`/`)
1. Open `/` on a mobile viewport (~375 px width).
2. Point out the sticky header with the always-visible red **Call 112** button and the emergency disclaimer.
3. Tap **Find hospitals near me** (or pick **Tumakuru (city centre)** from the town dropdown if location is denied) to sort all **30** hospital listings by straight-line distance.
4. Highlight the honest empty-state safeguards:
   - The notice: *"No hospitals have submitted bed availability reports yet..."* (when no real reports exist) and disabled bed-category chips.
   - Every card shows **Service capability: Not confirmed** and **Not reported – call to ask** (never `0` for missing data).
   - **Call**, **Directions** (coordinates), and **Open in Maps (by name)** buttons all have 48 px+ touch targets.

## Minute 2 — Staff Update (`/staff` → `/staff/dashboard`)
1. Open `/staff` in a second tab and sign in with a linked staff account (note: Vinayaka's test entry is used for pilot/demo).
2. On `/staff/dashboard`, show that staff only see their own hospital (enforced by Supabase RLS on `staff_profiles`).
3. Use the giant **+** / **−** buttons or exact-number input to update an available bed count (e.g. `ICU`).
4. Point out the **✓ Saved – patients can see this now** confirmation banner and server-generated `Updated just now` timestamp.

## Minute 3 — Live Realtime Change (`/`)
1. Switch back to the `/` patient tab **without reloading**.
2. Show the updated bed count, availability bar, **✓ Fresh** badge, and **Reported by hospital** badge appearing automatically via Supabase Realtime.
3. Show that the bed-category filter chips (`General`, `Semi-special`, `Special`, `ICU`) are now enabled and filtering by `ICU` keeps only hospitals with fresh `> 0` ICU beds.

## Minute 4 — Stale Warning & Concurrency Safety
1. Explain the `120`-minute freshness threshold (`STALE_MINUTES = 120`):
   - Counts older than 2 hours display **⚠ Possibly outdated** and are excluded from category filtering so patients are not misled.
   - Explain why the old bulk `"Counts are still correct"` button was intentionally removed: staff must confirm or update counts individually rather than refreshing all timestamps in one click.
   - Note conditional-update concurrency protection: if two staff tabs edit the same category at once, the second save is rejected cleanly with a conflict prompt.

## Minute 5 — Admin Overview (`/admin`)
1. Navigate to `/admin` (lazy-loaded route) and sign in as an admin listed in `public.admin_users`.
2. Show the summary cards (*Registered hospitals*, *Reporting (fresh)*, *Stale*, *Unreported*, *No staff login linked*) and the *Reported beds by category* table (demo data excluded).
3. Show the *Add / Edit hospital* form and point out that `Listing verified` only confirms directory details—never medical services or bed availability.
