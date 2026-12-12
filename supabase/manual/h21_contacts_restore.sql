-- H21 restore: put phone_number / business_email back from <dir>/h21_contacts_backup.csv (written by h21_contacts_backup.sh).
-- A version is restored only where its phone_number AND business_email are still exactly what H21 wrote (new_contact);
-- a version changed since (the workshop saved its profile, UBND approved a revision...) is SKIPPED and listed (provider_id, version only).
-- Every other key of contact_information keeps its current value. ONE transaction, lock_timeout 5s, the app's provider locks.
-- By default it ends in ROLLBACK (dry run). It COMMITs only with -v apply=1.
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir="$HOME/Desktop/h21-backup-<…>" -f supabase/manual/h21_contacts_restore.sql              (dry run)
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir="$HOME/Desktop/h21-backup-<…>" -v apply=1 -f supabase/manual/h21_contacts_restore.sql   (real)
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply 0
\endif
\if :{?dir}
\else
DO $$ BEGIN RAISE EXCEPTION 'H21: pass the backup folder with -v dir=<folder of h21_contacts_backup.csv>'; END $$;
\endif
\set file :dir '/h21_contacts_backup.csv'
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TEMP TABLE h21_backup(provider_id text, version_no integer, kind text, old_contact jsonb, new_contact jsonb);
\set h21_copy '\\copy h21_backup FROM ' :'file' ' WITH (FORMAT csv, HEADER true, ENCODING ''UTF8'')'
:h21_copy

SELECT count(pg_advisory_xact_lock(hashtextextended('hab:provider:' || provider_id, 0))) AS provider_locks
FROM (SELECT DISTINCT provider_id COLLATE "C" AS provider_id FROM h21_backup ORDER BY 1) s;

CREATE TEMP TABLE h21_restore AS
SELECT b.*, v.contact_information AS now_contact,
  (v.contact_information->'phone_number') IS NOT DISTINCT FROM (b.new_contact->'phone_number')
    AND (v.contact_information->'business_email') IS NOT DISTINCT FROM (b.new_contact->'business_email') AS restorable
FROM h21_backup b
LEFT JOIN public.provider_profile_versions v ON v.provider_id::text = b.provider_id AND v.version_no = b.version_no;

CREATE TEMP TABLE h21_restored(provider_id text, version_no integer);
WITH upd AS (
  UPDATE public.provider_profile_versions v
  SET contact_information = (v.contact_information - 'phone_number' - 'business_email')
    || jsonb_strip_nulls(jsonb_build_object('phone_number', r.old_contact->'phone_number', 'business_email', r.old_contact->'business_email'))
  FROM h21_restore r
  WHERE r.restorable AND v.provider_id::text = r.provider_id AND v.version_no = r.version_no
  RETURNING v.provider_id::text, v.version_no)
INSERT INTO h21_restored SELECT * FROM upd;

\echo '== H21 R1: restored / skipped versions =='
SELECT (SELECT count(*) FROM h21_restored) AS restored, (SELECT count(*) FROM h21_restore WHERE NOT restorable OR now_contact IS NULL) AS skipped;
\echo '== H21 R2: skipped (changed since H21, or version gone): check them by hand =='
SELECT provider_id, version_no, kind FROM h21_restore WHERE NOT restorable OR now_contact IS NULL ORDER BY provider_id COLLATE "C", version_no;

DO $do$
BEGIN
  IF (SELECT count(*) FROM h21_restored) <> (SELECT count(*) FROM h21_restore WHERE restorable AND now_contact IS NOT NULL) THEN
    RAISE EXCEPTION 'H21: restored count differs from the restorable versions. Rolled back.';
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
