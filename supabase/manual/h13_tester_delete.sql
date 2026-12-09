-- H13 (Entry 163): delete every conversation, message, booking and quote request between ANY tester Tour Agency (rules of #349, Agency side only,
-- see h13_tester_sets.sql) and ANY workshop, including messages the workshop wrote in those chats. Accounts, profiles, Experiences, slots,
-- AI matching / Explore data, audit_logs and Supabase Storage objects are NOT touched. Same steps and safeguards as H10.
-- ONE transaction, lock_timeout 5 s. By default it ends in ROLLBACK (dry run: it really deletes, checks everything, then undoes it).
-- It COMMITs only with  -v apply=1 .
-- Run from the repository root with the OWNER connection (it must ALTER TABLE chat_messages, see below):
--   psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h13_tester_delete.sql                 (dry run)
--   psql -X -v ON_ERROR_STOP=1 -v apply=1 -f supabase/manual/h13_tester_delete.sql      (real)
-- Stops (nothing deleted) when: no tester Agency matches; a row of a NON-tester Agency or a notification points into the set (h13_stray, see the survey);
-- a table deletes a different number of rows than it counted; any row of the set is left after the deletes.
-- Undo: backup first with h13_tester_backup.sh, then h13_tester_restore.sql.
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply 0
\endif
\pset null '(none)'

BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Find the tester Agencies and their workshops, then take the application's own advisory locks (lock-keys.ts order: provider, booking, pair, chat), so no write of
--    the app can interleave. Keys are hashed exactly like AsyncPostgresStore.lock: hashtextextended('hab:'||key, 0).
\ir h13_tester_sets.sql
DO $do$ BEGIN IF NOT EXISTS (SELECT 1 FROM h13_ag) THEN RAISE EXCEPTION 'H13: no tester Agency matches the rule; nothing to delete.'; END IF; END $do$;
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:provider:' || provider_id, 0))) AS provider_locks FROM (SELECT provider_id FROM h13_ws ORDER BY provider_id::text) s;
DROP TABLE IF EXISTS h13_stray, h13_expect, h13_files_shared, h13_files, h13_att, h13_hist, h13_msg, h13_qr, h13_bk, h13_cs, h13_ws, h13_ag;
\ir h13_tester_sets.sql
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:booking:' || booking_id, 0))) AS booking_locks FROM (SELECT booking_id FROM h13_bk ORDER BY booking_id::text) s;
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:pair:' || agency_id || ':' || provider_id, 0))) AS pair_locks
FROM (SELECT DISTINCT agency_id, provider_id FROM public.chat_sessions WHERE chat_session_id IN (SELECT chat_session_id FROM h13_cs)
      UNION SELECT agency_id, provider_id FROM public.bookings WHERE booking_id IN (SELECT booking_id FROM h13_bk)) s;
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:chat:' || chat_session_id, 0))) AS chat_locks FROM (SELECT chat_session_id FROM h13_cs ORDER BY chat_session_id::text) s;
DROP TABLE IF EXISTS h13_stray, h13_expect, h13_files_shared, h13_files, h13_att, h13_hist, h13_msg, h13_qr, h13_bk, h13_cs, h13_ws, h13_ag;
\ir h13_tester_sets.sql

\echo
\echo '== Tester Agencies =='
SELECT g.agency_id, g.company_name FROM h13_ag g ORDER BY g.company_name;

-- 2. Refuse when something of a non-tester Agency points into the set.
DO $do$
DECLARE bad text;
BEGIN
  SELECT string_agg(kind || ': ' || n, E'\n  ') INTO bad FROM h13_stray WHERE n > 0;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION E'H13: stray rows point into the tester data; nothing was deleted. Decide with Khánh Linh:\n  %', bad;
  END IF;
END
$do$;

-- 3. chat_sessions.booking_id and bookings.source_chat_session_id point at each other with ON DELETE RESTRICT, which is checked at once even
--    though the constraint is DEFERRABLE. So the bookings of the tester Agencies first lose their pointer to the chats (they are deleted below anyway).
SET CONSTRAINTS ALL DEFERRED;
-- chat_messages has a BEFORE UPDATE OR DELETE trigger that refuses every change ("Chat messages are immutable"). Switch it off for THIS
-- transaction only (a rollback or a commit below re-enables it: DDL is transactional); that needs the table owner.
ALTER TABLE public.chat_messages DISABLE TRIGGER chat_message_immutable_trg;

CREATE TEMP TABLE h13_result(ord integer, tbl text, expected bigint, deleted bigint);
UPDATE public.bookings SET source_chat_session_id = NULL WHERE booking_id IN (SELECT booking_id FROM h13_bk) AND source_chat_session_id IS NOT NULL;

WITH d AS (DELETE FROM public.chat_participants WHERE chat_session_id IN (SELECT chat_session_id FROM h13_cs) RETURNING 1)
  INSERT INTO h13_result SELECT e.ord, e.tbl, e.n, (SELECT count(*) FROM d) FROM h13_expect e WHERE e.tbl = 'chat_participants';
WITH d AS (DELETE FROM public.chat_attachments WHERE attachment_id IN (SELECT attachment_id FROM h13_att) RETURNING 1)
  INSERT INTO h13_result SELECT e.ord, e.tbl, e.n, (SELECT count(*) FROM d) FROM h13_expect e WHERE e.tbl = 'chat_attachments';
WITH d AS (DELETE FROM public.chat_messages WHERE message_id IN (SELECT message_id FROM h13_msg) RETURNING 1)
  INSERT INTO h13_result SELECT e.ord, e.tbl, e.n, (SELECT count(*) FROM d) FROM h13_expect e WHERE e.tbl = 'chat_messages';
WITH d AS (DELETE FROM public.chat_sessions WHERE chat_session_id IN (SELECT chat_session_id FROM h13_cs) RETURNING 1)
  INSERT INTO h13_result SELECT e.ord, e.tbl, e.n, (SELECT count(*) FROM d) FROM h13_expect e WHERE e.tbl = 'chat_sessions';
WITH d AS (DELETE FROM public.booking_status_history WHERE history_id IN (SELECT history_id FROM h13_hist) RETURNING 1)
  INSERT INTO h13_result SELECT e.ord, e.tbl, e.n, (SELECT count(*) FROM d) FROM h13_expect e WHERE e.tbl = 'booking_status_history';
WITH d AS (DELETE FROM public.bookings WHERE booking_id IN (SELECT booking_id FROM h13_bk) RETURNING 1)
  INSERT INTO h13_result SELECT e.ord, e.tbl, e.n, (SELECT count(*) FROM d) FROM h13_expect e WHERE e.tbl = 'bookings';
WITH d AS (DELETE FROM public.quote_requests WHERE quote_request_id IN (SELECT quote_request_id FROM h13_qr) RETURNING 1)
  INSERT INTO h13_result SELECT e.ord, e.tbl, e.n, (SELECT count(*) FROM d) FROM h13_expect e WHERE e.tbl = 'quote_requests';
WITH d AS (DELETE FROM public.stored_files WHERE file_id IN (SELECT file_id FROM h13_files) RETURNING 1)
  INSERT INTO h13_result SELECT e.ord, e.tbl, e.n, (SELECT count(*) FROM d) FROM h13_expect e WHERE e.tbl = 'stored_files';

ALTER TABLE public.chat_messages ENABLE TRIGGER chat_message_immutable_trg;
SET CONSTRAINTS ALL IMMEDIATE;

\echo
\echo '== Deleted (table | counted before | deleted) =='
SELECT tbl, expected, deleted FROM h13_result ORDER BY ord;

DO $do$
DECLARE bad text;
BEGIN
  SELECT string_agg(tbl || ' counted ' || expected || ' deleted ' || deleted, '; ') INTO bad FROM h13_result WHERE expected <> deleted;
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'H13: deleted rows differ from the count (%). Rolled back.', bad; END IF;
  IF (SELECT count(*) FROM h13_result) <> 8 THEN RAISE EXCEPTION 'H13: expected 8 delete steps, ran %.', (SELECT count(*) FROM h13_result); END IF;
END
$do$;

-- 4. Nothing of the tester Agencies may be left. Recompute the sets inside the transaction: every count must now be 0.
DROP TABLE IF EXISTS h13_stray, h13_expect, h13_files_shared, h13_files, h13_att, h13_hist, h13_msg, h13_qr, h13_bk, h13_cs, h13_ws, h13_ag;
\ir h13_tester_sets.sql
\echo
\echo '== Left after the delete (must all be 0) =='
SELECT tbl, n AS rows_left FROM h13_expect ORDER BY ord;
DO $do$
BEGIN
  IF (SELECT coalesce(sum(n), 0) FROM h13_expect) <> 0 THEN RAISE EXCEPTION 'H13: rows of the tester Agencies are left after the delete. Rolled back.'; END IF;
END
$do$;

\if :apply
\echo
\echo 'apply=1: COMMIT'
COMMIT;
\else
\echo
\echo 'DRY RUN: ROLLBACK (nothing was changed). Run again with -v apply=1 to delete for real.'
ROLLBACK;
\endif
