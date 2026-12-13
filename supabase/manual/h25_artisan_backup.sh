#!/usr/bin/env bash
# H25: write the versions h25_artisan_apply.sql WILL change into <folder>/h25_artisan_backup.csv
# (provider_id, version_no, kind, old_names, new_names; artisan_names as JSON). Run it right BEFORE the real apply:
# h25_artisan_restore.sql puts old_names back where the version still holds new_names.
# The file holds names of people: the folder must be OUTSIDE the repository, new or empty; it gets mode 700, the file 600.
# Writes nothing to the data (temp tables in one rolled-back transaction).
# Usage:  bash supabase/manual/h25_artisan_backup.sh "$HOME/Desktop/h25-backup-$(date +%Y%m%d-%H%M)"
# Needs psql on PATH and the owner connection in PG*. Refuses unless the project ref in PGUSER is the PROD ref or HAB_H25_ANY_DB=1 (local tests).
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
dir="${1:-}"
[ -n "$dir" ] || { echo "usage: $0 <backup folder outside the repository>" >&2; exit 2; }
if [ "${HAB_H25_ANY_DB:-0}" != 1 ]; then [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] || { echo "refusing: PGUSER does not name the PROD project ref" >&2; exit 2; }; fi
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
  echo "\\ir $here/h25_demo_rules.sql"
  echo "\\ir $here/h25_artisan_plan.sql"
  echo "\\copy (SELECT provider_id, version_no, kind, old_names::text, new_names::text FROM h25_target ORDER BY provider_id COLLATE \"C\", version_no) TO '$dir/h25_artisan_backup.csv' CSV HEADER"
  echo 'ROLLBACK;'
} | psql -X -v ON_ERROR_STOP=1 -f - | grep -E '^COPY [0-9]+$' > "$dir/.copy-counts" || { echo "backup failed (see the psql error above)" >&2; exit 1; }
echo "Backup written to $dir/h25_artisan_backup.csv ($(sed 's/^COPY //' "$dir/.copy-counts") rows). Compare with versions_to_change of the survey."
rm -f "$dir/.copy-counts"
