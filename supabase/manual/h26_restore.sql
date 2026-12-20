-- H26 restore: put the old values back from <dir>/h26_backup.csv (written by h26_backup.sh right before h26_apply.sql).
-- A cell is restored only where it still holds exactly what H26 wrote (new_json); for part 2 (archived_at = now(), so the time in
-- the backup is not the time written) a cell is restored where archived_at is still set. A cell changed since H26 (the workshop
-- saved its policy, an admin wrote a new decision on the same row …) is SKIPPED and listed (table, id, column only).
-- ONE transaction, lock_timeout 5s, the app's advisory locks of every row in the backup (same keys as h26_plan.sql). No audit_logs,
-- no updated_at. By default it ends in ROLLBACK (dry run). It COMMITs only with -v apply=1.
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir="$HOME/Desktop/h26-backup-<…>" -f supabase/manual/h26_restore.sql              (dry run)
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir="$HOME/Desktop/h26-backup-<…>" -v apply=1 -f supabase/manual/h26_restore.sql   (real)
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply 0
\endif
\if :{?dir}
\else
DO $$ BEGIN RAISE EXCEPTION 'H26: pass the backup folder with -v dir=<folder of h26_backup.csv>'; END $$;
\endif
\set file :dir '/h26_backup.csv'
BEGIN;
SET LOCAL lock_timeout = '5s';
\ir h26_rules.sql
CREATE TEMP TABLE h26_backup(part text, tbl text, pk text, col text, old_json jsonb, new_json jsonb);
\set h26_copy '\\copy h26_backup FROM ' :'file' ' WITH (FORMAT csv, HEADER true, ENCODING ''UTF8'')'
:h26_copy

-- lock keys of every backed-up row, as h26_plan.sql derives them
CREATE TEMP TABLE h26_locked AS
SELECT DISTINCT k COLLATE "C" AS lock_key FROM (
  SELECT 'provider:' || e.provider_id AS k FROM h26_backup b JOIN public.experiences e ON e.experience_id::text = b.pk WHERE b.tbl = 'experiences'
  UNION ALL SELECT 'user:' || h.user_id FROM h26_backup b JOIN public.account_status_history h ON h.history_id::text = b.pk WHERE b.tbl = 'account_status_history'
  UNION ALL SELECT 'registration:' || coalesce(r.registration_request_id, r.major_change_id) FROM h26_backup b JOIN public.agency_review_records r ON r.review_id::text = b.pk WHERE b.tbl = 'agency_review_records'
  UNION ALL SELECT 'provider:' || r.provider_id FROM h26_backup b JOIN public.provider_verification_reviews r ON r.review_id::text = b.pk WHERE b.tbl = 'provider_verification_reviews'
  UNION ALL SELECT 'provider:' || split_part(b.pk, ':', 1) FROM h26_backup b WHERE b.tbl = 'provider_profile_versions'
  UNION ALL SELECT 'registration:' || split_part(b.pk, ':', 1) FROM h26_backup b WHERE b.tbl = 'registration_submission_versions'
  UNION ALL SELECT 'provider:' || d.provider_id FROM h26_backup b JOIN public.provider_version_documents d ON d.file_id::text = b.pk WHERE b.tbl = 'stored_files'
  UNION ALL SELECT 'registration:' || d.registration_request_id FROM h26_backup b JOIN public.registration_documents d ON d.file_id::text = b.pk WHERE b.tbl = 'stored_files'
  UNION ALL SELECT 'chat:' || m.chat_session_id FROM h26_backup b JOIN public.chat_attachments a ON a.file_id::text = b.pk
    JOIN public.chat_messages m ON m.message_id = a.message_id WHERE b.tbl = 'stored_files') s;
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:' || lock_key, 0))) AS locks
FROM (SELECT lock_key FROM h26_locked ORDER BY pg_temp.h26_lock_rank(lock_key), lock_key) s;

-- the value now in each backed-up cell
CREATE TEMP TABLE h26_now(tbl text, pk text, col text, now_json jsonb);
DO $do$
DECLARE b record; v jsonb;
BEGIN
  FOR b IN SELECT DISTINCT tbl, pk, col FROM h26_backup LOOP
    EXECUTE format('SELECT to_jsonb(%I) FROM public.%I WHERE %s = $1', b.col, b.tbl, pg_temp.h26_pk_sql(b.tbl)) INTO v USING b.pk;
    INSERT INTO h26_now VALUES (b.tbl, b.pk, b.col, v);
  END LOOP;
END
$do$;

CREATE TEMP TABLE h26_restore AS
SELECT b.*, n.now_json,
  CASE WHEN b.part = '2' THEN n.now_json IS NOT NULL AND n.now_json <> 'null'::jsonb
       ELSE n.now_json IS NOT DISTINCT FROM b.new_json END AS restorable
FROM h26_backup b JOIN h26_now n USING (tbl, pk, col);

CREATE TEMP TABLE h26_restored AS
SELECT r.tbl, r.pk, r.col, pg_temp.h26_set(r.tbl, r.pk, r.col, r.now_json, r.old_json) AS n FROM h26_restore r WHERE r.restorable;

\echo '== H26 R1: restored / skipped cells =='
SELECT (SELECT coalesce(sum(n), 0) FROM h26_restored) AS restored, (SELECT count(*) FROM h26_restore WHERE NOT restorable) AS skipped;
\echo '== H26 R2: skipped (changed since H26, or row gone): check them by hand =='
SELECT part, tbl, pk, col FROM h26_restore WHERE NOT restorable ORDER BY part, tbl, pk COLLATE "C", col;

DO $do$
BEGIN
  IF (SELECT coalesce(sum(n), 0) FROM h26_restored) <> (SELECT count(*) FROM h26_restore WHERE restorable) THEN
    RAISE EXCEPTION 'H26: restored count differs from the restorable cells. Rolled back.';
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
