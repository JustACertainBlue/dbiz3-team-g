-- H21: load the team CSV (-v csv=<path>) into temp table h21_csv and STOP on anything wrong, BEFORE any change.
-- Needs h21_contacts_rules.sql first. The CSV holds real phone numbers and e-mails: no statement here prints a value,
-- errors name only the CSV line, the provider_id and the column. Columns dien_thoai_hien_tai, email_hien_tai and du_lieu_gia are
-- read but not used (the current values come from the database; du_lieu_gia is for the team only).
\if :{?csv}
\else
DO $$ BEGIN RAISE EXCEPTION 'H21: pass the CSV path with -v csv=<path to the CSV>'; END $$;
\endif

CREATE TEMP TABLE h21_raw(line_no bigserial, provider_id text, xuong text, dien_thoai_hien_tai text, email_hien_tai text, du_lieu_gia text,
  dien_thoai_moi text, email_moi text);
-- \copy does not expand :'csv' itself: build the command in a variable (the path is quoted by :'csv'), then run it
\set h21_copy '\\copy h21_raw(provider_id, xuong, dien_thoai_hien_tai, email_hien_tai, du_lieu_gia, dien_thoai_moi, email_moi) FROM ' :'csv' ' WITH (FORMAT csv, ENCODING ''UTF8'')'
:h21_copy

-- line 1 must be exactly the agreed header (a UTF-8 BOM before it is allowed)
DO $do$
DECLARE h h21_raw;
BEGIN
  SELECT * INTO h FROM h21_raw ORDER BY line_no LIMIT 1;
  IF NOT FOUND OR concat_ws(',', replace(h.provider_id, chr(65279), ''), h.xuong, h.dien_thoai_hien_tai, h.email_hien_tai, h.du_lieu_gia, h.dien_thoai_moi, h.email_moi)
     IS DISTINCT FROM 'provider_id,xuong,dien_thoai_hien_tai,email_hien_tai,du_lieu_gia,dien_thoai_moi,email_moi' THEN
    RAISE EXCEPTION 'H21: dòng tiêu đề (header) của CSV sai. Line 1 must be exactly: provider_id,xuong,dien_thoai_hien_tai,email_hien_tai,du_lieu_gia,dien_thoai_moi,email_moi. Nothing was changed.';
  END IF;
END
$do$;
DELETE FROM h21_raw WHERE line_no = (SELECT min(line_no) FROM h21_raw);

CREATE TEMP TABLE h21_csv AS
SELECT line_no, lower(btrim(coalesce(provider_id, ''))) AS provider_id,
  pg_temp.h21_norm_phone(dien_thoai_moi) AS phone_new, pg_temp.h21_norm_email(email_moi) AS email_new
FROM h21_raw;

CREATE TEMP TABLE h21_errors(line_no bigint, provider_id text, col text, reason text);
INSERT INTO h21_errors SELECT line_no, provider_id, 'provider_id', 'trống (empty)' FROM h21_csv WHERE provider_id = '';
INSERT INTO h21_errors SELECT line_no, provider_id, 'provider_id', 'trùng lặp (duplicate)' FROM h21_csv c
  WHERE provider_id <> '' AND (SELECT count(*) FROM h21_csv d WHERE d.provider_id = c.provider_id) > 1;
INSERT INTO h21_errors SELECT line_no, provider_id, 'provider_id', 'không có trên database (not found)' FROM h21_csv c
  WHERE provider_id <> '' AND NOT EXISTS (SELECT 1 FROM public.provider_profiles p WHERE p.provider_id::text = c.provider_id);
INSERT INTO h21_errors SELECT line_no, provider_id, 'dien_thoai_moi', 'SĐT không hợp lệ (invalid phone)' FROM h21_csv
  WHERE phone_new IS NOT NULL AND NOT pg_temp.h21_phone_ok(phone_new);
INSERT INTO h21_errors SELECT line_no, provider_id, 'dien_thoai_moi', 'là SĐT giả (fake phone)' FROM h21_csv
  WHERE phone_new IS NOT NULL AND pg_temp.h21_is_fake('phone_number', phone_new);
INSERT INTO h21_errors SELECT line_no, provider_id, 'email_moi', 'email sai định dạng (invalid e-mail)' FROM h21_csv
  WHERE email_new IS NOT NULL AND NOT pg_temp.h21_email_ok(email_new);
INSERT INTO h21_errors SELECT line_no, provider_id, 'email_moi', 'là email giả (fake e-mail)' FROM h21_csv
  WHERE email_new IS NOT NULL AND pg_temp.h21_is_fake('business_email', email_new);

DO $do$
DECLARE n integer; msg text;
BEGIN
  SELECT count(*), string_agg(format('dòng %s, provider_id %s, cột %s: %s', line_no, coalesce(nullif(provider_id, ''), '(trống)'), col, reason), E'\n' ORDER BY line_no, col)
    INTO n, msg FROM h21_errors;
  IF n > 0 THEN RAISE EXCEPTION E'H21: % lỗi trong CSV, DỪNG, không đổi gì (nothing was changed):\n%', n, msg; END IF;
END
$do$;
