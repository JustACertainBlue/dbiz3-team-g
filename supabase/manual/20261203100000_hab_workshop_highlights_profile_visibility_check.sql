-- READ-ONLY checks for 20261203100000_hab_workshop_highlights_profile_visibility.sql. Run with psql (owner URI) after the apply:
-- every row of the result must say ok = true. Nothing here writes.
SELECT 'highlights column is jsonb, nullable' AS check,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'provider_profiles'
               AND column_name = 'highlights' AND data_type = 'jsonb' AND is_nullable = 'YES') AS ok
UNION ALL
SELECT 'highlights shape constraint exists and is validated',
       EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.provider_profiles'::regclass
               AND conname = 'provider_highlights_shape_chk' AND convalidated)
UNION ALL
SELECT 'show_on_profile is boolean NOT NULL DEFAULT true',
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'experiences'
               AND column_name = 'show_on_profile' AND data_type = 'boolean' AND is_nullable = 'NO' AND column_default = 'true')
UNION ALL
SELECT 'no existing experience is hidden by the migration (all rows true right after the apply)',
       NOT EXISTS (SELECT 1 FROM public.experiences WHERE show_on_profile IS DISTINCT FROM true)
UNION ALL
SELECT 'no existing profile has highlights right after the apply',
       NOT EXISTS (SELECT 1 FROM public.provider_profiles WHERE highlights IS NOT NULL);
-- After owners start using the screen the last two rows will report false: that is data, not a fault.
-- Constraint behaviour (run in a transaction that you ROLLBACK; it must fail with provider_highlights_shape_chk):
--   BEGIN;
--   UPDATE public.provider_profiles SET highlights = '[1]'::jsonb WHERE provider_id = (SELECT provider_id FROM public.provider_profiles LIMIT 1);
--   ROLLBACK;
