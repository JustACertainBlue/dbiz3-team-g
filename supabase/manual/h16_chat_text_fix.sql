-- H16 (Entry 165): rewrite the sample text in chat_messages.text and booking_status_history.reason into natural Vietnamese.
-- Only the three exact forms (a, b, c) in h16_chat_text_sets.sql are rewritten; only the columns "text" / "reason" change (message_id, sender, sent_at, order, row counts stay).
-- ONE transaction. By default it ends in ROLLBACK (dry run: it really updates, checks everything, then undoes it). It COMMITs only with  -v apply=1 .
-- Optional guards: -v expect_msgs=283 -v expect_reasons=7  (stop when the number of rows to change differs).
-- Run from the repository root with the OWNER connection (it must disable the trigger chat_message_immutable_trg inside the transaction):
--   psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h16_chat_text_fix.sql                 (dry run)
--   psql -X -v ON_ERROR_STOP=1 -v apply=1 -f supabase/manual/h16_chat_text_fix.sql      (real)
-- Stops (nothing changed) when: stray sample-like text exists; a form-b message was not sent by a Tour_Agency user or has no experience name; a reason has no rule;
-- the rows updated differ from the count; sample-like text is left afterwards. Undo: h16_chat_text_backup.sh before, h16_chat_text_restore.sql after.
\set ON_ERROR_STOP on
\if :{?apply}
\else
\set apply 0
\endif
\if :{?expect_msgs}
\else
\set expect_msgs -1
\endif
\if :{?expect_reasons}
\else
\set expect_reasons -1
\endif
\pset null '(none)'
BEGIN;
SET LOCAL lock_timeout = '5s';
SELECT set_config('h16.expect_msgs', :'expect_msgs', true), set_config('h16.expect_reasons', :'expect_reasons', true);

-- 1. Take the application's advisory locks (lock-keys.ts order: booking, pair, chat), hashed like AsyncPostgresStore.lock: hashtextextended('hab:'||key, 0).
\ir h16_chat_text_sets.sql
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:booking:' || booking_id, 0))) AS booking_locks
FROM (SELECT booking_id FROM h16_rsn UNION SELECT booking_id FROM h16_msg WHERE booking_id IS NOT NULL ORDER BY 1) s;
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:pair:' || agency_id || ':' || provider_id, 0))) AS pair_locks
FROM (SELECT DISTINCT agency_id, provider_id FROM public.chat_sessions WHERE chat_session_id IN (SELECT chat_session_id FROM h16_msg) ORDER BY 1, 2) s;
SELECT count(pg_advisory_xact_lock(hashtextextended('hab:chat:' || chat_session_id, 0))) AS chat_locks
FROM (SELECT DISTINCT chat_session_id FROM h16_msg ORDER BY 1) s;
-- the sets were computed before the locks: recompute them now that nothing can interleave
DROP TABLE h16_rsn, h16_new, h16_stray, h16_msg;
\ir h16_chat_text_sets.sql

-- 2. Refuse what we do not understand.
DO $do$
DECLARE n integer; bad text;
BEGIN
  SELECT count(*) INTO n FROM h16_stray;
  IF n > 0 THEN RAISE EXCEPTION 'H16: % message(s) look like sample text but match neither exact form (see the survey, section 2). Nothing was changed.', n; END IF;
  SELECT count(*) INTO n FROM h16_new WHERE form = 'b' AND sender_role IS DISTINCT FROM 'Tour_Agency';
  IF n > 0 THEN RAISE EXCEPTION 'H16: % form-b message(s) were not sent by a Tour_Agency user. Nothing was changed.', n; END IF;
  SELECT count(*) INTO n FROM h16_new WHERE new_text IS NULL;
  IF n > 0 THEN RAISE EXCEPTION 'H16: % message(s) have no experience name to build the sentence. Nothing was changed.', n; END IF;
  SELECT count(*) INTO n FROM h16_rsn WHERE new_reason IS NULL;
  IF n > 0 THEN RAISE EXCEPTION 'H16: % booking reason(s) have no replacement rule. Nothing was changed.', n; END IF;
  SELECT count(*) INTO n FROM h16_new WHERE new_text ~* 'demo|giả lập|yêu cầu mẫu|giao dịch thật' OR new_text ~ 'Xưởng [0-9]+';
  IF n > 0 THEN RAISE EXCEPTION 'H16: % new sentence(s) would still contain sample text. Nothing was changed.', n; END IF;
  SELECT count(*) INTO n FROM h16_msg;
  IF current_setting('h16.expect_msgs') <> '-1' AND n <> current_setting('h16.expect_msgs')::integer THEN
    RAISE EXCEPTION 'H16: % message(s) to change, expected %. Nothing was changed.', n, current_setting('h16.expect_msgs'); END IF;
  SELECT count(*) INTO n FROM h16_rsn;
  IF current_setting('h16.expect_reasons') <> '-1' AND n <> current_setting('h16.expect_reasons')::integer THEN
    RAISE EXCEPTION 'H16: % reason(s) to change, expected %. Nothing was changed.', n, current_setting('h16.expect_reasons'); END IF;
  SELECT count(*) INTO n FROM h16_msg;
  IF n = 0 AND (SELECT count(*) FROM h16_rsn) = 0 THEN RAISE NOTICE 'H16: nothing to change.'; END IF;
END
$do$;

-- 3. Update. chat_messages has a BEFORE UPDATE OR DELETE trigger that refuses every change; switch it off here and ON again before the end (needs the table owner).
ALTER TABLE public.chat_messages DISABLE TRIGGER chat_message_immutable_trg;
CREATE TEMP TABLE h16_done(tbl text, planned bigint, changed bigint);
WITH u AS (UPDATE public.chat_messages m SET text = n.new_text FROM h16_new n WHERE m.message_id = n.message_id AND m.text = n.old_text RETURNING 1)
  INSERT INTO h16_done SELECT 'chat_messages', (SELECT count(*) FROM h16_msg), (SELECT count(*) FROM u);
ALTER TABLE public.chat_messages ENABLE TRIGGER chat_message_immutable_trg;
WITH u AS (UPDATE public.booking_status_history h SET reason = r.new_reason FROM h16_rsn r WHERE h.history_id = r.history_id AND h.reason = r.old_reason RETURNING 1)
  INSERT INTO h16_done SELECT 'booking_status_history', (SELECT count(*) FROM h16_rsn), (SELECT count(*) FROM u);

\echo
\echo '== Changed (table | planned | changed) =='
SELECT tbl, planned, changed FROM h16_done ORDER BY tbl;
DO $do$
DECLARE n integer;
BEGIN
  IF EXISTS (SELECT 1 FROM h16_done WHERE planned <> changed) THEN RAISE EXCEPTION 'H16: rows changed differ from the count. Rolled back.'; END IF;
  SELECT count(*) INTO n FROM public.chat_messages WHERE text ~* 'demo|giả lập|yêu cầu mẫu|giao dịch thật' OR text ~ 'Xưởng [0-9]+';
  IF n > 0 THEN RAISE EXCEPTION 'H16: % chat message(s) still hold sample text after the update. Rolled back.', n; END IF;
  SELECT count(*) INTO n FROM public.booking_status_history WHERE reason ~* 'demo|giả lập|yêu cầu mẫu|giao dịch thật';
  IF n > 0 THEN RAISE EXCEPTION 'H16: % booking reason(s) still hold sample text after the update. Rolled back.', n; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.chat_messages'::regclass AND tgname = 'chat_message_immutable_trg' AND tgenabled = 'O') THEN
    RAISE EXCEPTION 'H16: the immutable trigger is not enabled again. Rolled back.'; END IF;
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
