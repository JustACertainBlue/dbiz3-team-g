-- H29: replace the leftover sentences the team rewrote (CSV outside the repository, see h29_load_csv.sql) in company profiles and
-- experiences (rules in h29_rules.sql, plan in h29_plan.sql). Run h29_survey.sql with the same CSV first (S4 empty, note
-- rows_to_change) and h29_backup.sh right before the real run.
-- ONE transaction, lock_timeout 5s. The plan is computed once to find the app's advisory locks (src/lib/db/lock-keys.ts, hashed like
-- AsyncPostgresStore.lock: provider:<id> for an experience, agency:<id> for a company profile, in the app's order), the locks are
-- taken, and the plan is computed AGAIN under them; it must stay inside the locked set. Only the planned columns change
-- (experiences.name / description, agency_profiles.description / location): updated_at, audit_logs and every other column and row
-- are not touched (as H16–H27). Prints short ids and column names only.
-- By default it ends in ROLLBACK (dry run). It COMMITs only with -v apply=1 AND -v expect=<rows_to_change of the survey>.
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v csv="$HOME/Desktop/h29-cau-moi.csv" -f supabase/manual/h29_apply.sql                          (dry run)
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v csv="$HOME/Desktop/h29-cau-moi.csv" -v apply=1 -v expect=<n> -f supabase/manual/h29_apply.sql (real)
\set ON_ERROR_STOP on
\if :{?csv}
\else
DO $$ BEGIN RAISE EXCEPTION 'H29: pass the replacement sentences with -v csv=<file outside the repository>'; END $$;
\endif
\if :{?apply}
\else
\set apply 0
\endif
\if :apply
\if :{?expect}
\else
DO $$ BEGIN RAISE EXCEPTION 'H29: apply=1 needs -v expect=<rows_to_change printed by h29_survey.sql>'; END $$;
\endif
\endif
\if :{?expect}
\else
\set expect ''
\endif
BEGIN;
SET LOCAL client_min_messages = warning;
SET LOCAL lock_timeout = '5s';
SELECT set_config('h29.expect', :'expect', true) AS expect;
\ir h29_rules.sql
\ir h29_load_csv.sql

-- first pass: which locks
\ir h29_plan.sql
CREATE TEMP TABLE h29_locked AS SELECT DISTINCT unnest(lock_keys) COLLATE "C" AS lock_key FROM h29_target;
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:' || lock_key, 0))) AS locks
FROM (SELECT lock_key FROM h29_locked ORDER BY pg_temp.h26_lock_rank(lock_key), lock_key) s;

-- second pass: the plan under the locks
\ir h29_plan.sql

DO $do$
DECLARE bad integer := (SELECT count(*) FROM h29_problems);
BEGIN
  IF bad > 0 THEN RAISE EXCEPTION 'H29: % CSV row(s) or result(s) cannot be applied (see S4 of h29_survey.sql). Rolled back.', bad; END IF;
END
$do$;

CREATE TEMP TABLE h29_before AS
SELECT 'experiences'::text AS tbl, experience_id::text AS pk, to_jsonb(x) AS r FROM public.experiences x
UNION ALL SELECT 'agency_profiles', agency_id::text, to_jsonb(a) FROM public.agency_profiles a;

CREATE TEMP TABLE h29_done AS
SELECT t.tbl, t.pk, t.col FROM h29_target t WHERE pg_temp.h29_set(t.tbl, t.pk, t.col, t.old_json, t.new_json) = 1;

\echo '== H29 A1: changed columns (short id, table, column) =='
SELECT pg_temp.h29_short(d.pk::uuid) AS ma, d.tbl AS bang, d.col AS cot FROM h29_done d ORDER BY 2, 1, 3;

\echo '== H29 A2: planned / changed / expect =='
SELECT (SELECT count(*) FROM h29_target) AS planned, (SELECT count(*) FROM h29_done) AS changed, nullif(current_setting('h29.expect'), '') AS expect;

DO $do$
DECLARE planned integer := (SELECT count(*) FROM h29_target); done integer := (SELECT count(*) FROM h29_done);
  expect text := nullif(current_setting('h29.expect'), ''); bad integer;
BEGIN
  -- STOP: a column to change needs a lock that was not taken before the plan (its row became a candidate in between)
  SELECT count(*) INTO bad FROM h29_target t WHERE EXISTS (SELECT 1 FROM unnest(t.lock_keys) k WHERE k NOT IN (SELECT lock_key FROM h29_locked));
  IF bad > 0 THEN RAISE EXCEPTION 'H29: % column(s) to change need a lock that was not taken. Run again. Rolled back.', bad; END IF;
  IF planned <> done THEN RAISE EXCEPTION 'H29: planned % column(s), changed %. Rolled back.', planned, done; END IF;
  IF expect IS NOT NULL AND expect !~ '^[0-9]+$' THEN RAISE EXCEPTION 'H29: -v expect must be a number. Rolled back.'; END IF;
  IF expect IS NOT NULL AND expect::integer <> done THEN
    RAISE EXCEPTION 'H29: the survey said % column(s) to change (-v expect), this run would change %. Run the survey again. Rolled back.', expect, done;
  END IF;
  -- every row of both tables holds exactly what the plan says: its old row, with only the planned columns replaced
  SELECT count(*) INTO bad FROM h29_before b
  FULL JOIN (SELECT 'experiences'::text AS tbl, experience_id::text AS pk, to_jsonb(x) AS r FROM public.experiences x
             UNION ALL SELECT 'agency_profiles', agency_id::text, to_jsonb(a) FROM public.agency_profiles a) a USING (tbl, pk)
  LEFT JOIN (SELECT tbl, pk, jsonb_object_agg(col, new_json) AS cols FROM h29_target GROUP BY tbl, pk) t USING (tbl, pk)
  WHERE b.r IS NULL OR a.r IS NULL OR a.r IS DISTINCT FROM b.r || coalesce(t.cols, '{}'::jsonb);
  IF bad > 0 THEN RAISE EXCEPTION 'H29: % row(s) differ from the plan. Rolled back.', bad; END IF;
END
$do$;
\if :apply
\echo
\echo 'apply=1: COMMIT'
COMMIT;
\else
\echo
\echo 'DRY RUN: ROLLBACK (nothing was changed). Run again with -v apply=1 -v expect=<n> to change for real.'
ROLLBACK;
\endif
