-- H16 (Entry 165): UNDO of h16_chat_text_fix.sql. Puts back the old text from the CSV files written by h16_chat_text_backup.sh.
--   psql -X -v ON_ERROR_STOP=1 -v dir=/path/to/backup/folder -f supabase/manual/h16_chat_text_restore.sql
-- OWNER connection (switches the immutable trigger off inside the transaction). ONE transaction. A row is restored only while it still holds the text the fix wrote
-- (new_text in the backup); a row someone changed since is skipped and reported, and the transaction stops when any row is skipped.
\set ON_ERROR_STOP on
\if :{?dir}
\else
DO $do$ BEGIN RAISE EXCEPTION 'H16 restore: pass -v dir=<the folder h16_chat_text_backup.sh wrote>'; END $do$;
\endif
\cd :dir
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TEMP TABLE h16_bk_msg(message_id uuid, old_text text, new_text text);
CREATE TEMP TABLE h16_bk_rsn(history_id uuid, old_reason text, new_reason text);
\copy h16_bk_msg FROM 'h16_chat_messages.csv' CSV HEADER
\copy h16_bk_rsn FROM 'h16_booking_status_history.csv' CSV HEADER
ALTER TABLE public.chat_messages DISABLE TRIGGER chat_message_immutable_trg;
CREATE TEMP TABLE h16_back(tbl text, expected bigint, restored bigint);
WITH u AS (UPDATE public.chat_messages m SET text = b.old_text FROM h16_bk_msg b WHERE m.message_id = b.message_id AND m.text = b.new_text RETURNING 1)
  INSERT INTO h16_back SELECT 'chat_messages', (SELECT count(*) FROM h16_bk_msg), (SELECT count(*) FROM u);
ALTER TABLE public.chat_messages ENABLE TRIGGER chat_message_immutable_trg;
WITH u AS (UPDATE public.booking_status_history h SET reason = b.old_reason FROM h16_bk_rsn b WHERE h.history_id = b.history_id AND h.reason = b.new_reason RETURNING 1)
  INSERT INTO h16_back SELECT 'booking_status_history', (SELECT count(*) FROM h16_bk_rsn), (SELECT count(*) FROM u);
SELECT tbl, expected, restored FROM h16_back ORDER BY tbl;
DO $do$ BEGIN
  IF EXISTS (SELECT 1 FROM h16_back WHERE expected <> restored) THEN RAISE EXCEPTION 'H16 restore: some rows no longer hold the text the fix wrote. Nothing was restored.'; END IF;
END $do$;
COMMIT;
\echo 'restore: COMMIT'
