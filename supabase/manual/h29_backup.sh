#!/usr/bin/env bash
# H29: write the columns h29_apply.sql WILL change into <folder>/h29_backup.csv (tbl, pk, col, old_json, new_json). Run it right BEFORE
# the real apply, with the same CSV: h29_restore.sql puts old_json back where the column still holds new_json. The file holds the
# old and new texts of those columns, so it is kept OUTSIDE the repository like the other manual backups: the folder must be new or
# empty; it gets mode 700, the file 600. The replacement CSV must be outside the repository too. Writes nothing to the data.
# Usage:  bash supabase/manual/h29_backup.sh "$HOME/Desktop/h29-backup-$(date +%Y%m%d-%H%M)" "$HOME/Desktop/h29-cau-moi.csv"
# Needs psql on PATH and the owner connection in PG*. Refuses unless the project ref in PGUSER is the PROD ref or HAB_H29_ANY_DB=1 (local tests).
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
dir="${1:-}"
csv="${2:-}"
[ -n "$dir" ] && [ -n "$csv" ] || { echo "usage: $0 <backup folder outside the repository> <replacement CSV outside the repository>" >&2; exit 2; }
if [ "${HAB_H29_ANY_DB:-0}" != 1 ]; then [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] || { echo "refusing: PGUSER does not name the PROD project ref" >&2; exit 2; }; fi
for value in "$dir" "$csv"; do case "$value" in *"'"*|*'"'*|*$'\n'*) echo "paths must not contain quotes or newlines" >&2; exit 2;; esac; done
command -v psql >/dev/null || { echo "psql not found on PATH" >&2; exit 2; }
[ -f "$csv" ] || { echo "CSV not found: $csv" >&2; exit 2; }
repo="$(git -C "$here" rev-parse --show-toplevel 2>/dev/null || true)"
csv="$(cd "$(dirname "$csv")" && pwd)/$(basename "$csv")"
abs_parent="$(cd "$(dirname "$dir")" 2>/dev/null && pwd || true)"
if [ -n "$repo" ]; then
  case "$csv" in "$repo"/*) echo "refusing: $csv is inside the repository $repo" >&2; exit 2;; esac
  if [ -n "$abs_parent" ]; then case "$abs_parent/$(basename "$dir")/" in "$repo"/*) echo "refusing: $dir is inside the repository $repo" >&2; exit 2;; esac; fi
fi
mkdir -p "$dir"; dir="$(cd "$dir" && pwd)"
[ -z "$(ls -A "$dir")" ] || { echo "refusing: $dir is not empty" >&2; exit 2; }
chmod 700 "$dir"; umask 077
{
  echo '\set ON_ERROR_STOP on'
  echo 'BEGIN;'
  echo 'SET LOCAL client_min_messages = warning;'
  echo "\\ir $here/h29_rules.sql"
  echo "\\ir $here/h29_load_csv.sql"
  echo "\\ir $here/h29_plan.sql"
  echo "SELECT CASE WHEN count(*) > 0 THEN pg_temp.h29_fail('H29: ' || count(*) || ' CSV row(s) cannot be applied (see S4 of the survey)') END FROM h29_problems;"
  echo "\\copy (SELECT tbl, pk, col, old_json::text AS old_json, new_json::text AS new_json FROM h29_target ORDER BY tbl, pk, col) TO '$dir/h29_backup.csv' CSV HEADER"
  echo 'ROLLBACK;'
} | psql -X -v ON_ERROR_STOP=1 -v csv="$csv" -f - | grep -E '^COPY [0-9]+$' | tail -n 1 > "$dir/.copy-counts" || { echo "backup failed (see the psql error above)" >&2; exit 1; }
# the last COPY line is the backup file (the first one is the CSV read by h29_load_csv.sql)
[ -s "$dir/.copy-counts" ] || { echo "backup failed (see the psql error above)" >&2; exit 1; }
echo "Backup written to $dir/h29_backup.csv ($(sed 's/^COPY //' "$dir/.copy-counts") rows). Compare with rows_to_change of the survey."
rm -f "$dir/.copy-counts"
