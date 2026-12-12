#!/usr/bin/env bash
# H21: write the versions h21_contacts_apply.sql WILL change into <folder>/h21_contacts_backup.csv
# (provider_id, version_no, kind, old_contact, new_contact; contact_information as JSON). Run it right BEFORE the real apply:
# h21_contacts_restore.sql puts phone_number / business_email back from old_contact where the version still holds new_contact.
# The file holds real contacts: the folder must be OUTSIDE the repository, new or empty; it gets mode 700, the file 600.
# Writes nothing to the data (temp tables in one rolled-back transaction).
# Usage:  bash supabase/manual/h21_contacts_backup.sh <csv> "$HOME/Desktop/h21-backup-$(date +%Y%m%d-%H%M)"
# Needs psql on PATH and the owner connection in PG*. Refuses unless the project ref in PGUSER is the PROD ref or HAB_H21_ANY_DB=1 (local tests).
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
csv="${1:-}"; dir="${2:-}"
{ [ -n "$csv" ] && [ -n "$dir" ]; } || { echo "usage: $0 <csv> <backup folder outside the repository>" >&2; exit 2; }
if [ "${HAB_H21_ANY_DB:-0}" != 1 ]; then [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] || { echo "refusing: PGUSER does not name the PROD project ref" >&2; exit 2; }; fi
[ -f "$csv" ] || { echo "CSV not found: $csv" >&2; exit 2; }
case "$dir" in *"'"*|*'"'*|*$'\n'*) echo "folder name must not contain quotes or newlines" >&2; exit 2;; esac
command -v psql >/dev/null || { echo "psql not found on PATH" >&2; exit 2; }
repo="$(git -C "$here" rev-parse --show-toplevel 2>/dev/null || true)"
abs_parent="$(cd "$(dirname "$dir")" 2>/dev/null && pwd || true)"
if [ -n "$repo" ] && [ -n "$abs_parent" ]; then case "$abs_parent/$(basename "$dir")/" in "$repo"/*) echo "refusing: $dir is inside the repository $repo" >&2; exit 2;; esac; fi
mkdir -p "$dir"; dir="$(cd "$dir" && pwd)"
[ -z "$(ls -A "$dir")" ] || { echo "refusing: $dir is not empty" >&2; exit 2; }
chmod 700 "$dir"; umask 077
{
  echo '\set ON_ERROR_STOP on'
  echo 'BEGIN;'
  echo "\\ir $here/h21_contacts_rules.sql"
  echo "\\ir $here/h21_contacts_load.sql"
  echo "\\ir $here/h21_contacts_plan.sql"
  echo "\\copy (SELECT provider_id, version_no, kind, old_contact::text, new_contact::text FROM h21_target ORDER BY provider_id COLLATE \"C\", version_no) TO '$dir/h21_contacts_backup.csv' CSV HEADER"
  echo 'ROLLBACK;'
} | psql -X -v ON_ERROR_STOP=1 -v csv="$csv" -f - | grep -E '^COPY [0-9]+$' > "$dir/.copy-counts" || { echo "backup failed (see the psql error above)" >&2; exit 1; }
echo "Backup written to $dir/h21_contacts_backup.csv ($(sed 's/^COPY //' "$dir/.copy-counts") rows). Compare with versions_to_change of the survey."
rm -f "$dir/.copy-counts"
