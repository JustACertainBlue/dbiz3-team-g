-- READ ONLY check of supabase/migrations/20261209170000_hab_booking_capacity_on_change.sql (H17). Expected: 4 rows, every "ok" = t.
SELECT 'function skips an UPDATE that keeps group_size and experience_id' AS check_name,
       pg_get_functiondef('public.booking_group_within_capacity()'::regprocedure) LIKE '%TG_OP = ''UPDATE'' AND NEW.group_size = OLD.group_size AND NEW.experience_id = OLD.experience_id%' AS ok
UNION ALL
SELECT 'function keeps search_path = public, pg_temp',
       coalesce((SELECT 'search_path=public, pg_temp' = ANY (proconfig) FROM pg_proc WHERE oid = 'public.booking_group_within_capacity()'::regprocedure), false)
UNION ALL
SELECT 'trigger booking_group_within_capacity_trg still on bookings and enabled',
       EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'booking_group_within_capacity_trg' AND tgrelid = 'public.bookings'::regclass AND tgenabled = 'O')
UNION ALL
SELECT 'anon / authenticated still cannot execute it',
       NOT has_function_privilege('anon', 'public.booking_group_within_capacity()', 'EXECUTE')
       AND NOT has_function_privilege('authenticated', 'public.booking_group_within_capacity()', 'EXECUTE');
