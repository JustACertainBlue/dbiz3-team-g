-- H19 (Entry 168, deviation row 54; decision of Khánh Linh 12/12): "Tạo đặt chỗ từ yêu cầu này" links the Booking to the request card
-- it was made from. A request card is a chat message of kind 'Quote Request' whose text is the booking_request JSON
-- (src/lib/booking/request-card.ts), so the link points at chat_messages.message_id.
--   source_request_message_id  NULL for every Booking made without a request (Lịch sử đặt chỗ stays free)
--   bookings_source_request_uq one Booking per request at most, also when two creates race (the application checks first, under
--                              the provider lock; the index is the last guard)
-- Additive and nullable only: the application on main before H19 ignores the column, so this is applied BEFORE the merge.
-- hab_app already holds INSERT/UPDATE/DELETE on every public table (20261107043615), so no new GRANT is needed (the check file proves it).
-- No backfill: requests answered before H19 stay unlinked (no messages are made up for old bookings either).
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS source_request_message_id uuid REFERENCES public.chat_messages(message_id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX IF NOT EXISTS bookings_source_request_uq
  ON public.bookings (source_request_message_id) WHERE source_request_message_id IS NOT NULL;
