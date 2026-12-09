-- H15 (Entry 162): "Câu hỏi thường gặp" of the workshop profile and of an experience (design 09/12 trưa 09-cau-hoi-thuong-gap, decisions of
-- Khánh Linh 09/12). Additive and nullable only; no backfill (every row starts NULL):
--   provider_profiles.faq   the workshop's list [{"q": ..., "a": ...}], at most 10
--   experiences.faq         the experience's list, same shape
-- Meaning: NULL = never saved, the public page shows the questions it generates (src/lib/prf/faq-auto.ts) and the form opens filled with them;
-- a list = ONLY the owner's questions, in array order; '[]' = the owner deleted every row, the section and its tab are hidden (never written as NULL).
-- Shape rule (same family as provider_extra_info_shape_chk): NULL, or an array of 0–10 objects whose "q" (1–120 characters) and "a" (1–600 characters)
-- are strings with at least one non-space character. Unique questions inside one list are checked by the application only (a CHECK cannot compare rows).
-- (601 characters is written as 200 + 200 + 200 + 1 because a PostgreSQL regular expression allows at most 255 repetitions; 121 is within the limit.)
-- hab_app already holds INSERT/UPDATE/DELETE on every public table (20261107043615), so no new GRANT is needed (the check file proves it).
-- The application on main before H15 ignores the two new columns, so this can be applied on PROD before the merge. The reverse is not true:
-- the H15 application reads and writes them, so apply this BEFORE merging or deploying H15.
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.provider_profiles ADD COLUMN IF NOT EXISTS faq jsonb;
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS faq jsonb;

ALTER TABLE public.provider_profiles DROP CONSTRAINT IF EXISTS provider_faq_shape_chk;
ALTER TABLE public.provider_profiles ADD CONSTRAINT provider_faq_shape_chk CHECK (
    faq IS NULL OR CASE
        WHEN jsonb_typeof(faq) <> 'array' THEN false
        ELSE jsonb_array_length(faq) <= 10
            AND jsonb_array_length(faq) = jsonb_array_length(jsonb_path_query_array(faq,
                '$[*] ? (@.type() == "object" && @.q.type() == "string" && @.a.type() == "string" && @.q like_regex "\\S" && @.a like_regex "\\S" && !(@.q like_regex "^[\\s\\S]{121,}$") && !(@.a like_regex "^[\\s\\S]{200}[\\s\\S]{200}[\\s\\S]{200}[\\s\\S]"))'))
    END
);
ALTER TABLE public.experiences DROP CONSTRAINT IF EXISTS experience_faq_shape_chk;
ALTER TABLE public.experiences ADD CONSTRAINT experience_faq_shape_chk CHECK (
    faq IS NULL OR CASE
        WHEN jsonb_typeof(faq) <> 'array' THEN false
        ELSE jsonb_array_length(faq) <= 10
            AND jsonb_array_length(faq) = jsonb_array_length(jsonb_path_query_array(faq,
                '$[*] ? (@.type() == "object" && @.q.type() == "string" && @.a.type() == "string" && @.q like_regex "\\S" && @.a like_regex "\\S" && !(@.q like_regex "^[\\s\\S]{121,}$") && !(@.a like_regex "^[\\s\\S]{200}[\\s\\S]{200}[\\s\\S]{200}[\\s\\S]"))'))
    END
);
