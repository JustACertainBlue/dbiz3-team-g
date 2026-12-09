-- H13 part B (Entry 163): replace the leftover fixture text in user_accounts.title with the default title of the role.
-- Only rows whose title contains "Synthetic fixture" or "not a real account" (case-insensitive) change, and only the "title" column
-- (updated_at, e-mail, status and the rest are untouched). Real titles such as "Đại diện đơn vị" are never matched.
-- ONE transaction. By default it ends in ROLLBACK (dry run). It COMMITs only with  -v apply=1 .
-- Run from the repository root with the owner connection:
--   psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h13_title_fix.sql                 (dry run)
--   psql -X -v ON_ERROR_STOP=1 -v apply=1 -f supabase/manual/h13_title_fix.sql      (real)
-- Undo: backup first with h13_tester_backup.sh (it writes h13_title_backup.csv), then h13_title_restore.sql.
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply 0
\endif
\pset null '(none)'
BEGIN;
SET LOCAL lock_timeout = '5s';
\ir h13_title_sets.sql

CREATE TEMP TABLE h13_ttl_done(user_id uuid);
WITH u AS (
  UPDATE public.user_accounts a SET title = t.new_title FROM h13_ttl t WHERE a.user_id = t.user_id AND a.title = t.old_title RETURNING a.user_id)
INSERT INTO h13_ttl_done SELECT user_id FROM u;

\echo
\echo '== Changed (role | will become | accounts) =='
SELECT t.role_code, t.admin_type, t.new_title, count(*) AS accounts FROM h13_ttl t JOIN h13_ttl_done d USING (user_id) GROUP BY 1, 2, 3 ORDER BY 1, 2;
DO $do$
DECLARE planned integer := (SELECT count(*) FROM h13_ttl); done integer := (SELECT count(*) FROM h13_ttl_done);
BEGIN
  IF planned <> done THEN RAISE EXCEPTION 'H13: planned % title(s), changed %. Rolled back.', planned, done; END IF;
  IF EXISTS (SELECT 1 FROM public.user_accounts WHERE title ILIKE '%synthetic fixture%' OR title ILIKE '%not a real account%') THEN
    RAISE EXCEPTION 'H13: fixture text is still present after the update. Rolled back.'; END IF;
END
$do$;

\if :apply
\echo
\echo 'apply=1: COMMIT'
COMMIT;
\else
\echo
\echo 'DRY RUN: ROLLBACK (nothing was changed). Run again with -v apply=1 to change for real.'
ROLLBACK;
\endif
