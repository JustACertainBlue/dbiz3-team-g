-- READ-ONLY checks for 20261209100000_hab_extra_info_craft_name.sql. Run with psql (owner URI) after the apply and again after the
-- backfill re-run: every row must say ok = true. Nothing here writes.
SELECT 'provider_profiles.extra_info exists (jsonb, nullable)' AS check,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='provider_profiles' AND column_name='extra_info' AND data_type='jsonb' AND is_nullable='YES') AS ok
UNION ALL
SELECT 'experiences.extra_info exists (jsonb, nullable)',
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='experiences' AND column_name='extra_info' AND data_type='jsonb' AND is_nullable='YES')
UNION ALL
SELECT 'provider_profile_versions.craft_name exists (varchar(60), nullable)',
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='provider_profile_versions' AND column_name='craft_name' AND data_type='character varying' AND character_maximum_length=60 AND is_nullable='YES')
UNION ALL
SELECT 'the three CHECK constraints exist',
       (SELECT count(*) FROM pg_constraint WHERE conname IN ('provider_extra_info_shape_chk','experience_extra_info_shape_chk','provider_craft_name_chk')) = 3
UNION ALL
SELECT 'hab_app can SELECT and UPDATE provider_profiles.extra_info', has_column_privilege('hab_app', 'public.provider_profiles', 'extra_info', 'SELECT') AND has_column_privilege('hab_app', 'public.provider_profiles', 'extra_info', 'UPDATE')
UNION ALL
SELECT 'hab_app can SELECT and UPDATE experiences.extra_info', has_column_privilege('hab_app', 'public.experiences', 'extra_info', 'SELECT') AND has_column_privilege('hab_app', 'public.experiences', 'extra_info', 'UPDATE')
UNION ALL
SELECT 'hab_app can SELECT, INSERT and UPDATE provider_profile_versions.craft_name (a revision copies it)',
       has_column_privilege('hab_app', 'public.provider_profile_versions', 'craft_name', 'SELECT') AND has_column_privilege('hab_app', 'public.provider_profile_versions', 'craft_name', 'INSERT')
       AND has_column_privilege('hab_app', 'public.provider_profile_versions', 'craft_name', 'UPDATE')
UNION ALL
SELECT 'hab_app can INSERT into experiences and provider_profile_versions', has_table_privilege('hab_app', 'public.experiences', 'INSERT') AND has_table_privilege('hab_app', 'public.provider_profile_versions', 'INSERT')
UNION ALL
SELECT 'nothing is granted to PUBLIC, anon or authenticated on the new columns',
       NOT EXISTS (SELECT 1 FROM information_schema.column_privileges WHERE table_schema='public'
                   AND ((table_name='provider_profiles' AND column_name='extra_info') OR (table_name='experiences' AND column_name='extra_info') OR (table_name='provider_profile_versions' AND column_name='craft_name'))
                   AND grantee IN ('PUBLIC','anon','authenticated'))
UNION ALL
-- After the deploy and the re-run these two must be 0: old text (≤ 300 characters) that did not reach the list while the list is still NULL.
SELECT 'workshops with an old parking_note (≤ 300) and extra_info NULL = 0',
       (SELECT count(*) FROM public.provider_profiles WHERE extra_info IS NULL AND parking_note IS NOT NULL AND btrim(parking_note) <> '' AND length(btrim(parking_note)) <= 300) = 0
UNION ALL
SELECT 'experiences with an old child_policy (≤ 300) and extra_info NULL = 0',
       (SELECT count(*) FROM public.experiences WHERE extra_info IS NULL AND child_policy IS NOT NULL AND btrim(child_policy) <> '' AND length(btrim(child_policy)) <= 300) = 0
UNION ALL
SELECT 'every Other craft with a name has a non-blank name', NOT EXISTS (SELECT 1 FROM public.provider_profile_versions WHERE craft_name IS NOT NULL AND btrim(craft_name) = '');
-- Informational (data, not faults): rows the backfill skipped on purpose because the old text is longer than 300 characters. They keep showing the
-- old column until the owner edits them; they need a person, not a script.
--   SELECT 'provider_profiles' AS t, count(*) FROM public.provider_profiles WHERE extra_info IS NULL AND length(btrim(parking_note)) > 300
--   UNION ALL SELECT 'experiences', count(*) FROM public.experiences WHERE extra_info IS NULL AND length(btrim(child_policy)) > 300;
