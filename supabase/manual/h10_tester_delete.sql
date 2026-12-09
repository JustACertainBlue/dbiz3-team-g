-- H10 (Entry 156): delete every conversation, message, booking and attached data between "[Tester] Công ty du lịch" and
-- "Xưởng mây tre Vĩnh Lạc". Accounts, profiles, Experiences, slots, AI matching / Explore data and audit_logs are NOT touched.
-- ONE transaction, lock_timeout 5 s. By default it ends in ROLLBACK (dry run: it really deletes, checks everything, then undoes it).
-- It COMMITs only with  -v apply=1 .
-- Run from the repository root with the OWNER connection (it must ALTER TABLE chat_messages, see below):
--   psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h10_tester_delete.sql                 (dry run)
--   psql -X -v ON_ERROR_STOP=1 -v apply=1 -f supabase/manual/h10_tester_delete.sql      (real)
-- Stops (nothing deleted) when: the names match 0 or more than 1 row; a row OUTSIDE the pair points into it (h10_stray, see the survey);
-- a table deletes a different number of rows than it counted; any row of the pair is left after the deletes.
-- Undo: backup first with h10_tester_backup.sh, then h10_tester_restore.sql.
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply 0
\endif
\pset null '(none)'

BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Find the pair, then take the application's own advisory locks (lock-keys.ts order: provider, booking, pair, chat), so no write of
--    the app can interleave. Keys are hashed exactly like AsyncPostgresStore.lock: hashtextextended('hab:'||key, 0).
\ir h10_tester_sets.sql
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:provider:' || provider_id, 0))) AS provider_lock FROM h10_p;
DROP TABLE IF EXISTS h10_stray, h10_expect, h10_files_shared, h10_files, h10_att, h10_hist, h10_msg, h10_qr, h10_bk, h10_cs, h10_p;
\ir h10_tester_sets.sql
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:booking:' || booking_id, 0))) AS booking_locks FROM (SELECT booking_id FROM h10_bk ORDER BY booking_id::text) s;
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:pair:' || agency_id || ':' || provider_id, 0))) AS pair_lock FROM h10_p;
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:chat:' || chat_session_id, 0))) AS chat_locks FROM (SELECT chat_session_id FROM h10_cs ORDER BY chat_session_id::text) s;
DROP TABLE IF EXISTS h10_stray, h10_expect, h10_files_shared, h10_files, h10_att, h10_hist, h10_msg, h10_qr, h10_bk, h10_cs, h10_p;
\ir h10_tester_sets.sql

\echo
\echo '== Pair =='
SELECT p.agency_id, p.provider_id FROM h10_p p;

-- 2. Refuse when something outside the pair points into it.
DO $do$
DECLARE bad text;
BEGIN
  SELECT string_agg(kind || ': ' || n, E'\n  ') INTO bad FROM h10_stray WHERE n > 0;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION E'H10: stray rows point into the tester pair; nothing was deleted. Decide with Khánh Linh:\n  %', bad;
  END IF;
END
$do$;

-- 3. chat_sessions.booking_id and bookings.source_chat_session_id point at each other with ON DELETE RESTRICT, which is checked at once even
--    though the constraint is DEFERRABLE. So the bookings of the pair first lose their pointer to the chats (they are deleted below anyway).
SET CONSTRAINTS ALL DEFERRED;
-- chat_messages has a BEFORE UPDATE OR DELETE trigger that refuses every change ("Chat messages are immutable"). Switch it off for THIS
-- transaction only (a rollback or a commit below re-enables it: DDL is transactional); that needs the table owner.
ALTER TABLE public.chat_messages DISABLE TRIGGER chat_message_immutable_trg;

CREATE TEMP TABLE h10_result(ord integer, tbl text, expected bigint, deleted bigint);
UPDATE public.bookings SET source_chat_session_id = NULL WHERE booking_id IN (SELECT booking_id FROM h10_bk) AND source_chat_session_id IS NOT NULL;

WITH d AS (DELETE FROM public.chat_participants WHERE chat_session_id IN (SELECT chat_session_id FROM h10_cs) RETURNING 1)
  INSERT INTO h10_result SELECT e.ord, e.tbl, e.n, (SELECT count(*) FROM d) FROM h10_expect e WHERE e.tbl = 'chat_participants';
WITH d AS (DELETE FROM public.chat_attachments WHERE attachment_id IN (SELECT attachment_id FROM h10_att) RETURNING 1)
  INSERT INTO h10_result SELECT e.ord, e.tbl, e.n, (SELECT count(*) FROM d) FROM h10_expect e WHERE e.tbl = 'chat_attachments';
WITH d AS (DELETE FROM public.chat_messages WHERE message_id IN (SELECT message_id FROM h10_msg) RETURNING 1)
  INSERT INTO h10_result SELECT e.ord, e.tbl, e.n, (SELECT count(*) FROM d) FROM h10_expect e WHERE e.tbl = 'chat_messages';
WITH d AS (DELETE FROM public.chat_sessions WHERE chat_session_id IN (SELECT chat_session_id FROM h10_cs) RETURNING 1)
  INSERT INTO h10_result SELECT e.ord, e.tbl, e.n, (SELECT count(*) FROM d) FROM h10_expect e WHERE e.tbl = 'chat_sessions';
WITH d AS (DELETE FROM public.booking_status_history WHERE history_id IN (SELECT history_id FROM h10_hist) RETURNING 1)
  INSERT INTO h10_result SELECT e.ord, e.tbl, e.n, (SELECT count(*) FROM d) FROM h10_expect e WHERE e.tbl = 'booking_status_history';
WITH d AS (DELETE FROM public.bookings WHERE booking_id IN (SELECT booking_id FROM h10_bk) RETURNING 1)
  INSERT INTO h10_result SELECT e.ord, e.tbl, e.n, (SELECT count(*) FROM d) FROM h10_expect e WHERE e.tbl = 'bookings';
WITH d AS (DELETE FROM public.quote_requests WHERE quote_request_id IN (SELECT quote_request_id FROM h10_qr) RETURNING 1)
  INSERT INTO h10_result SELECT e.ord, e.tbl, e.n, (SELECT count(*) FROM d) FROM h10_expect e WHERE e.tbl = 'quote_requests';
WITH d AS (DELETE FROM public.stored_files WHERE file_id IN (SELECT file_id FROM h10_files) RETURNING 1)
  INSERT INTO h10_result SELECT e.ord, e.tbl, e.n, (SELECT count(*) FROM d) FROM h10_expect e WHERE e.tbl = 'stored_files';

ALTER TABLE public.chat_messages ENABLE TRIGGER chat_message_immutable_trg;
SET CONSTRAINTS ALL IMMEDIATE;

\echo
\echo '== Deleted (table | counted before | deleted) =='
SELECT tbl, expected, deleted FROM h10_result ORDER BY ord;

DO $do$
DECLARE bad text;
BEGIN
  SELECT string_agg(tbl || ' counted ' || expected || ' deleted ' || deleted, '; ') INTO bad FROM h10_result WHERE expected <> deleted;
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'H10: deleted rows differ from the count (%). Rolled back.', bad; END IF;
  IF (SELECT count(*) FROM h10_result) <> 8 THEN RAISE EXCEPTION 'H10: expected 8 delete steps, ran %.', (SELECT count(*) FROM h10_result); END IF;
END
$do$;

-- 4. Nothing of the pair may be left. Recompute the sets inside the transaction: every count must now be 0.
DROP TABLE IF EXISTS h10_stray, h10_expect, h10_files_shared, h10_files, h10_att, h10_hist, h10_msg, h10_qr, h10_bk, h10_cs, h10_p;
\ir h10_tester_sets.sql
\echo
\echo '== Left after the delete (must all be 0) =='
SELECT tbl, n AS rows_left FROM h10_expect ORDER BY ord;
DO $do$
BEGIN
  IF (SELECT coalesce(sum(n), 0) FROM h10_expect) <> 0 THEN RAISE EXCEPTION 'H10: rows of the pair are left after the delete. Rolled back.'; END IF;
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
