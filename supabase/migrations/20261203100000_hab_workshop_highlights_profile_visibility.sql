-- Xưởng D2 (human decision 2026-12-03, Khánh Linh Q5 + Q8). Two additive columns, nothing is rewritten.
--  1. provider_profiles.highlights: the workshop's own "Điểm nổi bật của xưởng" (screen 24 / 30). NULL = the page keeps computing
--     the four cards from founded_year, capacity, languages and opening hours. Same shape rule as villages.highlights
--     (20261119100000): NULL, or an array of 1–4 items, each a non-empty string or an object whose "title" is a non-empty
--     string and whose "sub", when present, is a string. Public, non-versioned: saved at once, no UBND review.
--  2. experiences.show_on_profile: false hides the experience in the list of the workshop page (screens 24 and 30) only.
--     Explore, the village page and AI Matching do not read it. NOT NULL DEFAULT true: every existing row stays visible
--     (constant default, no table rewrite on PostgreSQL 11+).
-- Forward only through the ledger; the manual undo is supabase/manual/20261203100000_..._undo.sql.
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.provider_profiles ADD COLUMN IF NOT EXISTS highlights jsonb;
ALTER TABLE public.provider_profiles DROP CONSTRAINT IF EXISTS provider_highlights_shape_chk;
ALTER TABLE public.provider_profiles ADD CONSTRAINT provider_highlights_shape_chk CHECK (
    highlights IS NULL OR CASE
        WHEN jsonb_typeof(highlights) <> 'array' THEN false
        ELSE jsonb_array_length(highlights) BETWEEN 1 AND 4
            AND NOT jsonb_path_exists(highlights, '$[*].type() ? (@ != "string" && @ != "object")')
            AND jsonb_array_length(highlights) = jsonb_array_length(jsonb_path_query_array(highlights,
                '$[*] ? ((@.type() == "string" && @ != "") || (@.type() == "object" && @.title.type() == "string" && @.title != "" && (!exists(@.sub) || @.sub.type() == "string")))'))
    END
);

ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS show_on_profile boolean NOT NULL DEFAULT true;
