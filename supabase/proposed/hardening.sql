-- CareRoute: optional database hardening (DRAFT - DO NOT RUN WITHOUT OWNER APPROVAL)
-- Safe and additive: tightens privileges and function search_path without affecting app behaviour.

-- 1. Revoke TRUNCATE from anon and authenticated on all public tables
revoke truncate on public.hospitals, public.resources, public.staff_profiles, public.doctor_availability
  from anon, authenticated;

-- 2. Lock search_path on trigger functions so schema resolution cannot be shadowed
alter function public.touch_updated_at() set search_path = '';
alter function public.force_reported_source() set search_path = '';
