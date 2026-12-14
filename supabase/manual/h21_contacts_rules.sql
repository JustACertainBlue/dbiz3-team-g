-- H21: the ONE definition of a fake workshop contact and of the phone / e-mail normalisation, used by every h21_contacts_* script
-- and checked by tests/postgres-local/h21-contacts.test.ts. Session-only functions (pg_temp): nothing is created in the database.
--   fake phone : +84900000000 after normalisation (so also 0900000000, 84900000000, +84 900 000 000)
--   fake e-mail: ends with @example.invalid, or starts with demo84-  (after trim + lower case)
--   phone      : drop spaces (also no-break), dots, dashes, brackets; a 9-digit string starting 3/5/7/8/9 (leading 0 lost by
--                Excel/Numbers) → +84…; 0… → +84…; 84… → +84…. Valid only if it then matches ^\+84[1-9][0-9]{8,9}$
--                (no 0 right after +84: "+84 0912 345 678" STOPs; decision 13/12).
--   e-mail     : trim, lower case; valid if it looks like local@domain.tld.

CREATE OR REPLACE FUNCTION pg_temp.h21_norm_phone(raw text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE
    WHEN s = '' THEN NULL
    WHEN s ~ '^[35789][0-9]{8}$' THEN '+84' || s
    WHEN s ~ '^0[0-9]+$' THEN '+84' || substr(s, 2)
    WHEN s ~ '^84[0-9]+$' THEN '+' || s
    ELSE s END
  FROM (SELECT regexp_replace(translate(coalesce(raw, ''), chr(160), ' '), '[[:space:].()-]', '', 'g') AS s) t
$f$;

CREATE OR REPLACE FUNCTION pg_temp.h21_phone_ok(phone text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $f$
  SELECT coalesce(phone ~ '^\+84[1-9][0-9]{8,9}$', false)
$f$;

CREATE OR REPLACE FUNCTION pg_temp.h21_norm_email(raw text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT nullif(lower(regexp_replace(translate(coalesce(raw, ''), chr(160), ' '), '^[[:space:]]+|[[:space:]]+$', '', 'g')), '')
$f$;

CREATE OR REPLACE FUNCTION pg_temp.h21_email_ok(email text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $f$
  SELECT coalesce(email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:].]+$', false)
$f$;

-- field = 'phone_number' | 'business_email'; value as stored (or as typed in the CSV)
CREATE OR REPLACE FUNCTION pg_temp.h21_is_fake(field text, value text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $f$
  SELECT coalesce(CASE field
    WHEN 'phone_number' THEN pg_temp.h21_norm_phone(value) = '+84900000000'
    WHEN 'business_email' THEN pg_temp.h21_norm_email(value) LIKE '%@example.invalid' OR pg_temp.h21_norm_email(value) LIKE 'demo84-%'
  END, false)
$f$;
