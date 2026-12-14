-- UNDO of supabase/migrations/20261212100000_hab_booking_source_request.sql (H19). Run by hand ONLY if H19 must be taken back
-- (docs/build/prod-h19-tin-tu-dong.md §5). Roll the APPLICATION back first: the H19 application writes and reads this column.
-- It drops the index and the column, so which Booking was made from which request is lost (export it first, §5).
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP INDEX IF EXISTS public.bookings_source_request_uq;
ALTER TABLE public.bookings DROP COLUMN IF EXISTS source_request_message_id;
DELETE FROM hab_internal.migrations WHERE name = '20261212100000_hab_booking_source_request.sql';
COMMIT;
