-- H18 (Entry 167): shared helper of h18_images_*.sql. Never run on its own; it is \ir-ed inside a transaction.
-- Builds, for every experience that has a public page (same filter as eligibleRows() in src/lib/explore/catalog.ts: not archived, workshop
-- Verified with a published version that is Verified, village active, owner Active), the workshop images the OLD experience page appended
-- after the experience's own images, and the display_order they get as profile_media rows of that experience.
-- "Shown" = what imageRef() in src/lib/prf/media-urls.ts can serve: image/* AND (key prf-media/..., or a seed file that has a demo picture,
-- or an http(s) key). Dedupe = uniqueImages(): by URL, the experience's own image wins, then the first workshop image in display_order.
-- The 32 demo ids below must equal SEED_FILE_DEMO_SLUGS (src/lib/prf/seed-media.ts); tests/unit/xuong-h18-xem-truoc-dong-bo.test.ts checks it.
CREATE TEMP TABLE h18_demo_files(file_id uuid PRIMARY KEY) ON COMMIT DROP;
INSERT INTO h18_demo_files VALUES
  ('0b0a4ca0-7493-54d2-aa86-36da0eae7ca5'),
  ('113f70fa-5880-5863-b3d3-b00a8e91aae9'),
  ('126d0c59-f2c0-580b-a51b-82864e688b1e'),
  ('1af3d7f0-8f8f-5a23-84cf-c7a284fd7564'),
  ('29a18608-e870-5768-9b6a-0725f7c6127d'),
  ('35fa9e03-059f-5a13-9152-0203b77a5a72'),
  ('4456e72c-d953-5e1c-94f2-fd459d99f8a6'),
  ('471f1147-acf0-5655-87e9-f9c0374e00ae'),
  ('4c273c05-3f81-5c7d-a87b-e0ab4a8e9f14'),
  ('4eb65fc8-0dab-5609-9314-73822311aa47'),
  ('54663e12-2712-5736-85e1-30f9f7d63895'),
  ('5490f8fa-4b8e-5b64-bc55-2315b949a8d4'),
  ('64a9e816-11b6-552b-b704-b2fc62b52ce2'),
  ('65f429db-01a7-58e9-8bb6-c80cd8d48e87'),
  ('6698a1ac-581c-5b1b-9995-79b8c940618c'),
  ('6a517c7a-81ab-5aa8-816a-c3006afdb315'),
  ('6c6215e7-76cb-50c0-b7ff-7f4c8a7bbe67'),
  ('6f899cb2-eead-50bc-9dd9-aa96fc36b82b'),
  ('791f2241-2f3b-5cd4-84fd-8151d7224f52'),
  ('8a2ef71b-19ff-5862-8e30-1d3402374549'),
  ('8b2f8019-e755-5921-aef6-0b1040801e1f'),
  ('8ed11bbf-aa44-5c3f-a9c1-c158b5e527d3'),
  ('9140849e-4aab-5a34-8e12-9325ad37732e'),
  ('9ce69642-b06c-52c8-ac6f-53dfa10251e7'),
  ('a12bfc5a-6ba5-580d-955e-ecfcb4edee10'),
  ('aaf34139-85fc-58a5-a5e3-2ca9f219da2d'),
  ('bb673534-f702-5187-b1d8-c403ca5bf466'),
  ('bdfab530-2097-5dbd-ad6d-13fca233286c'),
  ('c76fc431-9295-5767-8a61-3fcf6ffe6dd0'),
  ('cafd3b09-6d8d-5b20-8c53-35555c602123'),
  ('e65402fd-c96c-5a57-89cf-027ad74e9662'),
  ('e8fc5e73-04d7-50b9-a779-ab369a32356b');

CREATE TEMP TABLE h18_shown ON COMMIT DROP AS
SELECT f.file_id,
       CASE WHEN f.storage_key LIKE 'prf-media/%' OR f.file_id IN (SELECT file_id FROM h18_demo_files) THEN f.file_id::text
            WHEN f.storage_key ~ '^https?://' THEN f.storage_key END AS url_key
FROM public.stored_files f
WHERE f.media_type LIKE 'image/%'
  AND (f.storage_key LIKE 'prf-media/%' OR f.file_id IN (SELECT file_id FROM h18_demo_files) OR f.storage_key ~ '^https?://');

CREATE TEMP TABLE h18_exp ON COMMIT DROP AS
SELECT e.experience_id, e.name, e.provider_id, p.published_version_no
FROM public.experiences e
JOIN public.provider_profiles p ON p.provider_id = e.provider_id
JOIN public.provider_profile_versions v ON v.provider_id = p.provider_id AND v.version_no = p.published_version_no
JOIN public.villages vl ON vl.village_id = p.village_id
JOIN public.user_accounts u ON u.user_id = p.user_id
WHERE e.archived_at IS NULL AND p.verification_status = 'Verified' AND p.published_version_no IS NOT NULL
  AND v.version_status = 'Verified' AND vl.is_active AND u.account_status = 'Active';

-- images the experience page shows today from the experience itself (distinct URLs)
CREATE TEMP TABLE h18_own ON COMMIT DROP AS
SELECT DISTINCT x.experience_id, s.url_key
FROM h18_exp x JOIN public.profile_media pm ON pm.experience_id = x.experience_id JOIN h18_shown s ON s.file_id = pm.file_id;

-- workshop images appended by the old page: first of each URL in display_order, not already an own image
CREATE TEMP TABLE h18_plan ON COMMIT DROP AS
WITH cand AS (
  SELECT x.experience_id, m.file_id, m.category, m.display_order AS src_order, s.url_key,
         row_number() OVER (PARTITION BY x.experience_id, s.url_key ORDER BY m.display_order, m.file_id::text) AS dup
  FROM h18_exp x
  JOIN public.provider_version_media m ON m.provider_id = x.provider_id AND m.version_no = x.published_version_no
  JOIN h18_shown s ON s.file_id = m.file_id
  WHERE NOT EXISTS (SELECT 1 FROM h18_own o WHERE o.experience_id = x.experience_id AND o.url_key = s.url_key)
), kept AS (SELECT * FROM cand WHERE dup = 1)
SELECT md5('h18:' || k.experience_id::text || ':' || k.file_id::text)::uuid AS profile_media_id,
       k.experience_id, k.file_id, k.category,
       COALESCE((SELECT max(pm.display_order) FROM public.profile_media pm WHERE pm.experience_id = k.experience_id), 0)
         + row_number() OVER (PARTITION BY k.experience_id ORDER BY k.src_order, k.file_id::text) AS display_order
FROM kept k;
