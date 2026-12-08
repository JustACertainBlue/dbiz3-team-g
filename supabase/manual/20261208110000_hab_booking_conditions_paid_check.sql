-- READ-ONLY checks for 20261208110000_hab_booking_conditions_paid.sql. Run with psql (owner URI) after the apply and again after
-- the backfill re-run: every row must say ok = true. Nothing here writes.
SELECT 'bookings.agreed_conditions exists (text, nullable)' AS check,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='bookings' AND column_name='agreed_conditions' AND data_type='text' AND is_nullable='YES') AS ok
UNION ALL
SELECT 'bookings.paid_reported_at exists (timestamptz, nullable)',
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='bookings' AND column_name='paid_reported_at' AND data_type='timestamp with time zone' AND is_nullable='YES')
UNION ALL
SELECT 'hab_app can UPDATE agreed_conditions', has_column_privilege('hab_app', 'public.bookings', 'agreed_conditions', 'UPDATE')
UNION ALL
SELECT 'hab_app can UPDATE paid_reported_at', has_column_privilege('hab_app', 'public.bookings', 'paid_reported_at', 'UPDATE')
UNION ALL
SELECT 'hab_app can INSERT into bookings (create writes agreed_conditions)', has_table_privilege('hab_app', 'public.bookings', 'INSERT')
UNION ALL
SELECT 'hab_app can still SELECT the new columns', has_column_privilege('hab_app', 'public.bookings', 'agreed_conditions', 'SELECT') AND has_column_privilege('hab_app', 'public.bookings', 'paid_reported_at', 'SELECT')
UNION ALL
SELECT 'nothing is granted to PUBLIC, anon or authenticated on the new columns',
       NOT EXISTS (SELECT 1 FROM information_schema.column_privileges WHERE table_schema='public' AND table_name='bookings'
                   AND column_name IN ('agreed_conditions','paid_reported_at') AND grantee IN ('PUBLIC','anon','authenticated'))
UNION ALL
-- After the deploy and the re-run this must be 0: a "Công ty báo đã thanh toán" message whose booking has no paid_reported_at.
SELECT 'paid reports still missing from the column = 0',
       (SELECT count(DISTINCT m.booking_id) FROM public.chat_messages m JOIN public.bookings b USING (booking_id)
         WHERE m.message_kind='Booking Update' AND m.text LIKE 'Công ty báo đã thanh toán%' AND b.paid_reported_at IS NULL) = 0;
-- Informational (data, not faults):
--   SELECT count(*) FILTER (WHERE agreed_conditions IS NOT NULL) AS with_conditions, count(*) FILTER (WHERE paid_reported_at IS NOT NULL) AS with_paid_report, count(*) AS bookings FROM public.bookings;
--   Holds whose creation message had conditions the backfill did not take (marker twice / empty): kept NULL on purpose, see the
--   read-only survey in docs/build/prod-h6b-conditions-paid.md §2.
