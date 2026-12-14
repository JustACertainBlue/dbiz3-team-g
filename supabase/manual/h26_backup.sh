#!/usr/bin/env bash
# H26: write the values h26_apply.sql WILL change into <folder>/h26_backup.csv (part, tbl, pk, col, old_json, new_json; every value
# as JSON). Run it right BEFORE the real apply: h26_restore.sql puts old_json back where the cell still holds new_json.
# The file can hold names and texts written by people: the folder must be OUTSIDE the repository, new or empty; it gets mode 700,
# the file 600. Writes nothing to the data (temp tables in one rolled-back transaction).
# Note part 2 (archived_at = now()): new_json is the time of the backup, so h26_restore.sql matches part 2 on "archived_at is not
# NULL and was NULL before" instead (see there).
# Usage:  bash supabase/manual/h26_backup.sh "$HOME/Desktop/h26-backup-$(date +%Y%m%d-%H%M)"
# Needs psql on PATH and the owner connection in PG*. Refuses unless the project ref in PGUSER is the PROD ref or HAB_H26_ANY_DB=1 (local tests).
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
dir="${1:-}"
[ -n "$dir" ] || { echo "usage: $0 <backup folder outside the repository>" >&2; exit 2; }
if [ "${HAB_H26_ANY_DB:-0}" != 1 ]; then [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] || { echo "refusing: PGUSER does not name the PROD project ref" >&2; exit 2; }; fi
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
  echo "\\ir $here/h26_rules.sql"
  echo "\\ir $here/h26_plan.sql"
  echo "\\copy (SELECT part, tbl, pk, col, old_json::text, new_json::text FROM h26_target ORDER BY part, tbl, pk COLLATE \"C\", col) TO '$dir/h26_backup.csv' CSV HEADER"
  echo 'ROLLBACK;'
} | psql -X -v ON_ERROR_STOP=1 -f - | grep -E '^COPY [0-9]+$' > "$dir/.copy-counts" || { echo "backup failed (see the psql error above)" >&2; exit 1; }
echo "Backup written to $dir/h26_backup.csv ($(sed 's/^COPY //' "$dir/.copy-counts") rows). Compare with rows_to_change of the survey."
rm -f "$dir/.copy-counts"
