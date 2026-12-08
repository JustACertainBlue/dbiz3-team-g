-- H6b / H6a (Entry 154): the time-of-day rule of slot labels changed in H6a: 11:00–13:59 is "Ca trưa" (before: "Ca sáng" under
-- 12:00, "Ca chiều" from 12:00). Slots are labelled by the server from their start time (workshops cannot type a label), so a label
-- equal to what the OLD rule gives for that start time is an automatic one and is relabelled; any other label (for example one
-- loaded from a content file) is never touched. Data only, no schema change; the application before H6a shows whatever label is stored.
SET LOCAL lock_timeout = '5s';

UPDATE public.experience_slots SET label = 'Ca trưa'
WHERE start_time >= '11:00' AND start_time < '14:00'
  AND label = CASE WHEN start_time < '12:00' THEN 'Ca sáng' ELSE 'Ca chiều' END;
