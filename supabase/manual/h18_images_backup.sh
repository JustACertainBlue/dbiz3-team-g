#!/usr/bin/env bash
# H18 (Entry 167): write the rows h18_images_apply.sql WILL insert into <folder>/h18_images_backup.csv (profile_media_id, experience_id, file_id,
# category, display_order). Run it BEFORE the copy: h18_images_restore.sql deletes exactly these rows. Writes nothing to the data (temp tables in one rolled-back transaction).
# Usage:  bash supabase/manual/h18_images_backup.sh <empty-or-new-folder-OUTSIDE-the-repository>
# Needs psql on PATH and the owner connection in PG*. Refuses unless the project ref in PGUSER is the PROD ref or HAB_H18_ANY_DB=1 (local tests).
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
dir="${1:-}"
[ -n "$dir" ] || { echo "usage: $0 <backup folder outside the repository>" >&2; exit 2; }
if [ "${HAB_H18_ANY_DB:-0}" != 1 ]; then [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] || { echo "refusing: PGUSER does not name the PROD project ref" >&2; exit 2; }; fi
case "$dir" in *"'"*|*'"'*|*$'\n'*) echo "folder name must not contain quotes or newlines" >&2; exit 2;; esac
command -v psql >/dev/null || { echo "psql not found on PATH" >&2; exit 2; }
mkdir -p "$dir"; dir="$(cd "$dir" && pwd)"
repo="$(git -C "$here" rev-parse --show-toplevel 2>/dev/null || true)"
if [ -n "$repo" ]; then case "$dir/" in "$repo"/*) echo "refusing: $dir is inside the repository $repo" >&2; rmdir "$dir" 2>/dev/null || true; exit 2;; esac; fi
[ -z "$(ls -A "$dir")" ] || { echo "refusing: $dir is not empty" >&2; exit 2; }
chmod 700 "$dir"; umask 077
{
  echo '\set ON_ERROR_STOP on'
  echo 'BEGIN;'
  echo "\\ir $here/h18_images_sets.sql"
  echo "\\copy (SELECT profile_media_id, experience_id, file_id, category, display_order FROM h18_plan ORDER BY experience_id, display_order) TO '$dir/h18_images_backup.csv' CSV HEADER"
  echo 'ROLLBACK;'
} | psql -X -v ON_ERROR_STOP=1 -f - | grep -E '^COPY [0-9]+$' > "$dir/.copy-counts" || { echo "backup failed (see the psql error above)" >&2; exit 1; }
echo "Backup written to $dir/h18_images_backup.csv ($(sed 's/^COPY //' "$dir/.copy-counts") rows). Compare with H1 rows_to_insert of the survey."
rm -f "$dir/.copy-counts"
