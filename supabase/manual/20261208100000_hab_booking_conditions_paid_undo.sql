-- UNDO of supabase/migrations/20261208100000_hab_booking_conditions_paid.sql. Run by hand ONLY if H6b must be taken back
-- (docs/build/prod-h6b-conditions-paid.md §5). Roll the APPLICATION back first: the H6b application writes these columns.
-- It DROPS the two columns, so what they hold is lost. The chat messages the old application wrote stay, but after the H6b deploy
-- no new message is written, so conditions and paid reports made since then exist only in these columns: export them first (§5).
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.bookings DROP COLUMN IF EXISTS agreed_conditions, DROP COLUMN IF EXISTS paid_reported_at;
DELETE FROM hab_internal.migrations WHERE name = '20261208100000_hab_booking_conditions_paid.sql';
COMMIT;
