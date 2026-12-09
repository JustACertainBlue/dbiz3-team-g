-- Xưởng H4 (human decision 2026-12-07, Khánh Linh): an Experience has ONE OR MORE activity types plus an optional free-text "Khác".
--   experiences.categories      text[] NOT NULL  - the chosen types, each one of the five values of experience_category_chk,
--                                                  at least one, no duplicates. First element = the "main" type.
--   experiences.category_other  varchar(60) NULL - the text typed in "Khác": not empty after trim, at most 60 characters.
-- The old column experiences.category (+ experience_category_chk) is KEPT: code running on main before H4 only reads and writes it.
-- A BEFORE INSERT OR UPDATE trigger keeps the two in step:
--   INSERT  with categories empty (old code)                       -> categories = ARRAY[category]
--   UPDATE  with category changed and categories unchanged (old code) -> categories = ARRAY[NEW.category]
--   always  (categories has a value)                               -> category = categories[1]
--   duplicate elements                                             -> check_violation experience_categories_distinct
--   (a CHECK cannot hold the "no duplicates" subquery, so the trigger refuses them.)
-- Dropping category and the trigger is left for a later round, after every deployed version reads `categories`.
-- Backward compatible; forward only through the ledger. Manual undo: supabase/manual/20261208100000_hab_experience_categories_undo.sql.
SET LOCAL lock_timeout = '5s';

-- Constant default: no table rewrite. The CHECK that needs >= 1 element is added after the backfill.
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS categories text[] NOT NULL DEFAULT '{}'::text[];
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS category_other varchar(60);

UPDATE public.experiences SET categories = ARRAY[category]::text[] WHERE cardinality(categories) = 0;

CREATE OR REPLACE FUNCTION public.experiences_sync_categories() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF cardinality(NEW.categories) = 0 THEN NEW.categories := ARRAY[NEW.category]::text[]; END IF;
  ELSIF NEW.categories IS NOT DISTINCT FROM OLD.categories
        AND NEW.category IS DISTINCT FROM OLD.category THEN
    NEW.categories := ARRAY[NEW.category]::text[];
  ELSIF cardinality(NEW.categories) = 0 THEN
    NEW.categories := ARRAY[NEW.category]::text[];
  END IF;
  IF (SELECT count(DISTINCT item) FROM unnest(NEW.categories) AS item) <> cardinality(NEW.categories) THEN
    RAISE EXCEPTION 'experience_categories_distinct: an activity type is listed twice' USING ERRCODE = 'check_violation';
  END IF;
  NEW.category := NEW.categories[1];
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.experiences_sync_categories() FROM PUBLIC;

DROP TRIGGER IF EXISTS experiences_sync_categories_trg ON public.experiences;
CREATE TRIGGER experiences_sync_categories_trg BEFORE INSERT OR UPDATE ON public.experiences
  FOR EACH ROW EXECUTE FUNCTION public.experiences_sync_categories();

ALTER TABLE public.experiences DROP CONSTRAINT IF EXISTS experience_categories_chk;
ALTER TABLE public.experiences ADD CONSTRAINT experience_categories_chk CHECK (
  cardinality(categories) >= 1
  AND categories <@ ARRAY['Workshop/Hands-on', 'Sightseeing', 'Culinary/Tasting', 'Cultural Show', 'Combo']::text[]);
ALTER TABLE public.experiences DROP CONSTRAINT IF EXISTS experience_category_other_chk;
ALTER TABLE public.experiences ADD CONSTRAINT experience_category_other_chk CHECK (
  category_other IS NULL OR btrim(category_other) <> '');
