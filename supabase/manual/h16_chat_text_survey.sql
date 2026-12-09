-- H16 (Entry 165): READ ONLY survey of the sample text in chat messages and booking reasons. Nothing is written (TEMP tables only, ends in ROLLBACK).
-- Run from the repository root with the target connection loaded in PG* (see docs/build/prod-h16-tin-nhan-demo.md):
--   psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h16_chat_text_survey.sql
\set ON_ERROR_STOP on
\pset null '(none)'
BEGIN;
\ir h16_chat_text_sets.sql

\echo
\echo '== 1. Counts (chat_messages.text): form a, form b, form c, stray (sample-like text that matches NONE of the exact forms: must be 0), total messages =='
SELECT (SELECT count(*) FROM h16_msg WHERE form = 'a') AS form_a, (SELECT count(*) FROM h16_msg WHERE form = 'b') AS form_b, (SELECT count(*) FROM h16_msg WHERE form = 'c') AS form_c,
       (SELECT count(*) FROM h16_stray) AS stray, (SELECT count(*) FROM public.chat_messages) AS messages_total;
\echo '== 1b. Form a by status, form b by sender role (form b must all be Tour_Agency) =='
SELECT 'a ' || status AS what, count(*) FROM h16_msg WHERE form = 'a' GROUP BY status
UNION ALL SELECT 'c Cancelled', count(*) FROM h16_msg WHERE form = 'c'
UNION ALL SELECT 'b ' || COALESCE(sender_role, '(no sender)'), count(*) FROM h16_new WHERE form = 'b' GROUP BY sender_role ORDER BY 1;
\echo '== 2. Stray rows (shape only, numbers replaced by N). Any row here stops the fix =='
SELECT message_kind, regexp_replace(text, '[0-9]+', 'N', 'g') AS shape, count(*) FROM h16_stray GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 30;
\echo '== 3. Form b: rows with no real experience name (fallback to the name in the text), rows with no booking date =='
SELECT count(*) FILTER (WHERE exp_name IS NULL) AS no_name_at_all, count(*) FILTER (WHERE day IS NULL) AS without_date, count(*) AS form_b FROM h16_new WHERE form = 'b';
\echo '== 4. Five examples BEFORE / AFTER, form a =='
SELECT old_text AS before, new_text AS after FROM h16_new WHERE form = 'a' ORDER BY message_id LIMIT 5;
\echo '== 4c. Five examples BEFORE / AFTER, form c (cancelled booking line) =='
SELECT old_text AS before, new_text AS after FROM h16_new WHERE form = 'c' ORDER BY message_id LIMIT 5;
\echo '== 5. Five examples BEFORE / AFTER, form b (one per template when possible) =='
SELECT pick, old_text AS before, new_text AS after FROM (SELECT DISTINCT ON (pick) * FROM h16_new WHERE form = 'b' ORDER BY pick, message_id) s ORDER BY pick;
\echo '== 6. booking_status_history.reason: shape of the rows that look like sample text, with the neutral reason that replaces it =='
SELECT to_status, regexp_replace(old_reason, '[0-9]+', 'N', 'g') AS shape, new_reason, count(*) FROM h16_rsn GROUP BY 1, 2, 3 ORDER BY 1;
\echo '== 6b. Five examples of reasons BEFORE / AFTER =='
SELECT old_reason AS before, new_reason AS after FROM h16_rsn ORDER BY history_id LIMIT 5;
SELECT count(*) AS reasons_to_change, count(*) FILTER (WHERE new_reason IS NULL) AS reasons_without_rule FROM h16_rsn;
ROLLBACK;
