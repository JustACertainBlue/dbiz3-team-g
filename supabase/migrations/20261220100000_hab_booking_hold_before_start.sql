-- H27 (Khánh Linh, approved 20/12): the hold never runs past 24 h before the slot. The application sets
--   hold_expires_at = least(created_at + 72 h, start_at - 24 h)   (src/lib/provider/hold-hours.ts holdEndsAt)
-- and a workshop edit to an earlier slot may only shorten it (holdAfterMove). The old CHECK demanded exactly created_at + 72 h, so
-- it becomes an upper bound: after the creation, at most 72 h after it. No rule on start_at here on purpose (decision 1 of H27):
-- bookings already On hold past start - 24 h stay valid until supabase/manual/h27_apply.sql fixes them.
-- Every existing row (hold = created + 72 h) satisfies the new CHECK, and the code before H27 still writes valid rows: the migration
-- can run before the H27 code is deployed. Re-runnable (DROP IF EXISTS, then ADD). Validates the table under a short lock.
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS booking_hold_expiry_chk,
  ADD CONSTRAINT booking_hold_expiry_chk
    CHECK (hold_expires_at > created_at AND hold_expires_at <= created_at + interval '72 hours');
