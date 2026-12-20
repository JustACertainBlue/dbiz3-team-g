-- H27: the ONE definition of the hold fix of the H27 scripts (h27_plan / survey / backup / apply / restore), checked by
-- tests/postgres-local/h27-hold-fix.test.ts. Session-only functions (pg_temp): nothing is created in the database.
-- New rule (approved by Khánh Linh, H27): hold_expires_at = least(created_at + 72 h, start_at - 24 h) (src/lib/provider/hold-hours.ts).
-- The PROD fix of bookings already On hold (H27 Việc 2, decisions of 20/12):
--   candidates : status = 'On hold' AND hold_expires_at > start_at - 24 h
--   kind 'paid'    : the company reported the payment (paid_reported_at set), the workshop has not confirmed it: NEVER changed, listed
--   kind 'expired' : the hold has already ended (the expiry scanner cancels it): never changed, listed
--   kind 'manual'  : the slot starts within 1 h or already started: never changed, listed for a decision by hand
--   kind 'ok'      : new hold = start_at - 24 h (still after the run time)
--   kind 'late'    : start_at - 24 h already passed: new hold = least(start_at - 1 h, run time + 2 h), so the scanner does not cancel it
--                    at once; listed apart so Khánh Linh can message the workshop and the company
--   kind 'late_keep': 'late' whose hold already ends at or before that value: nothing to change (a hold is never extended), listed
-- Only 'ok' and 'late' are changed, and only hold_expires_at (no updated_at, no audit_logs, no chat message).

CREATE OR REPLACE FUNCTION pg_temp.h27_cutoff(start_at timestamptz) RETURNS timestamptz LANGUAGE sql IMMUTABLE AS $f$
  SELECT start_at - interval '24 hours'
$f$;

CREATE OR REPLACE FUNCTION pg_temp.h27_late_hold(start_at timestamptz, run_at timestamptz) RETURNS timestamptz LANGUAGE sql IMMUTABLE AS $f$
  SELECT least(start_at - interval '1 hour', run_at + interval '2 hours')
$f$;

CREATE OR REPLACE FUNCTION pg_temp.h27_kind(start_at timestamptz, old_hold timestamptz, paid boolean, run_at timestamptz)
RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE
    WHEN paid THEN 'paid'
    WHEN old_hold <= run_at THEN 'expired'
    WHEN pg_temp.h27_cutoff(start_at) > run_at THEN 'ok'
    WHEN pg_temp.h27_late_hold(start_at, run_at) <= run_at THEN 'manual'
    WHEN pg_temp.h27_late_hold(start_at, run_at) < old_hold THEN 'late'
    ELSE 'late_keep'
  END
$f$;

-- the new hold_expires_at ('ok' and 'late' only; NULL otherwise)
CREATE OR REPLACE FUNCTION pg_temp.h27_new_hold(start_at timestamptz, old_hold timestamptz, paid boolean, run_at timestamptz)
RETURNS timestamptz LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE pg_temp.h27_kind(start_at, old_hold, paid, run_at)
    WHEN 'ok' THEN pg_temp.h27_cutoff(start_at)
    WHEN 'late' THEN pg_temp.h27_late_hold(start_at, run_at)
  END
$f$;

-- "HAB-64FF0F", the code the app shows (src/lib/booking/display.ts bookingCode)
CREATE OR REPLACE FUNCTION pg_temp.h27_code(booking_id uuid) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT 'HAB-' || upper(left(booking_id::text, 6))
$f$;

-- Hanoi wall clock for the report, "2026-12-21 10:00"
CREATE OR REPLACE FUNCTION pg_temp.h27_hn(at timestamptz) RETURNS text LANGUAGE sql STABLE AS $f$
  SELECT to_char(at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI')
$f$;

-- the app's lock order (src/lib/db/lock-keys.ts): provider → booking → pair → chat → everything else, then plain string order
CREATE OR REPLACE FUNCTION pg_temp.h27_lock_rank(lock_key text) RETURNS integer LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE split_part(lock_key, ':', 1) WHEN 'provider' THEN 1 WHEN 'booking' THEN 2 WHEN 'pair' THEN 3 WHEN 'chat' THEN 4 ELSE 5 END
$f$;
