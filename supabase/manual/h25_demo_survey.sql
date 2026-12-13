-- H25 survey (READ ONLY), run BY HAND. Two parts:
--   1. every text / varchar / jsonb (and text[] / varchar[]) column of every base table of schema public, found through
--      information_schema, scanned ONCE each with ~* against the markers of h25_demo_rules.sql: table, column, matching rows and
--      at most 3 distinct examples cut to 60 characters. A private column (email, phone, contact, password, token, otp, verifier,
--      hash, secret in its name) prints its count only, never a value.
--      Skipped: audit_logs (history, never rewritten), every schema other than public (hab_internal.*, hab_runtime.*), and the
--      expired rows of the token / OTP / session tables (expires_at <= now()).
--      THIS IS THE ONLY FULL-TABLE SCAN OF H25 and it is a manual one: it is not part of the app, of a migration or of a job.
--      It reads every row of public once; run it at a quiet time (SET LOCAL statement_timeout 120s per statement).
--   2. what h25_artisan_apply.sql would change in provider_profile_versions.artisan_names (labels and counts; the provider_id of
--      every version to change or kept for a manual decision; names are not printed).
-- Runs inside a transaction that ends in ROLLBACK (only temp tables and session functions are written).
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h25_demo_survey.sql
-- Note versions_to_change: h25_artisan_apply.sql -v apply=1 needs it as -v expect=<n>.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL statement_timeout = '120s';
\ir h25_demo_rules.sql

CREATE TEMP TABLE h25_scan(table_name text, column_name text, private boolean, n bigint, examples text[]);
DO $scan$
DECLARE c record; expiring boolean; n bigint; ex text[];
BEGIN
  FOR c IN
    SELECT col.table_name::text AS t, col.column_name::text AS k
    FROM information_schema.columns col
    JOIN information_schema.tables tab ON tab.table_schema = col.table_schema AND tab.table_name = col.table_name AND tab.table_type = 'BASE TABLE'
    WHERE col.table_schema = 'public' AND col.table_name <> 'audit_logs'
      AND (col.data_type IN ('text', 'character varying', 'jsonb') OR (col.data_type = 'ARRAY' AND col.udt_name IN ('_text', '_varchar')))
    ORDER BY col.table_name::text COLLATE "C", col.column_name::text COLLATE "C"
  LOOP
    expiring := (c.t ~ '(token|otp|challenge)' OR c.t = 'sessions') AND EXISTS (
      SELECT 1 FROM information_schema.columns x WHERE x.table_schema = 'public' AND x.table_name = c.t AND x.column_name = 'expires_at');
    IF pg_temp.h25_is_private(c.k) THEN
      EXECUTE format('SELECT count(*) FROM public.%I WHERE %I::text ~* $1 %s', c.t, c.k, CASE WHEN expiring THEN 'AND expires_at > now()' ELSE '' END)
        INTO n USING pg_temp.h25_markers();
      ex := NULL;
    ELSE
      EXECUTE format($q$SELECT count(*), (array_agg(DISTINCT left(regexp_replace(%I::text, '\s+', ' ', 'g'), 60)))[1:3]
                        FROM public.%I WHERE %I::text ~* $1 %s$q$, c.k, c.t, c.k, CASE WHEN expiring THEN 'AND expires_at > now()' ELSE '' END)
        INTO n, ex USING pg_temp.h25_markers();
    END IF;
    INSERT INTO h25_scan VALUES (c.t, c.k, pg_temp.h25_is_private(c.k), n, ex);
  END LOOP;
END
$scan$;

\echo '== H25 S1: columns scanned / columns with a leftover =='
SELECT count(*) AS cot_da_quet, count(*) FILTER (WHERE n > 0) AS cot_co_dau_vet FROM h25_scan;

\echo '== H25 S2: every column with a leftover (private columns: count only) =='
SELECT table_name, column_name, n AS so_dong,
  CASE WHEN private THEN '(ẩn: dữ liệu cá nhân)' ELSE examples::text END AS vi_du
FROM h25_scan WHERE n > 0 ORDER BY table_name COLLATE "C", column_name COLLATE "C";

\ir h25_artisan_plan.sql

\echo '== H25 S3: artisan_names, versions per label (cong_khai = published, dang_lam = working, chua_cong_khai = never published) =='
SELECT kind, label, count(*) AS n FROM h25_plan WHERE label <> 'giu' OR kind = 'dang_lam' GROUP BY kind, label ORDER BY kind, label;

\echo '== H25 S4: versions to change (use as -v expect=<n> for apply=1) =='
SELECT count(*) AS versions_to_change FROM h25_target;

\echo '== H25 S5: every version that changes or is kept for a manual decision (no names) =='
SELECT provider_id, version_no, kind, label FROM h25_plan
WHERE label IN ('thay', 'chu_xuong_khong_ro', 'khong_ban_cong_khai')
ORDER BY provider_id COLLATE "C", version_no;
ROLLBACK;
