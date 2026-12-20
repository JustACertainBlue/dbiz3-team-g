-- H29 survey (READ ONLY), run BY HAND from the repository root: the sentences with a marker in company profiles (Việc 2b) and in
-- experiences without a tester tag (Việc 3), the counts to compare with H26 S3, and, when a CSV is given, what h29_apply.sql would do
-- with it. Prints short ids, company / workshop / experience names and ONLY the sentences that hold a marker, with e-mail-like and
-- phone-like runs masked; never a contact column, never a person's account name. Ends in ROLLBACK (only temp tables and session
-- functions are written); SET LOCAL statement_timeout 120s. Reads agency_profiles, experiences and their owners once each.
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h29_survey.sql
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v csv="$HOME/Desktop/h29-cau-moi.csv" -f supabase/manual/h29_survey.sql
-- With a CSV, note rows_to_change: h29_apply.sql -v apply=1 needs it as -v expect=<n>, and S4 must be empty.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL client_min_messages = warning;
SET LOCAL statement_timeout = '120s';
\ir h29_rules.sql
\ir h29_load_csv.sql
\ir h29_plan.sql

\echo '== H29 S1: company profiles, sentences with a marker (cot and cau_so go into the CSV) =='
SELECT f.ma, f.chu AS cong_ty, f.tai_khoan, f.cot, f.n AS cau_so, pg_temp.h29_mask(f.cau) AS cau_co_dau_vet
FROM h29_found f WHERE f.tbl = 'agency_profiles' ORDER BY f.ma, f.cot, f.n;

\echo '== H29 S2: experiences without a tester tag, sentences with a marker =='
SELECT f.ma, f.chu AS xuong, f.trai_nghiem, f.cong_khai, f.cot, f.n AS cau_so, pg_temp.h29_mask(f.cau) AS cau_co_dau_vet
FROM h29_found f WHERE f.tbl = 'experiences' ORDER BY f.cong_khai DESC, f.ma, f.cot, f.n;

\echo '== H29 S3: rows with a marker, to compare with H26 S3 (company profiles 1, experiences 3) =='
SELECT f.tbl AS bang, CASE WHEN f.tbl = 'experiences' THEN CASE WHEN f.cong_khai THEN 'cong_khai' ELSE 'khong_cong_khai' END ELSE 'tai_khoan=' || f.tai_khoan END AS nhom,
       count(DISTINCT f.pk) AS so_dong, count(*) AS so_cau
FROM h29_found f GROUP BY 1, 2 ORDER BY 1, 2;

\echo '== H29 S4: CSV rows that cannot be applied (must be empty before apply) =='
SELECT dong, ma, cot, cau_so, loi FROM h29_problems ORDER BY dong NULLS LAST, ma, cot;

\echo '== H29 S5: rows_to_change (use as -v expect=<n> for apply=1; 0 without a CSV) =='
SELECT count(*) AS rows_to_change FROM h29_target;

\echo '== H29 S6: with the CSV, the new sentences per column (masked) and the marker sentences that would remain =='
SELECT pg_temp.h29_short(e.pk::uuid) AS ma, e.tbl || '.' || e.col || coalesce('.' || e.jkey, '') AS cot, e.n AS cau_so,
       CASE WHEN btrim(e.txt) = '' THEN '(xoa cau)' ELSE pg_temp.h29_mask(e.txt) END AS cau_moi
FROM h29_edits e ORDER BY 1, 2, 3;
SELECT count(*) AS cau_dau_vet_con_lai_sau_khi_sua FROM h29_found f
WHERE NOT EXISTS (SELECT 1 FROM h29_edits e WHERE e.tbl = f.tbl AND e.pk = f.pk AND e.n = f.n
                  AND f.cot = e.tbl || '.' || e.col || coalesce('.' || e.jkey, ''));
ROLLBACK;
