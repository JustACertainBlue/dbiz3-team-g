-- H26 survey (READ ONLY), run BY HAND: what h26_apply.sql would change (parts 1, 2, 4, 5a, 5b, 5c of h26_plan.sql), the counts of
-- the report, and the rows kept for a decision by hand. Prints ids, labels and counts only: no names, no e-mail, no text values.
-- Runs inside a transaction that ends in ROLLBACK (only temp tables and session functions are written). Reads the tables of
-- h26_plan.sql once each (manual, not part of the app); SET LOCAL statement_timeout 120s.
--   [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h26_survey.sql
-- Note rows_to_change: h26_apply.sql -v apply=1 needs it as -v expect=<n>.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL client_min_messages = warning;
SET LOCAL statement_timeout = '120s';
\ir h26_rules.sql
\ir h26_plan.sql

\echo '== H26 S1: values to change, per part and column =='
SELECT part, tbl, col, count(*) AS n FROM h26_target GROUP BY part, tbl, col ORDER BY part, tbl, col;

\echo '== H26 S2: rows_to_change (use as -v expect=<n> for apply=1) =='
SELECT count(*) AS rows_to_change FROM h26_target;

\echo '== H26 S3: counts for the report (nothing changed by these) =='
SELECT part, label, n FROM h26_counts ORDER BY part, label;

\echo '== H26 S4: kept for a decision by hand (ids only) =='
SELECT part, tbl, pk, label FROM h26_manual ORDER BY part, tbl, pk COLLATE "C";

\echo '== H26 S5: neutral sentences that would be written (part 4), per sentence =='
SELECT tbl, new_json #>> '{}' AS cau_moi, count(*) AS n FROM h26_target WHERE part = '4' GROUP BY 1, 2 ORDER BY 1, 2;
ROLLBACK;
