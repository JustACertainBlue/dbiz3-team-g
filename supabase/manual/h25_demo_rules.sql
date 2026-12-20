-- H25: the ONE definition of a demo / sample-data leftover, used by h25_demo_survey.sql and every h25_artisan_* script, and
-- checked by tests/unit/h25-no-demo-text.test.ts (same marker list as the seed / src guard) and tests/postgres-local/h25-demo-scan.test.ts.
-- Session-only functions (pg_temp): nothing is created in the database.
--   marker        : any of the H25 prompt's patterns, case-insensitive (~*)
--                   H26 (13/12): the bare word "mẫu" is no longer a marker ("đan theo mẫu" is real Vietnamese); only leftover phrases
--                   ("Dữ liệu mẫu", "mẫu <digit>", "tour / Xưởng / Công ty / tài khoản mẫu" …), "dữ liệu giả", "simulated", and "kiểm thử" in
--                   square brackets or at the start of a sentence
--   private column: a column name with email / phone / contact / password / token (and otp / verifier / hash / secret):
--                   the survey prints its count only, never a value
--   fake artisan  : an element of provider_profile_versions.artisan_names with "[DEMO]" or "Nghệ nhân mẫu" (the bug report's
--                   "[DEMO] Nghệ nhân mẫu 6"); deliberately narrower than the marker so a real name is never taken for a fake one
--   usable owner  : user_accounts.full_name trimmed, not empty and without any marker

CREATE OR REPLACE FUNCTION pg_temp.h25_markers() RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT 'DEMO|demo84|Dữ liệu mẫu|mẫu [0-9]|Nghệ nhân mẫu|tour mẫu|Yêu cầu mẫu|Xưởng mẫu|Công ty mẫu|tài khoản mẫu|dữ liệu giả|giả lập|minh họa|minh hoạ|không phải .{0,30}thật|Synthetic|simulated|fixture|Lorem|example\.invalid|Xưởng [0-9]+|\[[^\]]{0,40}kiểm thử|(^|[.!?]\s+)kiểm thử'::text
$f$;

CREATE OR REPLACE FUNCTION pg_temp.h25_is_private(column_name text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $f$
  SELECT column_name ~* '(email|phone|contact|password|token|otp|verifier|hash|secret)'
$f$;

CREATE OR REPLACE FUNCTION pg_temp.h25_fake_artisan(name text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $f$
  SELECT coalesce(name ~* '\[DEMO\]|nghệ nhân mẫu', false)
$f$;

CREATE OR REPLACE FUNCTION pg_temp.h25_owner_ok(full_name text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $f$
  SELECT coalesce(btrim(full_name) <> '' AND btrim(full_name) !~* pg_temp.h25_markers(), false)
$f$;

-- true when a jsonb array holds at least one fake artisan name (non-string elements are never fake)
CREATE OR REPLACE FUNCTION pg_temp.h25_has_fake(names jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE WHEN jsonb_typeof(names) = 'array' THEN EXISTS (
    SELECT 1 FROM jsonb_array_elements(names) e WHERE jsonb_typeof(e) = 'string' AND pg_temp.h25_fake_artisan(e #>> '{}'))
  ELSE false END
$f$;

-- every fake name becomes the owner name; the list is then de-duplicated on the trimmed text (first place kept; where a name
-- equals the owner name, the owner's spelling is kept), order otherwise kept
CREATE OR REPLACE FUNCTION pg_temp.h25_fixed_names(names jsonb, owner text) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
  SELECT coalesce(jsonb_agg(value ORDER BY first_pos), '[]'::jsonb) FROM (
    SELECT (array_agg(value ORDER BY is_owner DESC, pos))[1] AS value, min(pos) AS first_pos FROM (
      SELECT CASE WHEN fake THEN to_jsonb(btrim(owner)) ELSE e END AS value, pos, fake AS is_owner
      FROM (SELECT e, pos, jsonb_typeof(e) = 'string' AND pg_temp.h25_fake_artisan(e #>> '{}') AS fake
            FROM jsonb_array_elements(names) WITH ORDINALITY AS t(e, pos)) f) m
    GROUP BY CASE WHEN jsonb_typeof(value) = 'string' THEN 's:' || btrim(value #>> '{}') ELSE 'j:' || value::text END) d
$f$;
