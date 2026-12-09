-- UNDO of supabase/migrations/20261209100000_hab_extra_info_craft_name.sql. Run by hand ONLY if H11 must be taken back
-- (docs/build/prod-h11-extra-info.md §5). Roll the APPLICATION back first: the H11 application reads and writes these columns.
-- It DROPS the three columns, so what they hold is lost: lists the owners typed after the deploy and the typed craft names exist only here.
-- The old columns parking_note and child_policy are untouched; before the deploy they hold the same text, after it they may be stale
-- (H11 does not write them back), so export the lists first (§5).
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.provider_profiles DROP CONSTRAINT IF EXISTS provider_extra_info_shape_chk, DROP COLUMN IF EXISTS extra_info;
ALTER TABLE public.experiences DROP CONSTRAINT IF EXISTS experience_extra_info_shape_chk, DROP COLUMN IF EXISTS extra_info;
ALTER TABLE public.provider_profile_versions DROP CONSTRAINT IF EXISTS provider_craft_name_chk, DROP COLUMN IF EXISTS craft_name;
DELETE FROM hab_internal.migrations WHERE name = '20261209100000_hab_extra_info_craft_name.sql';
COMMIT;
