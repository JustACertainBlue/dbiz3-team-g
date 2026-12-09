-- H13 part B (Entry 163): UNDO of h13_title_fix.sql. Puts the old title back for the user_ids in h13_title_backup.csv.
--   psql -X -v ON_ERROR_STOP=1 -v dir=/path/to/backup/folder -f supabase/manual/h13_title_restore.sql
-- ONE transaction. Only the "title" column, and only where the title is still the default the fix wrote (role default); a title the user
-- edited since is kept and reported as skipped. Prints restored / skipped counts.
\set ON_ERROR_STOP on
\if :{?dir}
\else
DO $do$ BEGIN RAISE EXCEPTION 'H13 title restore: pass -v dir=<the folder h13_tester_backup.sh wrote>'; END $do$;
\endif
\cd :dir
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TEMP TABLE h13_title_back(user_id uuid, title text, role_code text, admin_type text);
\copy h13_title_back FROM 'h13_title_backup.csv' CSV HEADER
WITH u AS (
  UPDATE public.user_accounts a SET title = b.title FROM h13_title_back b
  WHERE a.user_id = b.user_id AND a.title = CASE a.role_code WHEN 'Local_Provider' THEN 'Chủ xưởng' WHEN 'Tour_Agency' THEN 'Đại diện đơn vị' ELSE 'Chuyên viên' END
  RETURNING a.user_id)
SELECT (SELECT count(*) FROM u) AS restored, (SELECT count(*) FROM h13_title_back) - (SELECT count(*) FROM u) AS skipped;
COMMIT;
\echo 'title restore: COMMIT'
