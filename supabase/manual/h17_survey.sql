-- H17 (Entry 166): READ ONLY survey of (A1) the Bookings whose conditions_snapshot still lacks price_per_person / group_discounts /
-- location_address, and (C) the address values holding the placeholder "Địa điểm minh họa … — không phải địa chỉ kinh doanh thật".
-- Nothing is written (only TEMP tables, rolled back). Guide: docs/build/prod-h17-dat-cho-dia-chi.md.
--   psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h17_survey.sql
\set ON_ERROR_STOP on
\pset null '(none)'
BEGIN; -- not READ ONLY: a read-only transaction cannot create the TEMP tables. Only TEMP tables are written, and it ends in ROLLBACK.
\ir h17_sets.sql

\echo
\echo '== A1. Bookings to fill, by status and by missing key =='
SELECT status, count(*) AS bookings,
       count(*) FILTER (WHERE NOT old_snapshot ? 'price_per_person') AS no_price,
       count(*) FILTER (WHERE NOT old_snapshot ? 'group_discounts') AS no_discounts,
       count(*) FILTER (WHERE NOT old_snapshot ? 'location_address') AS no_address
FROM h17_fill GROUP BY status ORDER BY status;
SELECT count(*) AS bookings_to_fill, (SELECT count(*) FROM public.bookings) AS bookings_total FROM h17_fill;

\echo
\echo '== A2. Five examples (before → after; only the three keys) =='
SELECT left(booking_id::text, 8) AS booking, status,
       jsonb_build_object('price_per_person', old_snapshot -> 'price_per_person', 'group_discounts', old_snapshot -> 'group_discounts', 'location_address', old_snapshot -> 'location_address') AS before,
       jsonb_build_object('price_per_person', new_snapshot -> 'price_per_person', 'group_discounts', new_snapshot -> 'group_discounts', 'location_address', new_snapshot -> 'location_address') AS after
FROM h17_fill ORDER BY booking_id LIMIT 5;

\echo
\echo '== A3. Bookings above the current max_participants (allowed since H17; needs migration 20261209170000 before A1 can fill them) =='
SELECT count(*) AS above_max,
       (SELECT pg_get_functiondef('public.booking_group_within_capacity()'::regprocedure) LIKE '%TG_OP = ''UPDATE''%') AS migration_20261209170000_applied
FROM public.bookings b JOIN public.experiences e ON e.experience_id = b.experience_id WHERE b.group_size > e.max_participants;

\echo
\echo '== C1. Placeholder addresses by column (live = published version / not archived experience / On hold or Booked booking) =='
SELECT col, count(*) AS rows_matching, count(*) FILTER (WHERE live) AS live, count(*) FILTER (WHERE ok) AS will_change, count(*) FILTER (WHERE NOT ok) AS odd
FROM h17_addr GROUP BY col ORDER BY col;

\echo
\echo '== C2. Five examples (before → after) =='
SELECT col, ref, label, old_value AS before, new_value AS after FROM h17_addr WHERE ok ORDER BY col, ref LIMIT 5;

\echo
\echo '== C3. ODD rows: match the loose pattern but not the strict form, or the workshop has no complete village. Must be EMPTY, or h17_address_fix.sql stops =='
SELECT col, ref, label, old_value, coalesce(new_value, '(no village)') AS village_address FROM h17_addr WHERE NOT ok ORDER BY col, ref;

\echo
\echo '== C4. Where the placeholder shows today =='
\echo 'experiences.experience_location_address  : "Sửa trải nghiệm" field, Tour Agency booking page ("Đến đúng giờ tại …"), /api/explore detail JSON, search, AI Matching (village name derived from the 2nd comma part)'
\echo 'provider_profile_versions.location_address: "Địa chỉ" row of the public workshop page (/explore/providers/[id], /provider/[id]), "Sửa hồ sơ xưởng"'
\echo 'bookings.conditions_snapshot.location_address: booking pages after H17 (copy written by part A)'
ROLLBACK;
