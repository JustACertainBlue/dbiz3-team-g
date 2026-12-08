-- RE-RUN of the backfill of 20261208100000_hab_booking_conditions_paid.sql (docs/build/prod-h6b-conditions-paid.md §3, step 6).
-- Run it AFTER the H6b application is deployed: it catches every "Công ty báo đã thanh toán" and every hold with conditions that the
-- OLD application wrote between the migration and the deploy. Idempotent: it only writes rows whose column is still NULL.
BEGIN;
SET LOCAL lock_timeout = '5s';
WITH c AS (
  UPDATE public.bookings b SET agreed_conditions = s.cond
  FROM (
    SELECT DISTINCT ON (m.booking_id) m.booking_id,
           btrim(substr(m.text, strpos(m.text, '. Điều kiện đã thống nhất: ') + length('. Điều kiện đã thống nhất: '))) AS cond
    FROM public.chat_messages m
    WHERE m.message_kind = 'Booking Update' AND m.booking_id IS NOT NULL
      AND m.text ~ '^(Đặt chỗ chờ thanh toán|Booking (Tạm giữ|On hold|Chờ thanh toán)): '
      AND (length(m.text) - length(replace(m.text, '. Điều kiện đã thống nhất: ', ''))) = length('. Điều kiện đã thống nhất: ')
    ORDER BY m.booking_id, m.sent_at, m.message_id) s
  WHERE b.booking_id = s.booking_id AND b.agreed_conditions IS NULL AND s.cond <> ''
  RETURNING 1)
SELECT count(*) AS agreed_conditions_rows_written FROM c;
WITH p AS (
  UPDATE public.bookings b SET paid_reported_at = m.first_at
  FROM (SELECT booking_id, min(sent_at) AS first_at FROM public.chat_messages
        WHERE message_kind = 'Booking Update' AND booking_id IS NOT NULL AND text LIKE 'Công ty báo đã thanh toán%'
        GROUP BY booking_id) m
  WHERE b.booking_id = m.booking_id AND b.paid_reported_at IS NULL
  RETURNING 1)
SELECT count(*) AS paid_reported_at_rows_written FROM p;
COMMIT;
