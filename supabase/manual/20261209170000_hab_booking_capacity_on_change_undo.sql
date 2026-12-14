-- UNDO of supabase/migrations/20261209170000_hab_booking_capacity_on_change.sql (H17). Run by hand only if H17 is taken back.
-- Puts back the B5 body: EVERY update of a Booking is checked against the current max_participants again. A Booking whose group is above
-- the current maximum (allowed by H17) then cannot change status until the maximum is raised: list them first with
--   SELECT b.booking_id, b.status, b.group_size, e.max_participants FROM public.bookings b JOIN public.experiences e USING (experience_id) WHERE b.group_size > e.max_participants;
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE OR REPLACE FUNCTION public.booking_group_within_capacity() RETURNS trigger AS $$
DECLARE cap integer;
BEGIN
    SELECT max_participants INTO cap FROM experiences WHERE experience_id = NEW.experience_id;
    IF cap IS NOT NULL AND NEW.group_size > cap THEN
        RAISE EXCEPTION 'group_size % exceeds Experience max_participants % for booking %.',
            NEW.group_size, cap, NEW.booking_id;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;
DELETE FROM hab_internal.migrations WHERE name = '20261209170000_hab_booking_capacity_on_change.sql';
COMMIT;
