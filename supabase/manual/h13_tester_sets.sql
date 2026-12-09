-- H13 (Entry 163). Shared by h13_tester_survey.sql, h13_tester_delete.sql and h13_tester_backup.sh. NOT run on its own.
-- Generalises H10 (one tester pair) to EVERY tester Tour Agency and EVERY workshop. Builds, as TEMP tables, every row that belongs to a tester Agency:
--   h13_ag     tester Agencies (rules of #349, Agency side only: company_name, user full_name or e-mail; the workshop name is NOT used)
--   h13_cs     chat_sessions of those Agencies (any workshop)     h13_bk   bookings of those Agencies (any workshop, any status)
--   h13_qr     quote_requests of those Agencies (any workshop)    h13_msg  chat_messages of those chats (also those written by the workshop)
--   h13_att    chat_attachments of those messages                 h13_hist booking_status_history of those bookings
--   h13_files  stored_files used ONLY by those attachments        h13_files_shared  used by those attachments AND somewhere else (kept)
--   h13_ws     workshops (provider_id) that have at least one chat, booking or quote with a tester Agency
--   h13_expect rows per table that h13_tester_delete.sql will delete     h13_stray  rows OUTSIDE the set that point INTO it (must be 0)
-- Read only apart from the TEMP tables. Included twice in one session? DROP the h13_* temp tables first (the delete script does).
SET client_min_messages = warning;

-- Tester rule = scripts/db/provision-role-accounts.mjs isTesterAccount() restricted to the Agency side:
--   company name or the Agency user's full name starts with "[T-" or "[Tester]" (leading spaces ignored), or the Agency user's e-mail is
--   <x>-tester@ / t-<x>-agency@ / t-<x>-hdt@ example.invalid.
CREATE TEMP TABLE h13_ag AS
  SELECT a.agency_id, a.company_name, a.user_id
  FROM public.agency_profiles a JOIN public.user_accounts u ON u.user_id = a.user_id
  WHERE LTRIM(a.company_name) ~ '^\[(T-|Tester\])'
     OR LTRIM(u.full_name)    ~ '^\[(T-|Tester\])'
     OR u.email ~* '^(.*-tester|t-.*-agency|t-.*-hdt)@example\.invalid$';
CREATE TEMP TABLE h13_cs AS SELECT c.chat_session_id FROM public.chat_sessions c WHERE c.agency_id IN (SELECT agency_id FROM h13_ag);
CREATE TEMP TABLE h13_bk AS SELECT b.booking_id FROM public.bookings b WHERE b.agency_id IN (SELECT agency_id FROM h13_ag);
CREATE TEMP TABLE h13_qr AS SELECT q.quote_request_id FROM public.quote_requests q WHERE q.agency_id IN (SELECT agency_id FROM h13_ag);
CREATE TEMP TABLE h13_msg AS SELECT m.message_id FROM public.chat_messages m WHERE m.chat_session_id IN (SELECT chat_session_id FROM h13_cs);
CREATE TEMP TABLE h13_hist AS SELECT h.history_id FROM public.booking_status_history h WHERE h.booking_id IN (SELECT booking_id FROM h13_bk);
CREATE TEMP TABLE h13_att AS SELECT a.attachment_id, a.file_id FROM public.chat_attachments a WHERE a.message_id IN (SELECT message_id FROM h13_msg);
CREATE TEMP TABLE h13_ws AS
  SELECT provider_id FROM public.chat_sessions WHERE chat_session_id IN (SELECT chat_session_id FROM h13_cs)
  UNION SELECT provider_id FROM public.bookings WHERE booking_id IN (SELECT booking_id FROM h13_bk)
  UNION SELECT e.provider_id FROM public.quote_requests q JOIN public.experiences e USING (experience_id) WHERE q.quote_request_id IN (SELECT quote_request_id FROM h13_qr);

-- A file is deleted only when nothing outside these attachments still uses it.
CREATE TEMP TABLE h13_files_shared AS
  SELECT DISTINCT f.file_id FROM h13_att f WHERE
    EXISTS (SELECT 1 FROM public.chat_attachments x WHERE x.file_id = f.file_id AND x.attachment_id NOT IN (SELECT attachment_id FROM h13_att))
    OR EXISTS (SELECT 1 FROM public.image_sources x WHERE x.file_id = f.file_id)
    OR EXISTS (SELECT 1 FROM public.profile_media x WHERE x.file_id = f.file_id)
    OR EXISTS (SELECT 1 FROM public.provider_version_documents x WHERE x.file_id = f.file_id)
    OR EXISTS (SELECT 1 FROM public.provider_version_media x WHERE x.file_id = f.file_id)
    OR EXISTS (SELECT 1 FROM public.registration_documents x WHERE x.file_id = f.file_id)
    OR EXISTS (SELECT 1 FROM public.user_accounts x WHERE x.avatar_file_id = f.file_id)
    OR EXISTS (SELECT 1 FROM public.villages x WHERE x.cover_image_id = f.file_id);
CREATE TEMP TABLE h13_files AS SELECT DISTINCT file_id FROM h13_att WHERE file_id NOT IN (SELECT file_id FROM h13_files_shared);

CREATE TEMP TABLE h13_expect(ord integer, tbl text, n bigint);
INSERT INTO h13_expect VALUES
  (1, 'chat_participants',      (SELECT count(*) FROM public.chat_participants WHERE chat_session_id IN (SELECT chat_session_id FROM h13_cs))),
  (2, 'chat_attachments',       (SELECT count(*) FROM h13_att)),
  (3, 'chat_messages',          (SELECT count(*) FROM h13_msg)),
  (4, 'chat_sessions',          (SELECT count(*) FROM h13_cs)),
  (5, 'booking_status_history', (SELECT count(*) FROM h13_hist)),
  (6, 'bookings',               (SELECT count(*) FROM h13_bk)),
  (7, 'quote_requests',         (SELECT count(*) FROM h13_qr)),
  (8, 'stored_files',           (SELECT count(*) FROM h13_files));

-- Rows of a NON-tester Agency (or a notification) that point INTO the set. Deleting would fail on a foreign key or orphan them, so the delete stops if any exist.
CREATE TEMP TABLE h13_stray(kind text, n bigint);
INSERT INTO h13_stray VALUES
  ('chat_messages of a non-tester chat that reference a tester booking or quote',
    (SELECT count(*) FROM public.chat_messages m WHERE m.chat_session_id NOT IN (SELECT chat_session_id FROM h13_cs)
       AND (m.booking_id IN (SELECT booking_id FROM h13_bk) OR m.quote_request_id IN (SELECT quote_request_id FROM h13_qr)))),
  ('chat_sessions of a non-tester Agency that reference a tester booking or quote',
    (SELECT count(*) FROM public.chat_sessions c WHERE c.chat_session_id NOT IN (SELECT chat_session_id FROM h13_cs)
       AND (c.booking_id IN (SELECT booking_id FROM h13_bk) OR c.quote_request_id IN (SELECT quote_request_id FROM h13_qr)))),
  ('bookings of a non-tester Agency whose source chat is a tester chat',
    (SELECT count(*) FROM public.bookings b WHERE b.booking_id NOT IN (SELECT booking_id FROM h13_bk)
       AND b.source_chat_session_id IN (SELECT chat_session_id FROM h13_cs))),
  ('chat_participants of a non-tester chat whose last read message is a tester message',
    (SELECT count(*) FROM public.chat_participants x WHERE x.chat_session_id NOT IN (SELECT chat_session_id FROM h13_cs)
       AND x.last_read_message_id IN (SELECT message_id FROM h13_msg))),
  ('notifications whose source_id is a tester booking, chat or quote',
    (SELECT count(*) FROM public.notifications x WHERE x.source_id IN (SELECT booking_id FROM h13_bk UNION SELECT chat_session_id FROM h13_cs UNION SELECT quote_request_id FROM h13_qr)));
