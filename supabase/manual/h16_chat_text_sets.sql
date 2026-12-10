-- H16 (Entry 165). Shared by h16_chat_text_survey.sql, h16_chat_text_backup.sh and h16_chat_text_fix.sql. NOT run on its own.
-- Finds the leftover sample text in chat_messages.text (immutable table) and booking_status_history.reason, and computes the replacement.
-- Only text that matches ONE of the three exact forms below (anchored ^...$) is ever rewritten. Anything else that still looks like sample text
-- ends up in h16_stray; the fix script stops on it, it never guesses.
--   (a) "[DEMO] Booking (On hold|Booked|Completed|Cancelled); dữ liệu giả lập."                                              -> Booking Update
--   (b) "[DEMO] Nhờ tư vấn [DEMO] <name> N · Xưởng N, đoàn N khách. Yêu cầu mẫu, không phải giao dịch thật."               -> Agency asks the workshop
--   (c) "Booking Đã huỷ: [DEMO] <name> N · Xưởng N, YYYY-MM-DD HH:MM–HH:MM, N pax, 1,200,000 VND" (thousands separated by commas) -> Booking Update "Đã huỷ"
SET client_min_messages = warning;

CREATE TEMP TABLE h16_msg AS
WITH m AS (
  SELECT x.message_id, x.chat_session_id, x.sender_user_id, x.message_kind, x.text, x.experience_id, x.quote_request_id, x.booking_id, x.sent_at,
         regexp_match(x.text, '^\[DEMO\] Booking (On hold|Booked|Completed|Cancelled); dữ liệu giả lập\.$') AS a,
         regexp_match(x.text, '^Booking Đã huỷ: \[DEMO\] (.+) ([0-9]+) · Xưởng ([0-9]+), ([0-9]{4}-[0-9]{2}-[0-9]{2}) ([0-9]{2}:[0-9]{2})–([0-9]{2}:[0-9]{2}), ([0-9]+) pax, [0-9]{1,3}(,[0-9]{3})+ VND$') AS c,
         regexp_match(x.text, '^\[DEMO\] Nhờ tư vấn \[DEMO\] (.+) ([0-9]+) · Xưởng ([0-9]+), đoàn ([0-9]+) khách\. Yêu cầu mẫu, không phải giao dịch thật\.$') AS b
  FROM public.chat_messages x)
SELECT message_id, chat_session_id, sender_user_id, message_kind, text AS old_text, experience_id, quote_request_id, booking_id, sent_at,
       CASE WHEN a IS NOT NULL THEN 'a' WHEN c IS NOT NULL THEN 'c' ELSE 'b' END AS form,
       a[1] AS status,
       b[1] AS name_raw,
       b[4]::integer AS group_size
FROM m WHERE a IS NOT NULL OR b IS NOT NULL OR c IS NOT NULL;

-- Text that still looks like sample text but is not one of the two exact forms.
CREATE TEMP TABLE h16_stray AS
SELECT message_id, chat_session_id, message_kind, text FROM public.chat_messages
WHERE text ~* 'demo|giả lập|yêu cầu mẫu|giao dịch thật' AND message_id NOT IN (SELECT message_id FROM h16_msg);

-- Rewrite of (a): the status of the Booking in plain words.
-- Rewrite of (b): five Agency-asks-workshop sentences, picked by hashtextextended(message_id) so a re-run gives the same text.
-- Experience name = the REAL name (message, then quote request, then booking, then chat context); never a name that contains "demo".
-- With no real name: the name in the text without "[DEMO] " and without the trailing number. Date = start of the Booking in Hanoi time, when the message has one.
CREATE TEMP TABLE h16_new AS
WITH ctx AS (
  SELECT m.*, u.role_code AS sender_role,
    COALESCE(
      (SELECT e.name FROM public.experiences e WHERE e.experience_id = COALESCE(m.experience_id,
          (SELECT q.experience_id FROM public.quote_requests q WHERE q.quote_request_id = m.quote_request_id),
          (SELECT b.experience_id FROM public.bookings b WHERE b.booking_id = m.booking_id),
          (SELECT c.experience_id FROM public.chat_sessions c WHERE c.chat_session_id = m.chat_session_id)) AND e.name !~* 'demo'),
      NULLIF(btrim(regexp_replace(regexp_replace(COALESCE(m.name_raw, ''), '^(\[DEMO\] *)+', ''), ' [0-9]+$', '')), '')) AS exp_name,
    (SELECT to_char(b.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'DD/MM') FROM public.bookings b WHERE b.booking_id = m.booking_id) AS day,
    ((hashtextextended(m.message_id::text, 0) % 5) + 5) % 5 AS pick
  FROM h16_msg m LEFT JOIN public.user_accounts u ON u.user_id = m.sender_user_id)
SELECT message_id, old_text, form, sender_role, exp_name, group_size, day, pick,
  CASE WHEN form = 'c' THEN 'Đặt chỗ chuyển sang Đã huỷ.'
       WHEN form = 'a' THEN
         'Đặt chỗ chuyển sang ' || CASE status WHEN 'On hold' THEN 'Chờ thanh toán' WHEN 'Booked' THEN 'Đã thanh toán' WHEN 'Completed' THEN 'Hoàn thành' WHEN 'Cancelled' THEN 'Đã huỷ' END || '.'
       WHEN exp_name IS NULL THEN NULL
       WHEN day IS NOT NULL THEN CASE pick
         WHEN 0 THEN format('Chào xưởng, bên mình có đoàn %s khách muốn tham gia "%s" ngày %s, xưởng còn nhận không ạ?', group_size, exp_name, day)
         WHEN 1 THEN format('Xin chào, mình đang tìm hiểu "%s" cho đoàn %s khách. Xưởng cho mình hỏi lịch và giá nhé.', exp_name, group_size)
         WHEN 2 THEN format('Chào xưởng, bên mình muốn đặt "%s" cho %s khách vào %s. Mong xưởng tư vấn thêm giúp.', exp_name, group_size, day)
         WHEN 3 THEN format('Mình quan tâm đến "%s", đoàn khoảng %s người. Xưởng gửi giúp mình thông tin chi tiết được không ạ?', exp_name, group_size)
         ELSE format('Chào xưởng, đoàn bên mình có %s khách, dự kiến %s. Xưởng có thể nhận "%s" không?', group_size, day, exp_name) END
       ELSE CASE pick
         WHEN 0 THEN format('Chào xưởng, bên mình có đoàn %s khách muốn tham gia "%s", xưởng còn nhận không ạ?', group_size, exp_name)
         WHEN 1 THEN format('Xin chào, mình đang tìm hiểu "%s" cho đoàn %s khách. Xưởng cho mình hỏi lịch và giá nhé.', exp_name, group_size)
         WHEN 2 THEN format('Chào xưởng, bên mình muốn đặt "%s" cho %s khách. Mong xưởng tư vấn thêm giúp.', exp_name, group_size)
         WHEN 3 THEN format('Mình quan tâm đến "%s", đoàn khoảng %s người. Xưởng gửi giúp mình thông tin chi tiết được không ạ?', exp_name, group_size)
         ELSE format('Chào xưởng, đoàn bên mình có %s khách. Xưởng có thể nhận "%s" không?', group_size, exp_name) END
  END AS new_text
FROM ctx;

-- booking_status_history.reason: neutral reason per target status (every row whose reason looks like sample text).
CREATE TEMP TABLE h16_rsn AS
SELECT h.history_id, h.booking_id, h.to_status, h.reason AS old_reason,
       CASE h.to_status WHEN 'On hold' THEN 'Đặt chỗ được giữ chờ thanh toán.' WHEN 'Booked' THEN 'Xưởng xác nhận đã nhận thanh toán.'
                        WHEN 'Completed' THEN 'Đoàn đã hoàn thành trải nghiệm.' WHEN 'Cancelled' THEN 'Công ty lữ hành đổi kế hoạch.' END AS new_reason
FROM public.booking_status_history h WHERE h.reason ~* 'demo|giả lập|yêu cầu mẫu|giao dịch thật';
