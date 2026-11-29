-- Hold-expiry sweeper (every 60 s, and on every Booking write): WHERE status = 'On hold' AND hold_expires_at <= $1
-- [AND provider_id = $2]. Without this index each tick scans the whole bookings table. Optional: the application
-- works the same without it (the query is only slower).
CREATE INDEX IF NOT EXISTS bookings_status_hold_expires_idx ON public.bookings (status, hold_expires_at);
