-- H29 restore: put the old values back from <dir>/h29_backup.csv (written by h29_backup.sh right before h29_apply.sql).
-- A column is restored only while it still holds exactly the value H29 wrote (new_json); anything edited since is SKIPPED and
-- listed (short id and column only). ONE transaction, lock_timeout 5s, the app's advisory locks (provider:<id> of an experience,
-- agency:<id> of a company profile) of every row in the backup. No audit_logs, no updated_at.
-- By default it ends in ROLLBACK (dry run). It COMMITs only with -v apply=1.
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir="$HOME/Desktop/h29-backup-<…>" -f supabase/manual/h29_restore.sql              (dry run)
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir="$HOME/Desktop/h29-backup-<…>" -v apply=1 -f supabase/manual/h29_restore.sql   (real)
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply 0
\endif
\if :{?dir}
\else
DO $$ BEGIN RAISE EXCEPTION 'H29: pass the backup folder with -v dir=<folder of h29_backup.csv>'; END $$;
\endif
\set file :dir '/h29_backup.csv'
BEGIN;
SET LOCAL client_min_messages = warning;
SET LOCAL lock_timeout = '5s';
\ir h29_rules.sql
CREATE TEMP TABLE h29_backup(tbl text, pk text, col text, old_json jsonb, new_json jsonb);
\set h29_copy '\\copy h29_backup FROM ' :'file' ' WITH (FORMAT csv, HEADER true, ENCODING ''UTF8'')'
:h29_copy

DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM h29_backup WHERE pg_temp.h29_pk_sql(tbl) IS NULL OR col NOT IN ('name', 'description', 'location')) THEN
    RAISE EXCEPTION 'H29: the backup names a table or column H29 never writes. Rolled back.';
  END IF;
END
$do$;

CREATE TEMP TABLE h29_locked AS
SELECT DISTINCT k COLLATE "C" AS lock_key FROM (
  SELECT 'provider:' || e.provider_id AS k FROM h29_backup b JOIN public.experiences e ON e.experience_id::text = b.pk WHERE b.tbl = 'experiences'
  UNION ALL SELECT 'agency:' || b.pk FROM h29_backup b WHERE b.tbl = 'agency_profiles') s;
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:' || lock_key, 0))) AS locks
FROM (SELECT lock_key FROM h29_locked ORDER BY pg_temp.h26_lock_rank(lock_key), lock_key) s;

CREATE TEMP TABLE h29_restored AS
SELECT b.tbl, b.pk, b.col FROM h29_backup b WHERE pg_temp.h29_set(b.tbl, b.pk, b.col, b.new_json, b.old_json) = 1;

\echo '== H29 R1: restored / skipped =='
SELECT (SELECT count(*) FROM h29_restored) AS restored, (SELECT count(*) FROM h29_backup) - (SELECT count(*) FROM h29_restored) AS skipped;

\echo '== H29 R2: skipped (changed since the apply; short id and column only) =='
SELECT pg_temp.h29_short(b.pk::uuid) AS ma, b.tbl AS bang, b.col AS cot FROM h29_backup b
WHERE NOT EXISTS (SELECT 1 FROM h29_restored r WHERE r.tbl = b.tbl AND r.pk = b.pk AND r.col = b.col) ORDER BY 2, 1, 3;
\if :apply
\echo
\echo 'apply=1: COMMIT'
COMMIT;
\else
\echo
\echo 'DRY RUN: ROLLBACK (nothing was changed). Run again with -v apply=1 to restore for real.'
ROLLBACK;
\endif
