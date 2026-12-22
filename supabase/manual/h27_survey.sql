-- H27 survey (READ ONLY), run BY HAND: the On hold bookings whose hold ends later than 24 h before the slot, and what h27_apply.sql
-- would set (rules in h27_rules.sql, plan in h27_plan.sql). Prints booking codes, slot start, old hold, new hold, kind and counts only:
-- no names, no phone, no e-mail, no text values. Runs inside a transaction that ends in ROLLBACK (only temp tables and session
-- functions are written). One indexed read of public.bookings; SET LOCAL statement_timeout 60s. Times are Asia/Ho_Chi_Minh; "run_at"
-- is the time of THIS run, the real apply recomputes with its own time (so a 'late' new hold moves with it).
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h27_survey.sql
-- Note rows_to_change: h27_apply.sql -v apply=1 needs it as -v expect=<n>.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL client_min_messages = warning;
SET LOCAL statement_timeout = '60s';
\ir h27_rules.sql
\ir h27_plan.sql

\echo '== H27 S0: run_at (Hanoi); the CHECK of migration 20261220100000 is in place (apply needs it: true) =='
SELECT pg_temp.h27_hn(now()) AS run_at,
       EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'booking_hold_expiry_chk' AND conrelid = 'public.bookings'::regclass
               AND pg_get_constraintdef(oid) LIKE '%<=%') AS check_moi;

\echo '== H27 S1: On hold bookings, candidates and kinds (ok / late change; paid / expired / manual / late_keep are only listed) =='
SELECT (SELECT count(*) FROM public.bookings WHERE status = 'On hold') AS on_hold_tong, count(*) AS ung_vien,
       count(*) FILTER (WHERE kind = 'ok') AS ok, count(*) FILTER (WHERE kind = 'late') AS late,
       count(*) FILTER (WHERE kind = 'paid') AS paid, count(*) FILTER (WHERE kind = 'expired') AS expired,
       count(*) FILTER (WHERE kind = 'manual') AS manual, count(*) FILTER (WHERE kind = 'late_keep') AS late_keep
FROM h27_rows;

\echo '== H27 S2: rows_to_change (ok + late; use as -v expect=<n> for apply=1) =='
SELECT count(*) AS rows_to_change FROM h27_target;

\echo '== H27 S3: bookings to change (code, slot start, old hold, new hold) =='
SELECT pg_temp.h27_code(booking_id) AS ma, pg_temp.h27_hn(start_at) AS gio_ca, pg_temp.h27_hn(old_hold) AS han_cu,
       pg_temp.h27_hn(new_hold) AS han_moi, kind
FROM h27_target ORDER BY start_at, booking_id;

\echo '== H27 S4: LATE (24 h before the slot already passed; new hold = least(start - 1 h, now + 2 h)): message the workshop and the company =='
SELECT pg_temp.h27_code(booking_id) AS ma, pg_temp.h27_hn(start_at) AS gio_ca, pg_temp.h27_hn(old_hold) AS han_cu, pg_temp.h27_hn(new_hold) AS han_moi
FROM h27_target WHERE kind = 'late' ORDER BY start_at, booking_id;

\echo '== H27 S5: PAID (payment reported, not yet confirmed by the workshop): NOT changed =='
SELECT pg_temp.h27_code(booking_id) AS ma, pg_temp.h27_hn(start_at) AS gio_ca, pg_temp.h27_hn(old_hold) AS han_cu
FROM h27_rows WHERE kind = 'paid' ORDER BY start_at, booking_id;

\echo '== H27 S6: NOT changed for another reason (expired: the scanner cancels it; manual: slot within 1 h or started; late_keep: ends sooner already) =='
SELECT kind, pg_temp.h27_code(booking_id) AS ma, pg_temp.h27_hn(start_at) AS gio_ca, pg_temp.h27_hn(old_hold) AS han_cu
FROM h27_rows WHERE kind IN ('expired', 'manual', 'late_keep') ORDER BY kind, start_at, booking_id;

\echo '== H27 S7: changed holds that end within 24 h (the H23 hold reminder goes out on the next scanner tick if the chat is Active) =='
SELECT count(*) AS nhac_han_se_gui FROM h27_target WHERE new_hold <= now() + interval '24 hours';
ROLLBACK;
