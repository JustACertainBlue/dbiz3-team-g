#!/usr/bin/env bash
# H10 (Entry 156): export the rows h10_tester_delete.sql will delete to CSV files, so h10_tester_restore.sql can put them back.
# Usage:  bash supabase/manual/h10_tester_backup.sh <empty-or-new-folder-OUTSIDE-the-repository>
# Needs psql on PATH and the owner connection of the target database in PG* (see docs/build/prod-h10-xoa-tester.md).
# Names other than the default: H10_AGENCY_NAME='…' H10_PROVIDER_NAME='…'.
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

tables=(stored_files quote_requests bookings chat_sessions chat_messages chat_participants chat_attachments booking_status_history)
{
  echo '\set ON_ERROR_STOP on'
  [ -z "${H10_AGENCY_NAME:-}" ] || printf '\\set agency_name %s\n' "'${H10_AGENCY_NAME//\'/\'\'}'"
  [ -z "${H10_PROVIDER_NAME:-}" ] || printf '\\set provider_name %s\n' "'${H10_PROVIDER_NAME//\'/\'\'}'"
  echo 'BEGIN;'
  echo "\\ir $here/h10_tester_sets.sql"
  echo "\\copy (SELECT t.* FROM public.stored_files t WHERE t.file_id IN (SELECT file_id FROM h10_files) ORDER BY 1) TO '$dir/h10_stored_files.csv' CSV HEADER"
  echo "\\copy (SELECT t.* FROM public.quote_requests t WHERE t.quote_request_id IN (SELECT quote_request_id FROM h10_qr) ORDER BY 1) TO '$dir/h10_quote_requests.csv' CSV HEADER"
  echo "\\copy (SELECT t.* FROM public.bookings t WHERE t.booking_id IN (SELECT booking_id FROM h10_bk) ORDER BY 1) TO '$dir/h10_bookings.csv' CSV HEADER"
  echo "\\copy (SELECT t.* FROM public.chat_sessions t WHERE t.chat_session_id IN (SELECT chat_session_id FROM h10_cs) ORDER BY 1) TO '$dir/h10_chat_sessions.csv' CSV HEADER"
  echo "\\copy (SELECT t.* FROM public.chat_messages t WHERE t.message_id IN (SELECT message_id FROM h10_msg) ORDER BY t.sent_at, t.message_id) TO '$dir/h10_chat_messages.csv' CSV HEADER"
  echo "\\copy (SELECT t.* FROM public.chat_participants t WHERE t.chat_session_id IN (SELECT chat_session_id FROM h10_cs) ORDER BY 1, 2) TO '$dir/h10_chat_participants.csv' CSV HEADER"
  echo "\\copy (SELECT t.* FROM public.chat_attachments t WHERE t.attachment_id IN (SELECT attachment_id FROM h10_att) ORDER BY 1) TO '$dir/h10_chat_attachments.csv' CSV HEADER"
  echo "\\copy (SELECT t.* FROM public.booking_status_history t WHERE t.history_id IN (SELECT history_id FROM h10_hist) ORDER BY 1) TO '$dir/h10_booking_status_history.csv' CSV HEADER"
  echo 'ROLLBACK;'
} | psql -X -v ON_ERROR_STOP=1 -f - | grep -E '^COPY [0-9]+$' > "$dir/.copy-counts" || { echo "backup failed (see the psql error above); nothing is usable in $dir" >&2; exit 1; }

n=0
echo "Backup written to $dir"
for t in "${tables[@]}"; do
  n=$((n + 1)); rows="$(sed -n "${n}p" "$dir/.copy-counts" | sed 's/^COPY //')"
  printf '  %-24s %6s rows  %s\n' "$t" "${rows:-?}" "$dir/h10_$t.csv"
done
rm -f "$dir/.copy-counts"
echo "Compare these counts with h10_tester_survey.sql, then keep the folder until the restore window has passed."
