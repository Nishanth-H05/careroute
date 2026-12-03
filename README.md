# CareRoute

> Real-time hospital bed availability & directory for **Tumakuru, Karnataka**.

## What is this?

CareRoute is a free, public, information-only platform showing hospital listings and reported bed availability across Tumakuru. No ads, no user tracking, and no paid map APIs.

| Route | Who | Purpose |
|---|---|---|
| `/` | Anyone | Search hospitals, filter by bed category, call, or open directions |
| `/staff` | Hospital staff | Email + password login (no self-signup) |
| `/staff/dashboard` | Hospital staff | Update bed counts for their own hospital only |
| `/admin` | Administrator | Network overview and hospital directory management |

## Architecture

- **Frontend:** React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + React Router v7 (`AdminDashboard`, `StaffLogin`, and `StaffDashboard` are lazy-loaded via `React.lazy` to keep `/` lightweight).
- **Backend:** Supabase (PostgreSQL + PostGIS `geography(Point,4326)` + Auth + Realtime on `public.resources`).
- **PWA:** `vite-plugin-pwa` with `NetworkFirst` caching for Supabase API calls so bed counts are never served stale from cache.
- **On-device location:** Patient GPS coordinates stay in browser memory (`PatientSearch.tsx`) and are never sent to any server; distances are computed client-side via Haversine (`src/lib/search.ts`).

## Security Model

- **Row Level Security (RLS)** is enabled on `hospitals`, `resources`, `staff_profiles`, `doctor_availability`, and `admin_users`.
- **Public read:** Anonymous users can `SELECT` `hospitals` and `resources` only.
- **Staff writes:** Staff can `INSERT`/`UPDATE` `resources` only where `hospital_id` matches their row in `public.staff_profiles`. Staff cannot edit `hospitals` or other hospitals' `resources`.
- **Database triggers:** `touch_updated_at()` sets `updated_at = now()` on the server, and `force_reported_source()` forces `source = 'hospital_reported'` on signed-in staff writes so clients cannot spoof timestamps or `hospital_confirmed` status.
- **Admin access:** `public.admin_users` (no client write policies) + `SECURITY DEFINER` function `public.is_admin()` gate `/admin` hospital inserts/updates and `staff_profiles` reads.
- **Concurrency & freshness:** Staff updates use conditional updates (`eq('updated_at', ...)` and `eq('total', ...)`) in `StaffDashboard.tsx` / `src/lib/staffValidation.ts`. Bulk `"Counts are still correct"` refresh was removed so stale counts (`> 120 min`) cannot be masked as fresh.

## Data Sources & Limitations

- **30 hospital listings** in Tumakuru; **only a pilot hospital has reported beds** (all other hospitals currently show `Not reported – call to ask`).
- **Service capability is not verified:** Every hospital card displays `Service capability: Not confirmed`. Always call the hospital to confirm emergency, ICU, maternity, trauma, or inpatient services.
- **Directory phone numbers are unverified** and sourced from public directories.
- **Google listings were used only as a manual reference** during directory reconciliation; CareRoute does not call Google Places APIs at runtime.

## Getting Started

```bash
# 1. Clone the repo
git clone <repo-url>
cd careroute

# 2. Install dependencies
npm install

# 3. Set up environment variables
cp .env.example .env
# Edit .env and add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY

# 4. Start the dev server
npm run dev
```

## Environment Variables

| Variable | Description |
|---|---|
| `VITE_SUPABASE_URL` | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Supabase anonymous (publishable) key — **never** use the `service_role` key |

> Never commit `.env`. It is in `.gitignore`. Commit `.env.example` only.

## Verification Commands

```bash
npm run lint
node --test tests/search.test.ts
npm run build
```
