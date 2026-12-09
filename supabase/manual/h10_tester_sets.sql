-- H10 (Entry 156). Shared by h10_tester_survey.sql, h10_tester_delete.sql and h10_tester_backup.sh. NOT run on its own.
-- Finds the one Agency and the one Provider by exact name and builds, as TEMP tables, every row that belongs to that pair:
--   h10_p          the pair (agency_id, provider_id)
--   h10_cs         chat_sessions of the pair                      h10_bk   bookings of the pair
--   h10_qr         quote_requests of the Agency for an Experience of the Provider
--   h10_msg        chat_messages of those chats                   h10_att  chat_attachments of those messages
--   h10_files      stored_files used ONLY by those attachments    h10_files_shared  used by those attachments AND somewhere else (kept)
--   h10_hist       booking_status_history of those bookings
--   h10_expect     rows per table that h10_tester_delete.sql will delete        h10_stray  rows that point INTO the pair from outside it (must be 0)
-- Read only apart from the TEMP tables. Names: pass -v agency_name='…' -v provider_name='…' to override the defaults.
\if :{?agency_name}
\else
\set agency_name '[Tester] Công ty du lịch'
\endif
\if :{?provider_name}
\else
\set provider_name 'Xưởng mây tre Vĩnh Lạc'
\endif
SET client_min_messages = warning;
SELECT set_config('h10.agency_name', :'agency_name', false), set_config('h10.provider_name', :'provider_name', false) \gset

-- Included twice in one session? DROP the h10_* temp tables first (h10_tester_delete.sql does; a read-only transaction cannot).

DO $do$
DECLARE n integer; hint text; a text := current_setting('h10.agency_name'); p text := current_setting('h10.provider_name');
BEGIN
  SELECT count(*) INTO n FROM public.agency_profiles WHERE normalize(company_name, NFC) = normalize(a, NFC);
  IF n <> 1 THEN
    SELECT string_agg(company_name || '  agency_id=' || agency_id, E'\n  ' ORDER BY company_name) INTO hint FROM public.agency_profiles WHERE company_name ILIKE '%tester%';
    RAISE EXCEPTION E'H10: agency name "%" matches % rows (need exactly 1). Similar names (ILIKE %%tester%%):\n  %', a, n, coalesce(hint, '(none)');
  END IF;
  SELECT count(DISTINCT provider_id) INTO n FROM public.provider_profile_versions WHERE normalize(business_name, NFC) = normalize(p, NFC);
  IF n <> 1 THEN
    SELECT string_agg(DISTINCT business_name || '  provider_id=' || provider_id, E'\n  ') INTO hint FROM public.provider_profile_versions WHERE business_name ILIKE '%vĩnh lạc%';
    RAISE EXCEPTION E'H10: workshop name "%" matches % providers (need exactly 1). Similar names (ILIKE %%vĩnh lạc%%):\n  %', p, n, coalesce(hint, '(none)');
  END IF;
END
$do$;

CREATE TEMP TABLE h10_p AS
  SELECT (SELECT agency_id FROM public.agency_profiles WHERE normalize(company_name, NFC) = normalize(current_setting('h10.agency_name'), NFC)) AS agency_id,
         (SELECT DISTINCT provider_id FROM public.provider_profile_versions WHERE normalize(business_name, NFC) = normalize(current_setting('h10.provider_name'), NFC)) AS provider_id;
CREATE TEMP TABLE h10_cs AS SELECT c.chat_session_id FROM public.chat_sessions c, h10_p p WHERE c.agency_id = p.agency_id AND c.provider_id = p.provider_id;
CREATE TEMP TABLE h10_bk AS SELECT b.booking_id FROM public.bookings b, h10_p p WHERE b.agency_id = p.agency_id AND b.provider_id = p.provider_id;
CREATE TEMP TABLE h10_qr AS SELECT q.quote_request_id FROM public.quote_requests q JOIN public.experiences e USING (experience_id), h10_p p WHERE q.agency_id = p.agency_id AND e.provider_id = p.provider_id;
CREATE TEMP TABLE h10_msg AS SELECT m.message_id FROM public.chat_messages m WHERE m.chat_session_id IN (SELECT chat_session_id FROM h10_cs);
CREATE TEMP TABLE h10_hist AS SELECT h.history_id FROM public.booking_status_history h WHERE h.booking_id IN (SELECT booking_id FROM h10_bk);
CREATE TEMP TABLE h10_att AS SELECT a.attachment_id, a.file_id FROM public.chat_attachments a WHERE a.message_id IN (SELECT message_id FROM h10_msg);

-- A file is deleted only when nothing outside these attachments still uses it.
CREATE TEMP TABLE h10_files_shared AS
  SELECT DISTINCT f.file_id FROM h10_att f WHERE
    EXISTS (SELECT 1 FROM public.chat_attachments x WHERE x.file_id = f.file_id AND x.attachment_id NOT IN (SELECT attachment_id FROM h10_att))
    OR EXISTS (SELECT 1 FROM public.image_sources x WHERE x.file_id = f.file_id)
    OR EXISTS (SELECT 1 FROM public.profile_media x WHERE x.file_id = f.file_id)
    OR EXISTS (SELECT 1 FROM public.provider_version_documents x WHERE x.file_id = f.file_id)
    OR EXISTS (SELECT 1 FROM public.provider_version_media x WHERE x.file_id = f.file_id)
    OR EXISTS (SELECT 1 FROM public.registration_documents x WHERE x.file_id = f.file_id)
    OR EXISTS (SELECT 1 FROM public.user_accounts x WHERE x.avatar_file_id = f.file_id)
    OR EXISTS (SELECT 1 FROM public.villages x WHERE x.cover_image_id = f.file_id);
CREATE TEMP TABLE h10_files AS SELECT DISTINCT file_id FROM h10_att WHERE file_id NOT IN (SELECT file_id FROM h10_files_shared);

CREATE TEMP TABLE h10_expect(ord integer, tbl text, n bigint);
INSERT INTO h10_expect VALUES
  (1, 'chat_participants',      (SELECT count(*) FROM public.chat_participants WHERE chat_session_id IN (SELECT chat_session_id FROM h10_cs))),
  (2, 'chat_attachments',       (SELECT count(*) FROM h10_att)),
  (3, 'chat_messages',          (SELECT count(*) FROM h10_msg)),
  (4, 'chat_sessions',          (SELECT count(*) FROM h10_cs)),
  (5, 'booking_status_history', (SELECT count(*) FROM h10_hist)),
  (6, 'bookings',               (SELECT count(*) FROM h10_bk)),
  (7, 'quote_requests',         (SELECT count(*) FROM h10_qr)),
  (8, 'stored_files',           (SELECT count(*) FROM h10_files));

-- Rows OUTSIDE the pair that point INTO it. Deleting would either fail on a foreign key or orphan them, so the delete stops if any exist.
CREATE TEMP TABLE h10_stray(kind text, n bigint);
INSERT INTO h10_stray VALUES
  ('chat_messages of another chat that reference a tester booking or quote',
    (SELECT count(*) FROM public.chat_messages m WHERE m.chat_session_id NOT IN (SELECT chat_session_id FROM h10_cs)
       AND (m.booking_id IN (SELECT booking_id FROM h10_bk) OR m.quote_request_id IN (SELECT quote_request_id FROM h10_qr)))),
  ('chat_sessions of another pair that reference a tester booking or quote',
    (SELECT count(*) FROM public.chat_sessions c WHERE c.chat_session_id NOT IN (SELECT chat_session_id FROM h10_cs)
       AND (c.booking_id IN (SELECT booking_id FROM h10_bk) OR c.quote_request_id IN (SELECT quote_request_id FROM h10_qr)))),
  ('bookings of another pair whose source chat is a tester chat',
    (SELECT count(*) FROM public.bookings b WHERE b.booking_id NOT IN (SELECT booking_id FROM h10_bk)
       AND b.source_chat_session_id IN (SELECT chat_session_id FROM h10_cs))),
  ('chat_participants of another chat whose last read message is a tester message',
    (SELECT count(*) FROM public.chat_participants x WHERE x.chat_session_id NOT IN (SELECT chat_session_id FROM h10_cs)
       AND x.last_read_message_id IN (SELECT message_id FROM h10_msg))),
  ('notifications whose source_id is a tester booking, chat or quote',
    (SELECT count(*) FROM public.notifications x WHERE x.source_id IN (SELECT booking_id FROM h10_bk UNION SELECT chat_session_id FROM h10_cs UNION SELECT quote_request_id FROM h10_qr)));
