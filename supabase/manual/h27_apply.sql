-- H27: shorten the hold of the On hold bookings h27_plan.sql lists as 'ok' / 'late' (rules in h27_rules.sql). Run h27_survey.sql first
-- and h27_backup.sh right before the real run. Needs migration 20261220100000_hab_booking_hold_before_start (else the old CHECK
-- "hold = created + 72 h" refuses every write and the run rolls back).
-- ONE transaction, lock_timeout 5s. The plan is computed once to find the app's advisory locks (src/lib/db/lock-keys.ts, hashed like
-- AsyncPostgresStore.lock: provider:<id>, booking:<id>, in the app's order), the locks are taken, and the plan is computed AGAIN under
-- them; it must stay inside the locked set. Only bookings.hold_expires_at changes: updated_at, audit_logs and the chat are not touched
-- (as H16–H26). Prints booking codes and times only.
-- By default it ends in ROLLBACK (dry run). It COMMITs only with -v apply=1 AND -v expect=<rows_to_change of the survey>.
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h27_apply.sql                          (dry run)
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v apply=1 -v expect=<n> -f supabase/manual/h27_apply.sql (real)
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply 0
\endif
\if :apply
\if :{?expect}
\else
DO $$ BEGIN RAISE EXCEPTION 'H27: apply=1 needs -v expect=<rows_to_change printed by h27_survey.sql>'; END $$;
\endif
\endif
\if :{?expect}
\else
\set expect ''
\endif
BEGIN;
SET LOCAL client_min_messages = warning;
SET LOCAL lock_timeout = '5s';
SELECT set_config('h27.expect', :'expect', true) AS expect;
\ir h27_rules.sql

-- first pass: which locks
\ir h27_plan.sql
CREATE TEMP TABLE h27_locked AS SELECT DISTINCT unnest(lock_keys) COLLATE "C" AS lock_key FROM h27_target;
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:' || lock_key, 0))) AS locks
FROM (SELECT lock_key FROM h27_locked ORDER BY pg_temp.h27_lock_rank(lock_key), lock_key) s;

-- second pass: the plan under the locks
\ir h27_plan.sql

CREATE TEMP TABLE h27_before AS SELECT booking_id, to_jsonb(b) AS r FROM public.bookings b;

CREATE TEMP TABLE h27_done AS
WITH u AS (
  UPDATE public.bookings b SET hold_expires_at = t.new_hold
  FROM h27_target t
  WHERE b.booking_id = t.booking_id AND b.status = 'On hold' AND b.paid_reported_at IS NULL AND b.hold_expires_at = t.old_hold
  RETURNING b.booking_id
) SELECT booking_id FROM u;

\echo '== H27 A1: changed bookings (code, slot start, old hold, new hold) =='
SELECT pg_temp.h27_code(t.booking_id) AS ma, pg_temp.h27_hn(t.start_at) AS gio_ca, pg_temp.h27_hn(t.old_hold) AS han_cu,
       pg_temp.h27_hn(t.new_hold) AS han_moi, t.kind
FROM h27_target t JOIN h27_done d USING (booking_id) ORDER BY t.start_at, t.booking_id;

\echo '== H27 A2: planned / changed / expect =='
SELECT (SELECT count(*) FROM h27_target) AS planned, (SELECT count(*) FROM h27_done) AS changed, nullif(current_setting('h27.expect'), '') AS expect;

DO $do$
DECLARE planned integer := (SELECT count(*) FROM h27_target); done integer := (SELECT count(*) FROM h27_done);
  expect text := nullif(current_setting('h27.expect'), ''); bad integer;
BEGIN
  -- STOP: a booking to change needs a lock that was not taken before the plan (it became a candidate in between)
  SELECT count(*) INTO bad FROM h27_target t WHERE EXISTS (SELECT 1 FROM unnest(t.lock_keys) k WHERE k NOT IN (SELECT lock_key FROM h27_locked));
  IF bad > 0 THEN RAISE EXCEPTION 'H27: % booking(s) to change need a lock that was not taken. Run again. Rolled back.', bad; END IF;
  IF planned <> done THEN RAISE EXCEPTION 'H27: planned % booking(s), changed %. Rolled back.', planned, done; END IF;
  IF expect IS NOT NULL AND expect !~ '^[0-9]+$' THEN RAISE EXCEPTION 'H27: -v expect must be a number. Rolled back.'; END IF;
  IF expect IS NOT NULL AND expect::integer <> done THEN
    RAISE EXCEPTION 'H27: the survey said % booking(s) to change (-v expect), this run would change %. Run the survey again. Rolled back.', expect, done;
  END IF;
  -- every booking holds exactly what the plan says: its old row, with only hold_expires_at replaced on the planned ones
  SELECT count(*) INTO bad FROM h27_before b
  FULL JOIN (SELECT booking_id, to_jsonb(x) AS r FROM public.bookings x) a USING (booking_id)
  LEFT JOIN h27_target t USING (booking_id)
  WHERE b.r IS NULL OR a.r IS NULL
     OR a.r IS DISTINCT FROM b.r || CASE WHEN t.booking_id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('hold_expires_at', to_jsonb(t.new_hold)) END;
  IF bad > 0 THEN RAISE EXCEPTION 'H27: % booking row(s) differ from the plan. Rolled back.', bad; END IF;
  -- the new rule holds for every changed booking: shorter than before, still ahead, never after start - 1 h
  SELECT count(*) INTO bad FROM h27_target t JOIN public.bookings b USING (booking_id)
  WHERE NOT (b.hold_expires_at < t.old_hold AND b.hold_expires_at > now() AND b.hold_expires_at <= b.start_at - interval '1 hour');
  IF bad > 0 THEN RAISE EXCEPTION 'H27: % changed hold(s) break the rule. Rolled back.', bad; END IF;
END
$do$;

\echo '== H27 A3: not changed, for a message or a decision by hand (paid / expired / manual / late_keep) =='
SELECT kind, pg_temp.h27_code(booking_id) AS ma, pg_temp.h27_hn(start_at) AS gio_ca, pg_temp.h27_hn(old_hold) AS han_cu
FROM h27_rows WHERE kind NOT IN ('ok', 'late') ORDER BY kind, start_at, booking_id;
\if :apply
\echo
\echo 'apply=1: COMMIT'
COMMIT;
\else
\echo
\echo 'DRY RUN: ROLLBACK (nothing was changed). Run again with -v apply=1 -v expect=<n> to change for real.'
ROLLBACK;
\endif
