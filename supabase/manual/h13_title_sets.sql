-- H13 part B (Entry 163). Shared by h13_tester_survey.sql, h13_tester_backup.sh and h13_title_fix.sql. NOT run on its own.
-- h13_ttl = user_accounts whose "title" (Chức danh, shown under the name on "Tài khoản của tôi") contains the leftover fixture text,
-- with the default title for the role: Local_Provider -> "Chủ xưởng", Tour_Agency -> "Đại diện đơn vị", any other role -> "Chuyên viên".
-- Only the "title" column is ever changed. No code change: real titles (e.g. "Đại diện đơn vị") keep showing as designed.
SET client_min_messages = warning;
CREATE TEMP TABLE h13_ttl AS
  SELECT u.user_id, u.role_code, u.admin_type, u.title AS old_title,
         CASE u.role_code WHEN 'Local_Provider' THEN 'Chủ xưởng' WHEN 'Tour_Agency' THEN 'Đại diện đơn vị' ELSE 'Chuyên viên' END AS new_title
  FROM public.user_accounts u
  WHERE u.title ILIKE '%synthetic fixture%' OR u.title ILIKE '%not a real account%';
