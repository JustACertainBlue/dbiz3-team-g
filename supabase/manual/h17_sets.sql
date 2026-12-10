-- H17 (Entry 166). Shared by h17_survey.sql, h17_backup.sh, h17_booking_terms_fill.sql and h17_address_fix.sql. NOT run on its own.
-- Builds TEMP tables only; never writes a public table.
--
-- h17_fill  (part A, point 1): Bookings whose conditions_snapshot lacks at least one of the three H17 keys, with the snapshot they get.
--   price_per_person   = experiences.price_per_person (JSON number)
--   group_discounts    = the Experience's "Group Discount" rules [{pax_threshold, discount_percentage}] by pax_threshold ([] when none)
--   location_address   = experiences.experience_location_address
--   new = (those three keys) || old  -> a key the Booking already has always wins, so a second run changes nothing (idempotent).
--   Every status (also Completed / Cancelled): today they all read these values from the Experience.
--
-- h17_addr  (part C, point 7): every address value that matches the placeholder text, with its replacement "<village>, <district>, <city>"
--   from villages of the workshop (provider_profiles.village_id):
--     experiences.experience_location_address, provider_profile_versions.location_address (every version: published and drafts),
--     bookings.conditions_snapshot ->> 'location_address' (the copy part A writes).
--   loose match (what is counted):  normalize(value, NFC) ~* 'minh h(ọa|oạ)|không phải địa chỉ|không phải .{0,60}thật'
--   strict form (what may change):  ^Địa điểm minh h(ọa|oạ) tại <one name>, <one name> — không phải địa chỉ kinh doanh thật$
--   ok = strict form AND the workshop's village has name, district and city. Any row with ok = false stops h17_address_fix.sql.
SET client_min_messages = warning;
SET client_encoding = 'UTF8';

CREATE TEMP TABLE h17_fill AS
WITH rules AS (
  SELECT experience_id,
         jsonb_agg(jsonb_build_object('pax_threshold', pax_threshold, 'discount_percentage', discount_percentage) ORDER BY pax_threshold, discount_percentage) AS group_discounts
  FROM public.experience_discount_rules WHERE rule_kind = 'Group Discount' GROUP BY experience_id)
SELECT b.booking_id, b.provider_id, b.experience_id, b.status, b.conditions_snapshot AS old_snapshot,
       jsonb_build_object('price_per_person', e.price_per_person,
                          'group_discounts', coalesce(r.group_discounts, '[]'::jsonb),
                          'location_address', e.experience_location_address) || b.conditions_snapshot AS new_snapshot
FROM public.bookings b
JOIN public.experiences e ON e.experience_id = b.experience_id
LEFT JOIN rules r ON r.experience_id = b.experience_id
WHERE NOT (b.conditions_snapshot ?& ARRAY['price_per_person', 'group_discounts', 'location_address']);

CREATE TEMP TABLE h17_addr AS
WITH village_address AS (
  SELECT p.provider_id,
         concat_ws(', ', nullif(btrim(v.name), ''), nullif(btrim(v.district), ''), nullif(btrim(v.city_province), '')) AS address,
         (nullif(btrim(v.name), '') IS NOT NULL AND nullif(btrim(v.district), '') IS NOT NULL AND nullif(btrim(v.city_province), '') IS NOT NULL) AS complete
  FROM public.provider_profiles p LEFT JOIN public.villages v ON v.village_id = p.village_id),
candidates AS (
  SELECT 'experiences.experience_location_address'::text AS col, e.experience_id::text AS ref, e.provider_id, e.name::text AS label,
         e.archived_at IS NULL AS live, e.experience_location_address AS old_value
  FROM public.experiences e
  UNION ALL
  SELECT 'provider_profile_versions.location_address', v.provider_id::text || '/v' || v.version_no, v.provider_id, v.business_name::text,
         v.version_no = p.published_version_no, v.location_address
  FROM public.provider_profile_versions v JOIN public.provider_profiles p ON p.provider_id = v.provider_id
  UNION ALL
  SELECT 'bookings.conditions_snapshot.location_address', b.booking_id::text, b.provider_id, b.status::text,
         b.status IN ('On hold', 'Booked'), b.conditions_snapshot ->> 'location_address'
  FROM public.bookings b WHERE jsonb_typeof(b.conditions_snapshot -> 'location_address') = 'string')
SELECT c.col, c.ref, c.provider_id, c.label, c.live, c.old_value, va.address AS new_value,
       (normalize(c.old_value, NFC) ~ '^Địa điểm minh h(ọa|oạ) tại [^,—]+, [^,—]+ — không phải địa chỉ kinh doanh thật$'
        AND coalesce(va.complete, false)) AS ok
FROM candidates c LEFT JOIN village_address va ON va.provider_id = c.provider_id
WHERE c.old_value IS NOT NULL
  AND normalize(c.old_value, NFC) ~* 'minh h(ọa|oạ)|không phải địa chỉ|không phải .{0,60}thật';
