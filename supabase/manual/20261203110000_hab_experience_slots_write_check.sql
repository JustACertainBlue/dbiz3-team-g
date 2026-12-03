-- READ-ONLY checks for 20261203110000_hab_experience_slots_write.sql. Run with psql (owner URI) after the apply:
-- every row of the result must say ok = true. Nothing here writes.
SELECT 'hab_app can INSERT into experience_slots' AS check, has_table_privilege('hab_app', 'public.experience_slots', 'INSERT') AS ok
UNION ALL
SELECT 'hab_app can UPDATE experience_slots', has_table_privilege('hab_app', 'public.experience_slots', 'UPDATE')
UNION ALL
SELECT 'hab_app can DELETE from experience_slots', has_table_privilege('hab_app', 'public.experience_slots', 'DELETE')
UNION ALL
SELECT 'hab_app can still SELECT experience_slots (what the old application needs)', has_table_privilege('hab_app', 'public.experience_slots', 'SELECT')
UNION ALL
SELECT 'row level security is on', (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.experience_slots'::regclass)
UNION ALL
SELECT 'one policy per command exists for hab_app (select, insert, update, delete)',
       (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'experience_slots' AND roles = '{hab_app}'
          AND policyname IN ('hab_backend_select', 'hab_backend_insert', 'hab_backend_update', 'hab_backend_delete')) = 4
UNION ALL
SELECT 'the four policies cover the four commands',
       (SELECT array_agg(cmd ORDER BY cmd) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'experience_slots' AND roles = '{hab_app}') = ARRAY['DELETE','INSERT','SELECT','UPDATE']::text[]
UNION ALL
SELECT 'nothing is granted to PUBLIC, anon or authenticated on experience_slots',
       NOT EXISTS (SELECT 1 FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name = 'experience_slots'
                   AND grantee IN ('PUBLIC', 'anon', 'authenticated'));
-- Optional, after owners start using the screen: how many slots exist (data, not a fault):
--   SELECT count(*) AS slots, count(DISTINCT experience_id) AS experiences_with_slots FROM public.experience_slots;
