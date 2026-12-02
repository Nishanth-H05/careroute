-- CareRoute: admin authorization. ADDITIVE ONLY - nothing existing is dropped, renamed or loosened.
-- Staff and public policies on resources / hospitals-read / staff_profiles-own-row stay exactly as they are.

-- 1. Who is an admin. Rows can only be added from the Supabase dashboard / SQL editor (service role),
--    never from the app: there are deliberately NO insert/update/delete policies.
create table public.admin_users (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;
revoke all on public.admin_users from anon, authenticated;
grant select on public.admin_users to authenticated;
create policy "admin reads own row" on public.admin_users
  for select to authenticated using (user_id = (select auth.uid()));

-- 2. Server-side admin check used by every admin policy below.
create function public.is_admin() returns boolean
  language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.admin_users where user_id = (select auth.uid())); $$;
revoke execute on function public.is_admin() from public, anon;
grant  execute on function public.is_admin() to authenticated;

-- 3. Admins may add and edit hospitals (NOT delete). Staff still cannot touch hospitals.
grant insert, update on public.hospitals to authenticated;
create policy "admin insert hospitals" on public.hospitals
  for insert to authenticated with check ((select public.is_admin()));
create policy "admin update hospitals" on public.hospitals
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- 4. Admins may see which staff login belongs to which hospital (staff still see only their own row).
create policy "admin reads all staff profiles" on public.staff_profiles
  for select to authenticated using ((select public.is_admin()));

-- 5. Keep hospitals.geom in sync with lat/lng (nothing maintained it before, so new hospitals would have geom = null).
create function public.sync_hospital_geom() returns trigger
  language plpgsql set search_path = public
as $$ begin new.geom := st_setsrid(st_makepoint(new.lng, new.lat), 4326)::geography; return new; end $$;
revoke execute on function public.sync_hospital_geom() from public, anon, authenticated;
create trigger hospitals_sync_geom before insert or update of lat, lng on public.hospitals
  for each row execute function public.sync_hospital_geom();

-- 6. Reject impossible coordinates (all 3 existing rows already satisfy this).
alter table public.hospitals add constraint hospitals_lat_lng_range
  check (lat between -90 and 90 and lng between -180 and 180);

-- 7. FIRST ADMIN - run separately, with the real email, after the above succeeds:
--    insert into public.admin_users (user_id) select id from auth.users where email = 'YOUR_EMAIL_HERE';

-- ROLLBACK (if ever needed):
--   drop trigger hospitals_sync_geom on public.hospitals; drop function public.sync_hospital_geom();
--   drop policy "admin reads all staff profiles" on public.staff_profiles;
--   drop policy "admin update hospitals" on public.hospitals; drop policy "admin insert hospitals" on public.hospitals;
--   revoke insert, update on public.hospitals from authenticated;
--   alter table public.hospitals drop constraint hospitals_lat_lng_range;
--   drop function public.is_admin(); drop table public.admin_users;
