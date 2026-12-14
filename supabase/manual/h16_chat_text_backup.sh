#!/usr/bin/env bash
# H16 (Entry 165): export (id, old text, new text) of every row h16_chat_text_fix.sql will change, so h16_chat_text_restore.sql can put the old text back.
# Usage:  bash supabase/manual/h16_chat_text_backup.sh <empty-or-new-folder-OUTSIDE-the-repository>
# Needs psql on PATH and the target connection in PG* (see docs/build/prod-h16-tin-nhan-demo.md). Read-only transaction that ends in ROLLBACK.
# Prints ONLY the number of rows and the path of each file, never row content. The files hold chat text: keep them private (mode 600, folder 700).
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
dir="${1:-}"
[ -n "$dir" ] || { echo "usage: $0 <backup folder outside the repository>" >&2; exit 2; }
case "$dir" in *"'"*|*'"'*|*$'\n'*) echo "folder name must not contain quotes or newlines" >&2; exit 2;; esac
command -v psql >/dev/null || { echo "psql not found on PATH" >&2; exit 2; }
mkdir -p "$dir"; dir="$(cd "$dir" && pwd)"
repo="$(git -C "$here" rev-parse --show-toplevel 2>/dev/null || true)"
if [ -n "$repo" ]; then case "$dir/" in "$repo"/*) echo "refusing: $dir is inside the repository $repo (chat text must not be committed)" >&2; rmdir "$dir" 2>/dev/null || true; exit 2;; esac; fi
[ -z "$(ls -A "$dir")" ] || { echo "refusing: $dir is not empty" >&2; exit 2; }
chmod 700 "$dir"; umask 077
{
  echo '\set ON_ERROR_STOP on'
  echo 'BEGIN;'
  echo "\\ir $here/h16_chat_text_sets.sql"
  echo "\\copy (SELECT message_id, old_text, new_text FROM h16_new ORDER BY message_id) TO '$dir/h16_chat_messages.csv' CSV HEADER"
  echo "\\copy (SELECT history_id, old_reason, new_reason FROM h16_rsn ORDER BY history_id) TO '$dir/h16_booking_status_history.csv' CSV HEADER"
  echo 'ROLLBACK;'
} | psql -X -v ON_ERROR_STOP=1 -f - | grep -E '^COPY [0-9]+$' > "$dir/.copy-counts" || { echo "backup failed (see the psql error above); nothing is usable in $dir" >&2; exit 1; }
echo "Backup written to $dir"
printf '  %-24s %6s rows  %s\n' chat_messages "$(sed -n 1p "$dir/.copy-counts" | sed 's/^COPY //')" "$dir/h16_chat_messages.csv"
printf '  %-24s %6s rows  %s\n' booking_status_history "$(sed -n 2p "$dir/.copy-counts" | sed 's/^COPY //')" "$dir/h16_booking_status_history.csv"
rm -f "$dir/.copy-counts"
echo "Compare these counts with h16_chat_text_survey.sql, then keep the folder until the restore window has passed."
