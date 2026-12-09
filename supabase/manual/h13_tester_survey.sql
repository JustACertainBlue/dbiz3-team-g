-- H13 (Entry 163): READ ONLY survey of (A) every tester Agency and the chats / bookings / quotes it has with ANY workshop, and (B) the accounts
-- whose "Chức danh" still holds the fixture text. Nothing is written (only TEMP tables, rolled back).
-- Run from the repository root with the owner connection of the target database loaded in PG* (see docs/build/prod-h13-don-du-lieu-test.md):
--   psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h13_tester_survey.sql
\set ON_ERROR_STOP on
\pset null '(none)'
BEGIN; -- not READ ONLY: a read-only transaction cannot create the TEMP tables. Only TEMP tables are written, and it ends in ROLLBACK.
\ir h13_tester_sets.sql
\ir h13_title_sets.sql

\echo
\echo '== A1. Tester Agencies that match (check this list BEFORE deleting; a real company here is a bug in the rule) =='
SELECT a.agency_id, a.company_name, ua.email AS user_email, ua.full_name AS user_full_name, ua.account_status,
       (SELECT count(*) FROM public.chat_sessions c WHERE c.agency_id = a.agency_id) AS chats,
       (SELECT count(*) FROM public.bookings b WHERE b.agency_id = a.agency_id) AS bookings,
       (SELECT count(*) FROM public.quote_requests q WHERE q.agency_id = a.agency_id) AS quotes
FROM h13_ag g JOIN public.agency_profiles a ON a.agency_id = g.agency_id JOIN public.user_accounts ua ON ua.user_id = a.user_id
ORDER BY a.company_name, a.agency_id;
SELECT count(*) AS tester_agencies FROM h13_ag;

\echo
\echo '== A2. Per workshop: rows with tester Agencies that would be deleted =='
SELECT w.provider_id,
       (SELECT string_agg(DISTINCT v.business_name, ' / ') FROM public.provider_profile_versions v WHERE v.provider_id = w.provider_id) AS workshop,
       (SELECT count(*) FROM public.chat_sessions c WHERE c.provider_id = w.provider_id AND c.chat_session_id IN (SELECT chat_session_id FROM h13_cs)) AS chats,
       (SELECT count(*) FROM public.chat_messages m JOIN public.chat_sessions c USING (chat_session_id) WHERE c.provider_id = w.provider_id AND m.message_id IN (SELECT message_id FROM h13_msg)) AS messages,
       (SELECT count(*) FROM public.bookings b WHERE b.provider_id = w.provider_id AND b.booking_id IN (SELECT booking_id FROM h13_bk)) AS bookings,
       (SELECT count(*) FROM public.quote_requests q JOIN public.experiences e USING (experience_id) WHERE e.provider_id = w.provider_id AND q.quote_request_id IN (SELECT quote_request_id FROM h13_qr)) AS quotes
FROM h13_ws w ORDER BY workshop, w.provider_id;

\echo
\echo '== A3. Rows per table that h13_tester_delete.sql would delete (the delete prints the same table next to what it really deleted) =='
SELECT tbl, n AS rows_to_delete FROM h13_expect ORDER BY ord;

\echo
\echo '== A4. Rows KEPT on purpose =='
SELECT 'audit_logs about these chats/bookings (kept)' AS what,
       count(*) AS rows FROM public.audit_logs WHERE (target_type = 'chat_session' AND target_id IN (SELECT chat_session_id FROM h13_cs))
                                                   OR (target_type = 'booking' AND target_id IN (SELECT booking_id FROM h13_bk));
SELECT 'stored_files used by a tester attachment AND somewhere else (kept: shared)' AS what, count(*) AS rows FROM h13_files_shared;

\echo
\echo '== A5. Rows of a NON-tester Agency pointing INTO the set (must all be 0, otherwise the delete stops) =='
SELECT kind, n FROM h13_stray ORDER BY kind;

\echo
\echo '== A6. Files that will lose their stored_files row (the objects stay in Supabase Storage: note these keys in the build-log) =='
SELECT count(*) AS files FROM h13_files;
SELECT f.storage_key, f.file_size_bytes FROM public.stored_files f WHERE f.file_id IN (SELECT file_id FROM h13_files) ORDER BY f.storage_key;

\echo
\echo '== B1. Accounts whose title holds the fixture text, by role (h13_title_fix.sql changes only these rows) =='
SELECT role_code, admin_type, new_title AS will_become, count(*) AS accounts FROM h13_ttl GROUP BY role_code, admin_type, new_title ORDER BY 1, 2;
SELECT count(*) AS accounts_total FROM h13_ttl;
\echo '== B2. DISTINCT title that would be replaced =='
SELECT old_title, count(*) AS accounts FROM h13_ttl GROUP BY old_title ORDER BY 2 DESC, 1;
\echo '== B3. For comparison: every title in use (a real title is never touched) =='
SELECT title, count(*) AS accounts FROM public.user_accounts GROUP BY title ORDER BY 2 DESC, 1 NULLS LAST;
ROLLBACK;
