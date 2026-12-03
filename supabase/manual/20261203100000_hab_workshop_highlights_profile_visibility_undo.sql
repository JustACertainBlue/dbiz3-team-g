-- UNDO of supabase/migrations/20261203100000_hab_workshop_highlights_profile_visibility.sql. Run by hand ONLY if the
-- application cannot be rolled forward. Run it inside a transaction and look at the row counts first (see
-- docs/build/prod-d2-columns.md §4). Dropping the columns deletes what owners typed in them.
-- Step 0 (read only): how much would be lost.
--   SELECT count(*) AS profiles_with_highlights FROM public.provider_profiles WHERE highlights IS NOT NULL;
--   SELECT count(*) AS hidden_experiences FROM public.experiences WHERE show_on_profile = false;
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.provider_profiles DROP CONSTRAINT IF EXISTS provider_highlights_shape_chk;
ALTER TABLE public.provider_profiles DROP COLUMN IF EXISTS highlights;
ALTER TABLE public.experiences DROP COLUMN IF EXISTS show_on_profile;
-- Also remove the ledger row (hab_internal.migrations(name, sha256), scripts/db/migrate.mjs), otherwise db:migrate thinks the
-- migration is still applied. The name is the file name.
DELETE FROM hab_internal.migrations WHERE name = '20261203100000_hab_workshop_highlights_profile_visibility.sql';
COMMIT;
