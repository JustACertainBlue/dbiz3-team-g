-- H21 survey (READ ONLY): what h21_contacts_apply.sql would change. Prints provider_id, version, field and label only,
-- never a phone number or an e-mail. Runs inside a transaction that ends in ROLLBACK (only temp tables are written).
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v csv="$HOME/Desktop/xuong-lien-he.csv" -f supabase/manual/h21_contacts_survey.sql
-- Note versions_to_change: h21_contacts_apply.sql -v apply=1 needs it as -v expect=<n>.
\set ON_ERROR_STOP on
BEGIN;
\ir h21_contacts_rules.sql
\ir h21_contacts_load.sql
\ir h21_contacts_plan.sql

\echo '== H21 S1: CSV rows, workshops with a working version =='
SELECT (SELECT count(*) FROM h21_csv) AS csv_rows, (SELECT count(*) FROM h21_pub) AS published_versions, (SELECT count(*) FROM h21_work) AS working_versions;

\echo '== H21 S2: fields per label (cong_khai = published version, dang_lam = working version) =='
SELECT kind, field, label, count(*) AS n FROM h21_plan GROUP BY kind, field, label ORDER BY kind, field, label;

\echo '== H21 S3: versions to change (use as -v expect=<n> for apply=1) =='
SELECT count(*) AS versions_to_change FROM h21_target;

\echo '== H21 S4: workshops that must fill in the phone / e-mail again when they next save their profile (fake removed, no new value) =='
SELECT 'phai_dien_lai' AS nhom,
  count(DISTINCT provider_id) FILTER (WHERE field = 'phone_number') AS phai_dien_lai_sdt,
  count(DISTINCT provider_id) FILTER (WHERE field = 'business_email') AS phai_dien_lai_email,
  count(DISTINCT provider_id) AS phai_dien_lai_xuong
FROM h21_plan WHERE kind = 'cong_khai' AND label = 'xoa_gia';

\echo '== H21 S5: every field that changes or is kept by choice (no values) =='
SELECT provider_id, kind, version_no, field, label FROM h21_plan
WHERE label IN ('thay', 'xoa_gia', 'giu_xuong_tu_doi', 'khong_ban_cong_khai')
ORDER BY provider_id COLLATE "C", kind, field;
ROLLBACK;
