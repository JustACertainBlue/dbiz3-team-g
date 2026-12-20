#!/usr/bin/env bash
# H27: write the holds h27_apply.sql WILL change into <folder>/h27_backup.csv (booking_id, kind, old_hold, new_hold; times as ISO
# text). Run it right BEFORE the real apply: h27_restore.sql puts old_hold back where the booking still holds new_hold.
# A 'late' new hold depends on the run time (now() + 2 h), so for those rows the restore matches on "still On hold and the hold is
# still before the old one" instead (see there). The file holds ids and times only, but it is kept OUTSIDE the repository like the
# other manual backups: the folder must be new or empty; it gets mode 700, the file 600. Writes nothing to the data.
# Usage:  bash supabase/manual/h27_backup.sh "$HOME/Desktop/h27-backup-$(date +%Y%m%d-%H%M)"
# Needs psql on PATH and the owner connection in PG*. Refuses unless the project ref in PGUSER is the PROD ref or HAB_H27_ANY_DB=1 (local tests).
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
dir="${1:-}"
[ -n "$dir" ] || { echo "usage: $0 <backup folder outside the repository>" >&2; exit 2; }
if [ "${HAB_H27_ANY_DB:-0}" != 1 ]; then [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] || { echo "refusing: PGUSER does not name the PROD project ref" >&2; exit 2; }; fi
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
  echo "\\ir $here/h27_rules.sql"
  echo "\\ir $here/h27_plan.sql"
  echo "\\copy (SELECT booking_id, kind, to_json(old_hold) #>> '{}' AS old_hold, to_json(new_hold) #>> '{}' AS new_hold FROM h27_target ORDER BY booking_id) TO '$dir/h27_backup.csv' CSV HEADER"
  echo 'ROLLBACK;'
} | psql -X -v ON_ERROR_STOP=1 -f - | grep -E '^COPY [0-9]+$' > "$dir/.copy-counts" || { echo "backup failed (see the psql error above)" >&2; exit 1; }
echo "Backup written to $dir/h27_backup.csv ($(sed 's/^COPY //' "$dir/.copy-counts") rows). Compare with rows_to_change of the survey."
rm -f "$dir/.copy-counts"
