-- UNDO of supabase/migrations/20261209110000_hab_faq.sql. Run by hand ONLY if H15 must be taken back (docs/build/prod-h15-faq.md §5).
-- Roll the APPLICATION back first: the H15 application reads and writes these columns.
-- It DROPS the two columns, so what they hold is lost: every list the owners typed after the deploy exists only here. Export first (guide §5).
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.provider_profiles DROP CONSTRAINT IF EXISTS provider_faq_shape_chk, DROP COLUMN IF EXISTS faq;
ALTER TABLE public.experiences DROP CONSTRAINT IF EXISTS experience_faq_shape_chk, DROP COLUMN IF EXISTS faq;
DELETE FROM hab_internal.migrations WHERE name = '20261209110000_hab_faq.sql';
COMMIT;
