#!/usr/bin/env bash
# H17 (Entry 166): export what h17_booking_terms_fill.sql (A1) and h17_address_fix.sql (C) would change, so h17_restore.sql can put it back.
# Usage:  bash supabase/manual/h17_backup.sh <empty-or-new-folder-OUTSIDE-the-repository> fill|address
#   fill     before a real run of h17_booking_terms_fill.sql (A1)   address  before a real run of h17_address_fix.sql (C)
#   The other file is written with its header only, so h17_restore.sql of this folder undoes exactly that one run.
# Needs psql on PATH and the owner connection of the target database in PG* (docs/build/prod-h17-dat-cho-dia-chi.md).
# Take a NEW backup right before EACH real run (A1 runs twice). Files, written in one transaction that ends in ROLLBACK:
#   h17_fill_backup.csv  booking_id, old_snapshot, new_snapshot   (A1: Bookings that lack a key)
#   h17_addr_backup.csv  col, ref, old_value, new_value           (C: placeholder addresses)
# Prints ONLY the number of rows and the path of each file.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
dir="${1:-}"; part="${2:-}"
[ -n "$dir" ] && { [ "$part" = fill ] || [ "$part" = address ]; } || { echo "usage: $0 <backup folder outside the repository> fill|address" >&2; exit 2; }
fill_where=false; addr_where=false
[ "$part" = fill ] && fill_where=true
[ "$part" = address ] && addr_where=true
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
  echo "\\ir $here/h17_sets.sql"
  echo "\\copy (SELECT booking_id, old_snapshot::text AS old_snapshot, new_snapshot::text AS new_snapshot FROM h17_fill WHERE $fill_where ORDER BY booking_id) TO '$dir/h17_fill_backup.csv' CSV HEADER"
  echo "\\copy (SELECT col, ref, old_value, new_value FROM h17_addr WHERE $addr_where ORDER BY col, ref) TO '$dir/h17_addr_backup.csv' CSV HEADER"
  echo 'ROLLBACK;'
} | psql -X -v ON_ERROR_STOP=1 -f - | grep -E '^COPY [0-9]+$' > "$dir/.copy-counts" || { echo "backup failed (see the psql error above); nothing is usable in $dir" >&2; exit 1; }

echo "Backup ($part) written to $dir"
printf '  %-28s %6s rows  %s\n' "A1 bookings to fill" "$(sed -n 1p "$dir/.copy-counts" | sed 's/^COPY //')" "$dir/h17_fill_backup.csv"
printf '  %-28s %6s rows  %s\n' "C placeholder addresses" "$(sed -n 2p "$dir/.copy-counts" | sed 's/^COPY //')" "$dir/h17_addr_backup.csv"
rm -f "$dir/.copy-counts"
echo "Compare these counts with h17_survey.sql (A1 bookings_to_fill, C1 rows_matching), then keep the folder until the restore window has passed."
