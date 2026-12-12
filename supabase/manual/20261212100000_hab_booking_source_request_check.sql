-- READ-ONLY checks of supabase/migrations/20261212100000_hab_booking_source_request.sql (H19). Expected: 7 rows, every ok = t.
SELECT 'bookings.source_request_message_id exists (uuid, nullable)' AS check_name,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='bookings'
               AND column_name='source_request_message_id' AND data_type='uuid' AND is_nullable='YES') AS ok
UNION ALL
SELECT 'it references chat_messages(message_id)',
       EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
               WHERE c.conrelid = 'public.bookings'::regclass AND c.contype = 'f' AND a.attname = 'source_request_message_id'
                 AND c.confrelid = 'public.chat_messages'::regclass)
UNION ALL
SELECT 'bookings_source_request_uq is UNIQUE and partial (NOT NULL)',
       EXISTS (SELECT 1 FROM pg_index i JOIN pg_class x ON x.oid = i.indexrelid
               WHERE x.relname = 'bookings_source_request_uq' AND i.indrelid = 'public.bookings'::regclass AND i.indisunique
                 AND pg_get_expr(i.indpred, i.indrelid) LIKE '%source_request_message_id IS NOT NULL%')
UNION ALL
SELECT 'hab_app can INSERT the column (create-booking writes it)', has_column_privilege('hab_app', 'public.bookings', 'source_request_message_id', 'INSERT')
UNION ALL
SELECT 'hab_app can SELECT the column (chat history reads it)', has_column_privilege('hab_app', 'public.bookings', 'source_request_message_id', 'SELECT')
UNION ALL
SELECT 'nothing is granted to PUBLIC, anon or authenticated on the new column',
       NOT EXISTS (SELECT 1 FROM information_schema.column_privileges WHERE table_schema='public' AND table_name='bookings'
                   AND column_name='source_request_message_id' AND grantee IN ('PUBLIC','anon','authenticated'))
UNION ALL
SELECT 'every linked booking points at a Quote Request message',
       NOT EXISTS (SELECT 1 FROM public.bookings b JOIN public.chat_messages m ON m.message_id = b.source_request_message_id
                   WHERE m.message_kind <> 'Quote Request');
-- Informational: SELECT count(*) FILTER (WHERE source_request_message_id IS NOT NULL) AS linked, count(*) AS bookings FROM public.bookings;
