-- H13 (Entry 156): UNDO of h13_tester_delete.sql. Loads the CSV files written by h13_tester_backup.sh back into the tables.
-- Run from the repository root with the OWNER connection, after the delete and before anyone re-creates the same data:
--   psql -X -v ON_ERROR_STOP=1 -v dir=/path/to/backup/folder -f supabase/manual/h13_tester_restore.sql
-- ONE transaction. It stops, and changes nothing, when a row already exists (a second run, or the data was re-created), when a booking now
-- overlaps another booking of the same Experience slot (exclusion constraint / capacity trigger), or when an Agency–workshop pair got a new Active chat
-- (chat_one_active_pair_uq). It prints "COPY n" per table: compare with the counts the backup printed.
-- The CSV columns are positional: restore with the same schema version that made the backup (no migration in between).
-- Not restored (never deleted): audit_logs. The title change of part B has its own undo: h13_title_restore.sql. Not restored: objects in Supabase Storage (never deleted either).
\set ON_ERROR_STOP on
\if :{?dir}
\else
DO $do$ BEGIN RAISE EXCEPTION 'H13 restore: pass -v dir=<the folder h13_tester_backup.sh wrote>'; END $do$;
\endif

-- \copy does not expand variables, so go to the folder and read the files by their plain names.
\cd :dir
BEGIN;
SET LOCAL lock_timeout = '5s';
-- the INSERT side of bookings <-> chat_sessions (and chat_messages) points both ways; check it at the end
SET CONSTRAINTS ALL DEFERRED;

\copy public.stored_files FROM 'h13_stored_files.csv' CSV HEADER
\copy public.quote_requests FROM 'h13_quote_requests.csv' CSV HEADER
\copy public.bookings FROM 'h13_bookings.csv' CSV HEADER
\copy public.chat_sessions FROM 'h13_chat_sessions.csv' CSV HEADER
\copy public.chat_messages FROM 'h13_chat_messages.csv' CSV HEADER
\copy public.chat_participants FROM 'h13_chat_participants.csv' CSV HEADER
\copy public.chat_attachments FROM 'h13_chat_attachments.csv' CSV HEADER
\copy public.booking_status_history FROM 'h13_booking_status_history.csv' CSV HEADER

SET CONSTRAINTS ALL IMMEDIATE;
COMMIT;
\echo 'restore: COMMIT'
