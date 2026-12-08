-- H10 (Entry 156): READ ONLY survey of the tester pair "[Tester] Công ty du lịch" / "Xưởng mây tre Vĩnh Lạc".
-- Finds the one Agency and the one Provider by exact name (0 or more than 1 match: stops and lists similar names), prints who they are, the bookings,
-- and how many rows of each table h10_tester_delete.sql would delete. Nothing is written (only TEMP tables, rolled back).
-- Run from the repository root with the owner connection of the target database loaded in PG* (see docs/build/prod-h10-xoa-tester.md):
--   psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h10_tester_survey.sql
-- Other names: -v agency_name='…' -v provider_name='…'
\set ON_ERROR_STOP on
\pset null '(none)'
BEGIN; -- not READ ONLY: a read-only transaction cannot create the TEMP tables. Only TEMP tables are written, and it ends in ROLLBACK.
\ir h10_tester_sets.sql

\echo
\echo '== The pair (check this is the pair you mean before deleting) =='
SELECT a.agency_id, a.company_name, ua.email AS agency_user_email, ua.account_status AS agency_user_status
FROM h10_p p JOIN public.agency_profiles a ON a.agency_id = p.agency_id JOIN public.user_accounts ua ON ua.user_id = a.user_id;
SELECT p.provider_id, (SELECT string_agg(DISTINCT v.business_name, ' / ') FROM public.provider_profile_versions v WHERE v.provider_id = p.provider_id) AS business_names,
       up.email AS provider_user_email, up.account_status AS provider_user_status
FROM h10_p h JOIN public.provider_profiles p ON p.provider_id = h.provider_id JOIN public.user_accounts up ON up.user_id = p.user_id;

\echo
\echo '== Rows that h10_tester_delete.sql would delete (the delete prints the same table next to what it really deleted) =='
SELECT tbl, n AS rows_to_delete FROM h10_expect ORDER BY ord;

\echo
\echo '== Rows KEPT on purpose =='
SELECT 'audit_logs about these chats/bookings (kept: decision 08/12)' AS what,
       count(*) AS rows FROM public.audit_logs WHERE (target_type = 'chat_session' AND target_id IN (SELECT chat_session_id FROM h10_cs))
                                                   OR (target_type = 'booking' AND target_id IN (SELECT booking_id FROM h10_bk));
SELECT 'stored_files used by a tester attachment AND somewhere else (kept: shared)' AS what, count(*) AS rows FROM h10_files_shared;

\echo
\echo '== Rows pointing INTO the pair from outside it (must all be 0, otherwise the delete stops) =='
SELECT kind, n FROM h10_stray ORDER BY kind;

\echo
\echo '== Bookings of the pair (booking id, start date, status) =='
SELECT b.booking_id, to_char(b.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI') AS start_vn, b.status
FROM public.bookings b WHERE b.booking_id IN (SELECT booking_id FROM h10_bk) ORDER BY b.start_at, b.booking_id;

\echo
\echo '== Files of the messages that will lose their stored_files row (the objects stay in Supabase Storage: note these keys in the build-log) =='
SELECT count(*) AS files FROM h10_files;
SELECT f.storage_key, f.file_size_bytes FROM public.stored_files f WHERE f.file_id IN (SELECT file_id FROM h10_files) ORDER BY f.storage_key;
ROLLBACK;
