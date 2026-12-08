-- H6b (Entry 154): booking events stop writing chat messages. The two facts those messages carried now live on the booking:
--   agreed_conditions  the conditions the workshop typed when it held the place (screen 35), text, NULL when none
--   paid_reported_at   when the Tour Agency first reported the payment (screen 06), NULL until then
-- Additive and nullable only; the application on main before H6b ignores both columns, so this can be applied before the merge.
-- hab_app already holds INSERT/UPDATE/DELETE on every public table (20261107043615), so no new GRANT is needed (the check file proves it).
-- The backfill is idempotent (writes only rows that are still NULL) and is repeated after the deploy by
-- supabase/manual/20261208110000_hab_booking_conditions_paid_backfill_rerun.sql.
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS agreed_conditions text,
  ADD COLUMN IF NOT EXISTS paid_reported_at timestamptz;

-- Conditions: only from a creation message ("Đặt chỗ chờ thanh toán: …" or the older "Booking Tạm giữ / On hold / Chờ thanh toán: …")
-- that carries the marker exactly once and a non-empty rest. Anything else stays NULL (never guessed).
UPDATE public.bookings b SET agreed_conditions = s.cond
FROM (
  SELECT DISTINCT ON (m.booking_id) m.booking_id,
         btrim(substr(m.text, strpos(m.text, '. Điều kiện đã thống nhất: ') + length('. Điều kiện đã thống nhất: '))) AS cond
  FROM public.chat_messages m
  WHERE m.message_kind = 'Booking Update' AND m.booking_id IS NOT NULL
    AND m.text ~ '^(Đặt chỗ chờ thanh toán|Booking (Tạm giữ|On hold|Chờ thanh toán)): '
    AND (length(m.text) - length(replace(m.text, '. Điều kiện đã thống nhất: ', ''))) = length('. Điều kiện đã thống nhất: ')
  ORDER BY m.booking_id, m.sent_at, m.message_id) s
WHERE b.booking_id = s.booking_id AND b.agreed_conditions IS NULL AND s.cond <> '';

-- Paid report: the earliest "Công ty báo đã thanh toán" message of each booking.
UPDATE public.bookings b SET paid_reported_at = m.first_at
FROM (SELECT booking_id, min(sent_at) AS first_at FROM public.chat_messages
      WHERE message_kind = 'Booking Update' AND booking_id IS NOT NULL AND text LIKE 'Công ty báo đã thanh toán%'
      GROUP BY booking_id) m
WHERE b.booking_id = m.booking_id AND b.paid_reported_at IS NULL;
