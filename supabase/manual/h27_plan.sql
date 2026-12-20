-- H27: what the H27 scripts would change, computed from the live rows with the run time now() (needs h27_rules.sql first). Can run
-- more than once in one transaction (h27_apply.sql runs it once to find the locks, then again under them; now() stays the same).
-- Writes only temp tables (no names, no contact data: ids, times and flags):
--   h27_rows(booking_id, provider_id, start_at, created_at, old_hold, paid, kind, new_hold, lock_keys)  every candidate
--   h27_target                                                                                           the rows to change (ok, late)
-- One indexed read of public.bookings (status = 'On hold'; bookings_status_hold_expires_idx).
DROP TABLE IF EXISTS h27_rows, h27_target;
CREATE TEMP TABLE h27_rows AS
SELECT b.booking_id, b.provider_id, b.start_at, b.created_at, b.hold_expires_at AS old_hold, (b.paid_reported_at IS NOT NULL) AS paid,
       pg_temp.h27_kind(b.start_at, b.hold_expires_at, b.paid_reported_at IS NOT NULL, now()) AS kind,
       pg_temp.h27_new_hold(b.start_at, b.hold_expires_at, b.paid_reported_at IS NOT NULL, now()) AS new_hold,
       ARRAY['provider:' || b.provider_id, 'booking:' || b.booking_id] AS lock_keys
FROM public.bookings b
WHERE b.status = 'On hold' AND b.hold_expires_at > pg_temp.h27_cutoff(b.start_at);
CREATE TEMP TABLE h27_target AS SELECT * FROM h27_rows WHERE kind IN ('ok', 'late');
