-- H27 restore: put the old holds back from <dir>/h27_backup.csv (written by h27_backup.sh right before h27_apply.sql).
-- A booking is restored only while it is still On hold with no payment report and its hold is still the one H27 wrote: exactly
-- new_hold for 'ok'; for 'late' (new_hold = now() + 2 h of the backup time, not of the apply) any hold still before old_hold.
-- Anything else (confirmed, cancelled, expired, edited since …) is SKIPPED and listed (booking code only).
-- ONE transaction, lock_timeout 5s, the app's advisory locks (provider:<id>, booking:<id>) of every booking in the backup. No
-- audit_logs, no updated_at. By default it ends in ROLLBACK (dry run). It COMMITs only with -v apply=1.
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir="$HOME/Desktop/h27-backup-<…>" -f supabase/manual/h27_restore.sql              (dry run)
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir="$HOME/Desktop/h27-backup-<…>" -v apply=1 -f supabase/manual/h27_restore.sql   (real)
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply 0
\endif
\if :{?dir}
\else
DO $$ BEGIN RAISE EXCEPTION 'H27: pass the backup folder with -v dir=<folder of h27_backup.csv>'; END $$;
\endif
\set file :dir '/h27_backup.csv'
BEGIN;
SET LOCAL client_min_messages = warning;
SET LOCAL lock_timeout = '5s';
\ir h27_rules.sql
CREATE TEMP TABLE h27_backup(booking_id uuid, kind text, old_hold timestamptz, new_hold timestamptz);
\set h27_copy '\\copy h27_backup FROM ' :'file' ' WITH (FORMAT csv, HEADER true, ENCODING ''UTF8'')'
:h27_copy

CREATE TEMP TABLE h27_locked AS
SELECT DISTINCT k COLLATE "C" AS lock_key FROM (
  SELECT 'provider:' || b.provider_id AS k FROM h27_backup x JOIN public.bookings b USING (booking_id)
  UNION ALL SELECT 'booking:' || x.booking_id FROM h27_backup x) s;
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:' || lock_key, 0))) AS locks
FROM (SELECT lock_key FROM h27_locked ORDER BY pg_temp.h27_lock_rank(lock_key), lock_key) s;

CREATE TEMP TABLE h27_restore AS
SELECT x.*, b.hold_expires_at AS now_hold,
  coalesce(b.status = 'On hold' AND b.paid_reported_at IS NULL AND CASE WHEN x.kind = 'late' THEN b.hold_expires_at < x.old_hold
                                                                       ELSE b.hold_expires_at = x.new_hold END, false) AS restorable
FROM h27_backup x LEFT JOIN public.bookings b USING (booking_id);

CREATE TEMP TABLE h27_restored AS
WITH u AS (
  UPDATE public.bookings b SET hold_expires_at = r.old_hold FROM h27_restore r
  WHERE r.restorable AND b.booking_id = r.booking_id AND b.hold_expires_at = r.now_hold
  RETURNING b.booking_id
) SELECT booking_id FROM u;

\echo '== H27 R1: restored / skipped bookings =='
SELECT (SELECT count(*) FROM h27_restored) AS restored, (SELECT count(*) FROM h27_restore WHERE NOT restorable) AS skipped;
\echo '== H27 R2: skipped (confirmed, cancelled, paid, edited since H27, or gone): check them by hand =='
SELECT pg_temp.h27_code(booking_id) AS ma, kind FROM h27_restore WHERE NOT restorable ORDER BY booking_id;

DO $do$
BEGIN
  IF (SELECT count(*) FROM h27_restored) <> (SELECT count(*) FROM h27_restore WHERE restorable) THEN
    RAISE EXCEPTION 'H27: restored count differs from the restorable bookings. Rolled back.';
  END IF;
END
$do$;
\if :apply
\echo
\echo 'apply=1: COMMIT'
COMMIT;
\else
\echo
\echo 'DRY RUN: ROLLBACK (nothing was changed). Run again with -v apply=1 to restore for real.'
ROLLBACK;
\endif
