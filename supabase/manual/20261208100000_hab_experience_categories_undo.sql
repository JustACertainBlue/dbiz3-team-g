-- UNDO of supabase/migrations/20261208100000_hab_experience_categories.sql. Run by hand ONLY if the application cannot be rolled
-- forward, inside a transaction, after looking at the counts below. Dropping the columns deletes what owners chose in them
-- (extra types and the "Khác" text); the old `category` column keeps the first type of each Experience.
-- Step 0 (read only): how much would be lost.
--   SELECT count(*) AS with_several_types FROM public.experiences WHERE cardinality(categories) > 1;
--   SELECT count(*) AS with_other_text    FROM public.experiences WHERE category_other IS NOT NULL;
BEGIN;
SET LOCAL lock_timeout = '5s';
-- Order matters: trigger and function first (they write category from categories), then the CHECKs, then the columns.
DROP TRIGGER IF EXISTS experiences_sync_categories_trg ON public.experiences;
DROP FUNCTION IF EXISTS public.experiences_sync_categories();
ALTER TABLE public.experiences DROP CONSTRAINT IF EXISTS experience_categories_chk;
ALTER TABLE public.experiences DROP CONSTRAINT IF EXISTS experience_category_other_chk;
ALTER TABLE public.experiences DROP COLUMN IF EXISTS categories;
ALTER TABLE public.experiences DROP COLUMN IF EXISTS category_other;
-- Also remove the ledger row (hab_internal.migrations(name, sha256), scripts/db/migrate.mjs), otherwise db:migrate thinks the
-- migration is still applied. The name is the file name.
DELETE FROM hab_internal.migrations WHERE name = '20261208100000_hab_experience_categories.sql';
COMMIT;
