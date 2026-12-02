-- CareRoute: Seed LIVE Tumakuru hospitals (DRAFT - DO NOT RUN WITHOUT OWNER APPROVAL)
-- Safe & idempotent: INSERT ... WHERE NOT EXISTS (matches on name). verified = false for all.
-- Note: Charaka Hospital already exists in DB (reused, not re-inserted).
-- Note: No emergency claims stored; directory phones are unverified.

INSERT INTO public.hospitals (name, address, phone, lat, lng, verified)
SELECT 'District Hospital, Tumakuru', 'Ward No. 18, Tumakuru 572101', NULL, 13.339988, 77.100016, false
WHERE NOT EXISTS (SELECT 1 FROM public.hospitals WHERE name = 'District Hospital, Tumakuru');

INSERT INTO public.hospitals (name, address, phone, lat, lng, verified)
SELECT 'Vinayaka Hospital', '1st Main Road, opp. Tumkur University, S.S. Circle, Ashok Nagar, Tumakuru 572102', '+91 816 225 4231', 13.337071, 77.117876, false
WHERE NOT EXISTS (SELECT 1 FROM public.hospitals WHERE name = 'Vinayaka Hospital');

INSERT INTO public.hospitals (name, address, phone, lat, lng, verified)
SELECT 'Kasturba Hospital', 'S.S. Puram Main Road, Coffee Board Colony, Tumakuru 572102', '+91 816 402 1011', 13.332277, 77.112823, false
WHERE NOT EXISTS (SELECT 1 FROM public.hospitals WHERE name = 'Kasturba Hospital');

INSERT INTO public.hospitals (name, address, phone, lat, lng, verified)
SELECT 'Aruna Hospital', 'Dr. Radhakrishnan Road, S.S. Puram, Tumakuru 572102', '+91 816 227 6408', 13.337538, 77.108735, false
WHERE NOT EXISTS (SELECT 1 FROM public.hospitals WHERE name = 'Aruna Hospital');

INSERT INTO public.hospitals (name, address, phone, lat, lng, verified)
SELECT 'Aditya Orthopaedic & Trauma Centre', 'Sri Shivakumara Swamy Circle, B.H. Road, Tumakuru 572103', '+91 88614 24111', 13.337621, 77.116937, false
WHERE NOT EXISTS (SELECT 1 FROM public.hospitals WHERE name = 'Aditya Orthopaedic & Trauma Centre');

INSERT INTO public.hospitals (name, address, phone, lat, lng, verified)
SELECT 'Surya Hospital', '1st Main, Vinayaka Nagar, Jaya Chamarajendra Road, Tumakuru 572101', '+91 87925 48100', 13.340448, 77.097337, false
WHERE NOT EXISTS (SELECT 1 FROM public.hospitals WHERE name = 'Surya Hospital');

INSERT INTO public.hospitals (name, address, phone, lat, lng, verified)
SELECT 'Pragathi Hospital', '1st Cross, S.S. Puram, Tumakuru', '+91 816 227 3434', 13.332788, 77.109734, false
WHERE NOT EXISTS (SELECT 1 FROM public.hospitals WHERE name = 'Pragathi Hospital');

INSERT INTO public.hospitals (name, address, phone, lat, lng, verified)
SELECT 'Thammaiah Hospital', 'Stadium Road, Kuvempunagar, Venkatesh Rao Colony, Tumakuru 572103', '+91 816 227 3420', 13.342613, 77.119391, false
WHERE NOT EXISTS (SELECT 1 FROM public.hospitals WHERE name = 'Thammaiah Hospital');

INSERT INTO public.hospitals (name, address, phone, lat, lng, verified)
SELECT 'THS Super Speciality Hospital', '805/8, Bangalore-Honnavar Hwy, Tumakuru', '+91 63643 44024', 13.343141, 77.094411, false
WHERE NOT EXISTS (SELECT 1 FROM public.hospitals WHERE name = 'THS Super Speciality Hospital');

INSERT INTO public.hospitals (name, address, phone, lat, lng, verified)
SELECT 'Sri Manjunatha Hospital', 'Shettihalli Main Rd, Tumakuru', '+91 816 229 2102', 13.317307, 77.121388, false
WHERE NOT EXISTS (SELECT 1 FROM public.hospitals WHERE name = 'Sri Manjunatha Hospital');

INSERT INTO public.hospitals (name, address, phone, lat, lng, verified)
SELECT 'Mahesh Orthopaedic and Trauma Centre', '3rd Cross K R Extension, Sri Chamundeshwari Temple Road, Tumakuru', '+91 816 227 0868', 13.337201, 77.098159, false
WHERE NOT EXISTS (SELECT 1 FROM public.hospitals WHERE name = 'Mahesh Orthopaedic and Trauma Centre');
