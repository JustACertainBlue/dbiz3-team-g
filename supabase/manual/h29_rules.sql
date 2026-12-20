-- H29: the ONE definition of the H29 scripts (h29_plan / survey / backup / apply / restore), checked by
-- tests/postgres-local/h29-text-fix.test.ts. Session-only functions (pg_temp): nothing is created in the database.
-- It includes h26_rules.sql (which includes h25_demo_rules.sql): a "leftover" sentence is one that matches pg_temp.h25_markers()
-- (H25, narrowed by H26; no new marker), and an experience with a tester tag (pg_temp.h26_tester, H26 part 2) is left out.
-- What H29 changes (Khánh Linh 20/12, Việc 2b + 3, decision Q3): ONE sentence at a time, with the team's own text read from a CSV
-- kept OUTSIDE the repository (ma, cot, cau_so, cau_moi); an empty cau_moi deletes that sentence. Columns:
--   agency_profiles.description, agency_profiles.location.<key>   (lock agency:<agency_id>, as updateAgencyProfile)
--   experiences.name (the whole name is sentence 1), experiences.description   (lock provider:<provider_id>, as experience edits)
-- Sentence: text up to and including a run of . ! ? … that is followed by white space or the end, or up to a line break.
-- The survey prints only sentences with a marker, with e-mail-like and phone-like runs masked.
\ir h26_rules.sql

-- the pieces of a text in order: ord, n (sentence number, NULL for a piece that is only white space), the sentence as stored
-- (leading white space kept) and the white space after it; concatenating sentence || sep over ord gives the text back exactly
CREATE OR REPLACE FUNCTION pg_temp.h29_tokens(t text) RETURNS TABLE(ord integer, n integer, sentence text, sep text) LANGUAGE plpgsql IMMUTABLE AS $f$
DECLARE i integer := 1; len integer := length(coalesce(t, '')); c text; cur text := ''; sp text := ''; k integer := 0; o integer := 0; ended boolean := false;
BEGIN
  WHILE i <= len LOOP
    c := substr(t, i, 1);
    IF ended THEN
      IF c ~ '[[:space:]]' THEN sp := sp || c; i := i + 1; CONTINUE; END IF;
      o := o + 1; ord := o; sentence := cur; sep := sp;
      IF btrim(cur, E' \t\r\n') <> '' THEN k := k + 1; n := k; ELSE n := NULL; END IF;
      RETURN NEXT;
      cur := ''; sp := ''; ended := false;
    END IF;
    IF c = E'\n' THEN ended := true; sp := c; i := i + 1; CONTINUE; END IF;
    cur := cur || c;
    IF c ~ '[.!?…]' AND (i = len OR substr(t, i + 1, 1) ~ '[[:space:]]') THEN ended := true; END IF;
    i := i + 1;
  END LOOP;
  IF cur <> '' OR sp <> '' THEN
    o := o + 1; ord := o; sentence := cur; sep := sp;
    IF btrim(cur, E' \t\r\n') <> '' THEN k := k + 1; n := k; ELSE n := NULL; END IF;
    RETURN NEXT;
  END IF;
END $f$;

-- numbered sentences, trimmed (what the survey prints and the CSV's cau_so refers to)
CREATE OR REPLACE FUNCTION pg_temp.h29_sentences(t text) RETURNS TABLE(n integer, cau text) LANGUAGE sql IMMUTABLE AS $f$
  SELECT x.n, btrim(x.sentence, E' \t\r\n') FROM pg_temp.h29_tokens(t) x WHERE x.n IS NOT NULL ORDER BY x.ord
$f$;

-- the text with several sentences replaced (edits: jsonb array of {"n": <int>, "text": <string>}; empty text = drop the sentence
-- and the white space after it). Numbers refer to the ORIGINAL text. NULL when an n is not a sentence of the text.
CREATE OR REPLACE FUNCTION pg_temp.h29_replace(t text, edits jsonb) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(edits) e WHERE NOT EXISTS (SELECT 1 FROM pg_temp.h29_tokens(t) x WHERE x.n = (e ->> 'n')::integer)) THEN NULL
    ELSE btrim(coalesce(string_agg(CASE
      WHEN ed.txt IS NULL THEN x.sentence || x.sep
      WHEN btrim(ed.txt, E' \t\r\n') = '' THEN ''
      ELSE substring(x.sentence FROM '^[[:space:]]*') || btrim(ed.txt, E' \t\r\n') || x.sep END, '' ORDER BY x.ord), ''), E' \t\r\n')
  END
  FROM pg_temp.h29_tokens(t) x
  LEFT JOIN LATERAL (SELECT e ->> 'text' AS txt FROM jsonb_array_elements(edits) e WHERE (e ->> 'n')::integer = x.n LIMIT 1) ed ON true
$f$;

-- e-mail-like and phone-like runs inside a printed sentence (the survey never prints them)
CREATE OR REPLACE FUNCTION pg_temp.h29_mask(t text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT regexp_replace(regexp_replace(t, '[^[:space:]@]+@[^[:space:]@]+', '[email]', 'g'), '\+?[0-9][0-9 .-]{7,}[0-9]', '[so]', 'g')
$f$;

CREATE OR REPLACE FUNCTION pg_temp.h29_short(id uuid) RETURNS text LANGUAGE sql IMMUTABLE AS $f$ SELECT left(id::text, 8) $f$;

-- the primary key of a target row as text, per table; only the tables H29 writes
CREATE OR REPLACE FUNCTION pg_temp.h29_pk_sql(tbl text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE tbl WHEN 'experiences' THEN 'experience_id::text' WHEN 'agency_profiles' THEN 'agency_id::text' END
$f$;

-- set ONE column of ONE row to new_json (cast to the column's type), only where it still holds expect_json; returns 0 or 1.
-- Used by h29_apply.sql (expect = old) and h29_restore.sql (expect = new).
CREATE OR REPLACE FUNCTION pg_temp.h29_set(tbl text, pk text, col text, expect_json jsonb, new_json jsonb) RETURNS integer LANGUAGE plpgsql AS $f$
DECLARE n integer;
BEGIN
  IF pg_temp.h29_pk_sql(tbl) IS NULL OR col NOT IN ('name', 'description', 'location') THEN RAISE EXCEPTION 'H29: %.% is not a column H29 writes', tbl, col; END IF;
  EXECUTE format('UPDATE public.%1$I t SET %2$I = (jsonb_populate_record(NULL::public.%1$I, jsonb_build_object(%3$L, $1))).%2$I
                  WHERE %4$s = $2 AND to_jsonb(t.%2$I) IS NOT DISTINCT FROM $3', tbl, col, col, pg_temp.h29_pk_sql(tbl))
    USING new_json, pk, expect_json;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $f$;

-- raise from a plain SELECT (h29_backup.sh refuses to write a backup for a CSV with problems)
CREATE OR REPLACE FUNCTION pg_temp.h29_fail(message text) RETURNS void LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION '%', message; END $f$;
