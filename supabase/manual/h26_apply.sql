-- H26: change the leftovers h26_plan.sql lists (parts 1, 2, 4, 5a, 5b, 5c; rules in h26_rules.sql). Run h26_survey.sql first and
-- h26_backup.sh right before the real run.
-- ONE transaction, lock_timeout 5s. The plan is computed once to find the app's advisory locks (src/lib/db/lock-keys.ts, hashed like
-- AsyncPostgresStore.lock: provider:<id>, chat:<id>, registration:<id>, user:<id>, in the app's order), the locks are taken, and the
-- plan is computed AGAIN under them; it must stay inside the locked set. Only the listed columns change: updated_at and audit_logs
-- are not touched (as H16–H25). Storage objects are never touched (5b changes stored_files.file_name only). Prints no value.
-- By default it ends in ROLLBACK (dry run). It COMMITs only with -v apply=1 AND -v expect=<rows_to_change of the survey>.
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h26_apply.sql                          (dry run)
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v apply=1 -v expect=<n> -f supabase/manual/h26_apply.sql (real)
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply 0
\endif
\if :apply
\if :{?expect}
\else
DO $$ BEGIN RAISE EXCEPTION 'H26: apply=1 needs -v expect=<rows_to_change printed by h26_survey.sql>'; END $$;
\endif
\endif
\if :{?expect}
\else
\set expect ''
\endif
BEGIN;
SET LOCAL client_min_messages = warning;
SET LOCAL lock_timeout = '5s';
SELECT set_config('h26.expect', :'expect', true) AS expect;
\ir h26_rules.sql

-- first pass: which locks
\ir h26_plan.sql
CREATE TEMP TABLE h26_locked AS SELECT DISTINCT unnest(lock_keys) COLLATE "C" AS lock_key FROM h26_target;
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:' || lock_key, 0))) AS locks
FROM (SELECT lock_key FROM h26_locked ORDER BY pg_temp.h26_lock_rank(lock_key), lock_key) s;

-- second pass: the plan under the locks
\ir h26_plan.sql

\echo '== H26 A1: values to change, per part and column =='
SELECT part, tbl, col, count(*) AS n FROM h26_target GROUP BY part, tbl, col ORDER BY part, tbl, col;

CREATE TEMP TABLE h26_before AS SELECT * FROM pg_temp.h26_rows(ARRAY(SELECT DISTINCT tbl FROM h26_target));

CREATE TEMP TABLE h26_done AS
SELECT t.part, t.tbl, t.pk, t.col, pg_temp.h26_set(t.tbl, t.pk, t.col, t.old_json, t.new_json) AS n FROM h26_target t;

\echo '== H26 A2: values changed =='
SELECT (SELECT count(*) FROM h26_target) AS planned, (SELECT coalesce(sum(n), 0) FROM h26_done) AS changed, nullif(current_setting('h26.expect'), '') AS expect;

DO $do$
DECLARE planned integer := (SELECT count(*) FROM h26_target); done integer := (SELECT coalesce(sum(n), 0) FROM h26_done);
  expect text := nullif(current_setting('h26.expect'), ''); bad integer;
BEGIN
  -- STOP: a value to change needs a lock that was not taken before the plan (a leftover appeared in between)
  SELECT count(*) INTO bad FROM h26_target t WHERE EXISTS (SELECT 1 FROM unnest(t.lock_keys) k WHERE k NOT IN (SELECT lock_key FROM h26_locked));
  IF bad > 0 THEN RAISE EXCEPTION 'H26: % value(s) to change need a lock that was not taken. Run again. Rolled back.', bad; END IF;
  -- STOP: one value is planned twice (two parts on the same cell)
  SELECT count(*) INTO bad FROM (SELECT 1 FROM h26_target GROUP BY tbl, pk, col HAVING count(*) > 1) d;
  IF bad > 0 THEN RAISE EXCEPTION 'H26: % cell(s) planned twice. Rolled back.', bad; END IF;
  IF planned <> done THEN RAISE EXCEPTION 'H26: planned % value(s), changed %. Rolled back.', planned, done; END IF;
  IF expect IS NOT NULL AND expect !~ '^[0-9]+$' THEN RAISE EXCEPTION 'H26: -v expect must be a number. Rolled back.'; END IF;
  IF expect IS NOT NULL AND expect::integer <> done THEN
    RAISE EXCEPTION 'H26: the survey said % value(s) to change (-v expect), this run would change %. Run the survey again. Rolled back.', expect, done;
  END IF;
  -- every row of the written tables holds exactly what the plan says: its old row with the planned cells replaced, nothing else
  WITH a AS (SELECT * FROM pg_temp.h26_rows(ARRAY(SELECT DISTINCT tbl FROM h26_target))),
       t AS (SELECT tbl, pk, jsonb_object_agg(col, new_json) AS cells FROM h26_target GROUP BY tbl, pk)
  SELECT count(*) INTO bad FROM h26_before b
  FULL JOIN a ON a.tbl = b.tbl AND a.pk = b.pk
  LEFT JOIN t ON t.tbl = b.tbl AND t.pk = b.pk
  WHERE b.r IS NULL OR a.r IS NULL OR a.r IS DISTINCT FROM b.r || coalesce(t.cells, '{}'::jsonb);
  IF bad > 0 THEN RAISE EXCEPTION 'H26: % row(s) differ from the plan. Rolled back.', bad; END IF;
  -- no changed value keeps a marker (5c may keep one where the current value is not clean: those are listed, not counted here)
  SELECT count(*) INTO bad FROM h26_target WHERE part IN ('4', '5a', '5b') AND (new_json #>> '{}') ~* pg_temp.h25_markers();
  IF bad > 0 THEN RAISE EXCEPTION 'H26: % new value(s) still hold a marker. Rolled back.', bad; END IF;
END
$do$;

\echo '== H26 A3: kept for a decision by hand (ids only) =='
SELECT part, tbl, pk, label FROM h26_manual ORDER BY part, tbl, pk COLLATE "C";
\if :apply
\echo
\echo 'apply=1: COMMIT'
COMMIT;
\else
\echo
\echo 'DRY RUN: ROLLBACK (nothing was changed). Run again with -v apply=1 -v expect=<n> to change for real.'
ROLLBACK;
\endif
