-- READ-ONLY checks for 20261209110000_hab_faq.sql. Run with psql (owner URI) after the apply: every row must say ok = true. Nothing here writes.
SELECT 'provider_profiles.faq exists (jsonb, nullable)' AS check,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='provider_profiles' AND column_name='faq' AND data_type='jsonb' AND is_nullable='YES') AS ok
UNION ALL
SELECT 'experiences.faq exists (jsonb, nullable)',
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='experiences' AND column_name='faq' AND data_type='jsonb' AND is_nullable='YES')
UNION ALL
SELECT 'the two CHECK constraints exist', (SELECT count(*) FROM pg_constraint WHERE conname IN ('provider_faq_shape_chk','experience_faq_shape_chk')) = 2
UNION ALL
SELECT 'hab_app can SELECT and UPDATE provider_profiles.faq', has_column_privilege('hab_app', 'public.provider_profiles', 'faq', 'SELECT') AND has_column_privilege('hab_app', 'public.provider_profiles', 'faq', 'UPDATE')
UNION ALL
SELECT 'hab_app can SELECT, INSERT and UPDATE experiences.faq (creating an experience writes it)',
       has_column_privilege('hab_app', 'public.experiences', 'faq', 'SELECT') AND has_column_privilege('hab_app', 'public.experiences', 'faq', 'INSERT') AND has_column_privilege('hab_app', 'public.experiences', 'faq', 'UPDATE')
UNION ALL
SELECT 'nothing is granted to PUBLIC, anon or authenticated on the new columns',
       NOT EXISTS (SELECT 1 FROM information_schema.column_privileges WHERE table_schema='public' AND column_name='faq' AND table_name IN ('provider_profiles','experiences') AND grantee IN ('PUBLIC','anon','authenticated'))
UNION ALL
-- Straight after the apply every row is NULL (no backfill). Later a non-NULL value is an owner's list, never a fault.
SELECT 'no row violates the shape (every non-NULL faq is an array of at most 10)',
       NOT EXISTS (SELECT 1 FROM public.provider_profiles WHERE faq IS NOT NULL AND (jsonb_typeof(faq) <> 'array' OR jsonb_array_length(faq) > 10))
       AND NOT EXISTS (SELECT 1 FROM public.experiences WHERE faq IS NOT NULL AND (jsonb_typeof(faq) <> 'array' OR jsonb_array_length(faq) > 10));
