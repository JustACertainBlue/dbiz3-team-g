-- READ-ONLY checks for 20261208110100_hab_slot_label_trua.sql. Every row must say ok = true. Nothing here writes.
SELECT 'no slot starting 11:00–13:59 still carries an automatic morning/afternoon label' AS check,
       NOT EXISTS (SELECT 1 FROM public.experience_slots WHERE start_time >= '11:00' AND start_time < '14:00'
                   AND label = CASE WHEN start_time < '12:00' THEN 'Ca sáng' ELSE 'Ca chiều' END) AS ok
UNION ALL
SELECT 'hab_app can UPDATE experience_slots (the screen still saves slots)', has_table_privilege('hab_app', 'public.experience_slots', 'UPDATE')
UNION ALL
SELECT 'hab_app can UPDATE experience_slots.label', has_column_privilege('hab_app', 'public.experience_slots', 'label', 'UPDATE');
-- Informational: SELECT label, count(*) FROM public.experience_slots GROUP BY label ORDER BY 2 DESC;
