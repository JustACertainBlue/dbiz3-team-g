-- H11 (Entry 158): "Thông tin thêm" and "Tên nghề" (design 08/12 01 + 02, decisions of Khánh Linh 09/12). Additive and nullable only:
--   provider_profiles.extra_info          the workshop's free list [{"label": ..., "value": ...}] (replaces the fixed "Đỗ xe" box)
--   experiences.extra_info                the experience's list, same shape (replaces the fixed "Trẻ em" box)
--   provider_profile_versions.craft_name  the name typed when the craft group is "Other" ("Nghề khác"); versioned like craft_type, so a change goes to UBND
-- Meaning of the list: NULL = never edited, the old column (parking_note / child_policy) still shows; '[]' = the owner removed every row, nothing shows.
-- The old columns stay and are NOT written back by the application (decision Q2). The application on main before H11 ignores the three
-- new columns, so this can be applied on PROD before the merge.
-- (301 characters is written as 150 + 150 + 1 because a PostgreSQL regular expression allows at most 255 repetitions.)
-- Shape rule (like provider_highlights_shape_chk): NULL, or an array of 0–10 objects whose "label" (1–40 characters) and "value" (1–300 characters)
-- are strings with at least one non-space character. Unique names inside one list are checked by the application only (a CHECK cannot compare rows).
-- hab_app already holds INSERT/UPDATE/DELETE on every public table (20261107043615), so no new GRANT is needed (the check file proves it).
-- The backfill turns the old text into the first row. It is idempotent (writes only rows whose extra_info is still NULL, so it never undoes an
-- owner's "[]") and is repeated after the deploy by supabase/manual/20261209100000_hab_extra_info_craft_name_backfill_rerun.sql.
-- Rows whose old text is longer than 300 characters are skipped (not cut): they keep showing the old column until the owner edits them.
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.provider_profiles ADD COLUMN IF NOT EXISTS extra_info jsonb;
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS extra_info jsonb;
ALTER TABLE public.provider_profile_versions ADD COLUMN IF NOT EXISTS craft_name varchar(60);

ALTER TABLE public.provider_profiles DROP CONSTRAINT IF EXISTS provider_extra_info_shape_chk;
ALTER TABLE public.provider_profiles ADD CONSTRAINT provider_extra_info_shape_chk CHECK (
    extra_info IS NULL OR CASE
        WHEN jsonb_typeof(extra_info) <> 'array' THEN false
        ELSE jsonb_array_length(extra_info) <= 10
            AND jsonb_array_length(extra_info) = jsonb_array_length(jsonb_path_query_array(extra_info,
                '$[*] ? (@.type() == "object" && @.label.type() == "string" && @.value.type() == "string" && @.label like_regex "\\S" && @.value like_regex "\\S" && !(@.label like_regex "^[\\s\\S]{41,}$") && !(@.value like_regex "^[\\s\\S]{150}[\\s\\S]{150}[\\s\\S]"))'))
    END
);
ALTER TABLE public.experiences DROP CONSTRAINT IF EXISTS experience_extra_info_shape_chk;
ALTER TABLE public.experiences ADD CONSTRAINT experience_extra_info_shape_chk CHECK (
    extra_info IS NULL OR CASE
        WHEN jsonb_typeof(extra_info) <> 'array' THEN false
        ELSE jsonb_array_length(extra_info) <= 10
            AND jsonb_array_length(extra_info) = jsonb_array_length(jsonb_path_query_array(extra_info,
                '$[*] ? (@.type() == "object" && @.label.type() == "string" && @.value.type() == "string" && @.label like_regex "\\S" && @.value like_regex "\\S" && !(@.label like_regex "^[\\s\\S]{41,}$") && !(@.value like_regex "^[\\s\\S]{150}[\\s\\S]{150}[\\s\\S]"))'))
    END
);
ALTER TABLE public.provider_profile_versions DROP CONSTRAINT IF EXISTS provider_craft_name_chk;
ALTER TABLE public.provider_profile_versions ADD CONSTRAINT provider_craft_name_chk CHECK (craft_name IS NULL OR length(btrim(craft_name)) > 0);

-- Backfill: the old text becomes the first row ("Đỗ xe" / "Trẻ em").
UPDATE public.provider_profiles SET extra_info = jsonb_build_array(jsonb_build_object('label', 'Đỗ xe', 'value', btrim(parking_note)))
WHERE extra_info IS NULL AND parking_note IS NOT NULL AND btrim(parking_note) <> '' AND length(btrim(parking_note)) <= 300;
UPDATE public.experiences SET extra_info = jsonb_build_array(jsonb_build_object('label', 'Trẻ em', 'value', btrim(child_policy)))
WHERE extra_info IS NULL AND child_policy IS NOT NULL AND btrim(child_policy) <> '' AND length(btrim(child_policy)) <= 300;
