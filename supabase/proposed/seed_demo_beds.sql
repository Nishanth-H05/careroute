-- CareRoute: OPTIONAL demo bed counts for 8 LIVE hospitals (DRAFT - DO NOT RUN WITHOUT OWNER APPROVAL)
-- All rows use source = 'demo' and will display 'Demo data' in the UI.
-- Safe & idempotent: ON CONFLICT (hospital_id, category) DO NOTHING.

INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'General', 80, 22, 'demo' FROM public.hospitals WHERE name = 'District Hospital, Tumakuru' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'ICU', 16, 3, 'demo' FROM public.hospitals WHERE name = 'District Hospital, Tumakuru' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'Semi-special', 20, 6, 'demo' FROM public.hospitals WHERE name = 'District Hospital, Tumakuru' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'Special', 10, 2, 'demo' FROM public.hospitals WHERE name = 'District Hospital, Tumakuru' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'General', 40, 12, 'demo' FROM public.hospitals WHERE name = 'Vinayaka Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'ICU', 10, 2, 'demo' FROM public.hospitals WHERE name = 'Vinayaka Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'Semi-special', 15, 5, 'demo' FROM public.hospitals WHERE name = 'Vinayaka Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'Special', 10, 3, 'demo' FROM public.hospitals WHERE name = 'Vinayaka Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'General', 35, 9, 'demo' FROM public.hospitals WHERE name = 'Kasturba Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'ICU', 8, 1, 'demo' FROM public.hospitals WHERE name = 'Kasturba Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'Semi-special', 12, 4, 'demo' FROM public.hospitals WHERE name = 'Kasturba Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'Special', 8, 2, 'demo' FROM public.hospitals WHERE name = 'Kasturba Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'General', 30, 8, 'demo' FROM public.hospitals WHERE name = 'Aruna Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'ICU', 6, 2, 'demo' FROM public.hospitals WHERE name = 'Aruna Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'Semi-special', 10, 3, 'demo' FROM public.hospitals WHERE name = 'Aruna Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'Special', 6, 1, 'demo' FROM public.hospitals WHERE name = 'Aruna Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'General', 25, 7, 'demo' FROM public.hospitals WHERE name = 'Aditya Orthopaedic & Trauma Centre' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'ICU', 6, 1, 'demo' FROM public.hospitals WHERE name = 'Aditya Orthopaedic & Trauma Centre' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'Semi-special', 10, 4, 'demo' FROM public.hospitals WHERE name = 'Aditya Orthopaedic & Trauma Centre' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'Special', 5, 2, 'demo' FROM public.hospitals WHERE name = 'Aditya Orthopaedic & Trauma Centre' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'General', 24, 6, 'demo' FROM public.hospitals WHERE name = 'Surya Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'ICU', 6, 2, 'demo' FROM public.hospitals WHERE name = 'Surya Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'Semi-special', 8, 2, 'demo' FROM public.hospitals WHERE name = 'Surya Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'Special', 6, 1, 'demo' FROM public.hospitals WHERE name = 'Surya Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'General', 20, 5, 'demo' FROM public.hospitals WHERE name = 'Pragathi Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'ICU', 4, 1, 'demo' FROM public.hospitals WHERE name = 'Pragathi Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'Semi-special', 8, 3, 'demo' FROM public.hospitals WHERE name = 'Pragathi Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'Special', 4, 1, 'demo' FROM public.hospitals WHERE name = 'Pragathi Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'General', 25, 10, 'demo' FROM public.hospitals WHERE name = 'Thammaiah Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'ICU', 5, 1, 'demo' FROM public.hospitals WHERE name = 'Thammaiah Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'Semi-special', 8, 2, 'demo' FROM public.hospitals WHERE name = 'Thammaiah Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;
INSERT INTO public.resources (hospital_id, category, total, available, source) SELECT id, 'Special', 5, 2, 'demo' FROM public.hospitals WHERE name = 'Thammaiah Hospital' ON CONFLICT (hospital_id, category) DO NOTHING;

-- ============================================================================
-- CLEANUP QUERY (DO NOT RUN NOW) - removes ONLY demo resource rows later:
--   DELETE FROM public.resources WHERE source = 'demo';
-- ============================================================================