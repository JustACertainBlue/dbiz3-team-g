-- H17 (Entry 166, deviation row 52; decision of Khánh Linh 09/12, point 3): the workshop may lower max_participants while a Booking is active,
-- and that Booking keeps its group. The trigger of B5 (20261107041151, booking_group_within_capacity) checked group_size against the CURRENT
-- max_participants on EVERY update of a Booking, so after such a change the old Booking could no longer be paid, cancelled, completed,
-- expired or have its conditions filled (h17_booking_terms_fill.sql). New rule: an INSERT, or an UPDATE that changes group_size or
-- experience_id, is checked as before; any other UPDATE is not. The application already checks the same way (create-booking.ts, update-booking.ts).
-- Same function name, same trigger, same grants; only the body changes (CREATE OR REPLACE keeps the REVOKE of 20261107041154).
-- Safe before the merge: the application on main checks group_size itself on create and edit, so nothing it writes changes behaviour.
-- Undo: supabase/manual/20261209170000_hab_booking_capacity_on_change_undo.sql. Check: …_check.sql (4 rows, all t).
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.booking_group_within_capacity() RETURNS trigger AS $$
DECLARE cap integer;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.group_size = OLD.group_size AND NEW.experience_id = OLD.experience_id THEN
        RETURN NEW;
    END IF;
    SELECT max_participants INTO cap FROM experiences WHERE experience_id = NEW.experience_id;
    IF cap IS NOT NULL AND NEW.group_size > cap THEN
        RAISE EXCEPTION 'group_size % exceeds Experience max_participants % for booking %.',
            NEW.group_size, cap, NEW.booking_id;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;
