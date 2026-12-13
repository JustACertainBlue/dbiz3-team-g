-- H25 restore: put artisan_names back from <dir>/h25_artisan_backup.csv (written by h25_artisan_backup.sh).
-- A version is restored only where its artisan_names is still exactly what H25 wrote (new_names); a version changed since
-- (the workshop saved its profile, UBND approved a revision...) is SKIPPED and listed (provider_id, version only).
-- ONE transaction, lock_timeout 5s, the app's provider locks. No audit_logs, no updated_at.
-- By default it ends in ROLLBACK (dry run). It COMMITs only with -v apply=1.
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir="$HOME/Desktop/h25-backup-<…>" -f supabase/manual/h25_artisan_restore.sql              (dry run)
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir="$HOME/Desktop/h25-backup-<…>" -v apply=1 -f supabase/manual/h25_artisan_restore.sql   (real)
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply 0
\endif
\if :{?dir}
\else
DO $$ BEGIN RAISE EXCEPTION 'H25: pass the backup folder with -v dir=<folder of h25_artisan_backup.csv>'; END $$;
\endif
\set file :dir '/h25_artisan_backup.csv'
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TEMP TABLE h25_backup(provider_id text, version_no integer, kind text, old_names jsonb, new_names jsonb);
\set h25_copy '\\copy h25_backup FROM ' :'file' ' WITH (FORMAT csv, HEADER true, ENCODING ''UTF8'')'
:h25_copy

SELECT count(pg_advisory_xact_lock(hashtextextended('hab:provider:' || provider_id, 0))) AS provider_locks
FROM (SELECT DISTINCT provider_id COLLATE "C" AS provider_id FROM h25_backup ORDER BY 1) s;

CREATE TEMP TABLE h25_restore AS
SELECT b.*, v.artisan_names AS now_names, v.provider_id IS NOT NULL AND v.artisan_names IS NOT DISTINCT FROM b.new_names AS restorable
FROM h25_backup b
LEFT JOIN public.provider_profile_versions v ON v.provider_id::text = b.provider_id AND v.version_no = b.version_no;

CREATE TEMP TABLE h25_restored(provider_id text, version_no integer);
WITH upd AS (
  UPDATE public.provider_profile_versions v SET artisan_names = r.old_names
  FROM h25_restore r
  WHERE r.restorable AND v.provider_id::text = r.provider_id AND v.version_no = r.version_no AND v.artisan_names = r.new_names
  RETURNING v.provider_id::text, v.version_no)
INSERT INTO h25_restored SELECT * FROM upd;

\echo '== H25 R1: restored / skipped versions =='
SELECT (SELECT count(*) FROM h25_restored) AS restored, (SELECT count(*) FROM h25_restore WHERE NOT restorable) AS skipped;
\echo '== H25 R2: skipped (changed since H25, or version gone): check them by hand =='
SELECT provider_id, version_no, kind FROM h25_restore WHERE NOT restorable ORDER BY provider_id COLLATE "C", version_no;

DO $do$
BEGIN
  IF (SELECT count(*) FROM h25_restored) <> (SELECT count(*) FROM h25_restore WHERE restorable) THEN
    RAISE EXCEPTION 'H25: restored count differs from the restorable versions. Rolled back.';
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
