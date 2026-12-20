-- H29: the team's replacement sentences, read from a CSV kept OUTSIDE the repository (UTF-8, header row):
--   ma,cot,cau_so,cau_moi
--   ma      the short id the survey prints (first 8 characters of the id)
--   cot     as the survey prints it: agency_profiles.description, agency_profiles.location.<key>, experiences.name, experiences.description
--   cau_so  the sentence number the survey prints (experiences.name is always 1)
--   cau_moi the new sentence, written by the team; empty = delete that sentence
-- Included by h29_survey.sql (optional -v csv=<file>), h29_apply.sql (required) and h29_backup.sh. Writes only a temp table.
CREATE TEMP TABLE IF NOT EXISTS h29_csv(ma text, cot text, cau_so text, cau_moi text);
\if :{?csv}
TRUNCATE h29_csv;
\set h29_copy '\\copy h29_csv FROM ' :'csv' ' WITH (FORMAT csv, HEADER true, ENCODING ''UTF8'')'
:h29_copy
\endif
