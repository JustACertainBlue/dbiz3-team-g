-- READ-ONLY checks for 20261208100000_hab_experience_categories.sql. Run with psql (owner URI) after the apply:
-- every row of the result must say ok = true (12 rows). Nothing here writes.
SELECT 'categories is text[] NOT NULL' AS check,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'experiences'
               AND column_name = 'categories' AND udt_name = '_text' AND is_nullable = 'NO') AS ok
UNION ALL
SELECT 'category_other is varchar(60), nullable',
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'experiences'
               AND column_name = 'category_other' AND data_type = 'character varying' AND character_maximum_length = 60 AND is_nullable = 'YES')
UNION ALL
SELECT 'old category column and experience_category_chk are still there (backward compatible)',
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'experiences' AND column_name = 'category')
       AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.experiences'::regclass AND conname = 'experience_category_chk' AND convalidated)
UNION ALL
SELECT 'experience_categories_chk and experience_category_other_chk exist and are validated',
       (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.experiences'::regclass
        AND conname IN ('experience_categories_chk', 'experience_category_other_chk') AND convalidated) = 2
UNION ALL
SELECT 'trigger experiences_sync_categories_trg exists and is enabled (SECURITY INVOKER function)',
       EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
               WHERE t.tgrelid = 'public.experiences'::regclass AND t.tgname = 'experiences_sync_categories_trg'
               AND t.tgenabled = 'O' AND NOT p.prosecdef)
UNION ALL
SELECT 'backfill: every experience has categories = [category] right after the apply',
       NOT EXISTS (SELECT 1 FROM public.experiences WHERE categories IS DISTINCT FROM ARRAY[category]::text[])
UNION ALL
SELECT 'category always equals categories[1]',
       NOT EXISTS (SELECT 1 FROM public.experiences WHERE category IS DISTINCT FROM categories[1])
UNION ALL
SELECT 'no experience has a "Khác" text right after the apply',
       NOT EXISTS (SELECT 1 FROM public.experiences WHERE category_other IS NOT NULL)
UNION ALL
SELECT 'hab_app role exists (the privilege rows below depend on it)',
       EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hab_app')
UNION ALL
SELECT 'hab_app has table SELECT, INSERT, UPDATE on experiences',
       COALESCE((SELECT has_table_privilege('hab_app', 'public.experiences', 'SELECT')
                     AND has_table_privilege('hab_app', 'public.experiences', 'INSERT')
                     AND has_table_privilege('hab_app', 'public.experiences', 'UPDATE')
                 FROM pg_roles WHERE rolname = 'hab_app'), false)
UNION ALL
SELECT 'hab_app can SELECT, INSERT and UPDATE experiences.categories',
       COALESCE((SELECT has_column_privilege('hab_app', 'public.experiences', 'categories', 'SELECT')
                     AND has_column_privilege('hab_app', 'public.experiences', 'categories', 'INSERT')
                     AND has_column_privilege('hab_app', 'public.experiences', 'categories', 'UPDATE')
                 FROM pg_roles WHERE rolname = 'hab_app'), false)
UNION ALL
SELECT 'hab_app can SELECT, INSERT and UPDATE experiences.category_other',
       COALESCE((SELECT has_column_privilege('hab_app', 'public.experiences', 'category_other', 'SELECT')
                     AND has_column_privilege('hab_app', 'public.experiences', 'category_other', 'INSERT')
                     AND has_column_privilege('hab_app', 'public.experiences', 'category_other', 'UPDATE')
                 FROM pg_roles WHERE rolname = 'hab_app'), false);
-- After owners start using the screen rows 6 and 8 may report false: that is data, not a fault (several types, "Khác" text).
-- Behaviour (run in a transaction that you ROLLBACK; each must fail with the named constraint):
--   BEGIN; UPDATE public.experiences SET categories = '{"Combo","Combo"}' WHERE experience_id = (SELECT experience_id FROM public.experiences LIMIT 1); ROLLBACK;  -- experience_categories_distinct
--   BEGIN; UPDATE public.experiences SET categories = '{"Pottery"}'       WHERE experience_id = (SELECT experience_id FROM public.experiences LIMIT 1); ROLLBACK;  -- experience_categories_chk
