# PROD guide: H16, rewrite the sample text in chat messages (A) and the name / avatar of the other side in the thread (B)

Owner of the run: Khánh Linh (human). Decision of 09/12. The agent has **not** run anything on DEV or PROD. It ran every script on a throw-away local PostgreSQL
(`hab_tmp_h15`, Postgres.app 17, all migrations applied) with synthetic rows: `tests/postgres-local/h16-chat-text.test.ts` (7 tests). PROD project ref: **`pdeioligjeksgfnodgzs`**.
Connection: load `PG*` exactly as in `docs/build/prod-migrate-supabase.md` §1.2 B.1 (do not paste the values anywhere). **Every psql command below starts with the ref check**
`[ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] &&` so a wrong connection stops before anything runs.
Needs the branch `chore/h16-tin-nhan-demo` (or `main` once merged). No migration, no deploy for A: only these scripts. B is a code change (deploy with the next release).

## 1. Part A: what changes

PROD survey of 09/12 15:45 (read-only, by Khánh Linh): 305 messages, **283** match the sample text (form a 200, form b 76, form c 7), **200** `booking_status_history.reason`
(193 of the shape `hab-demo-N-N-vN: simulated <status>` and 7 `[DEMO] Đoàn đổi kế hoạch; tình huống hủy giả lập`).
Only three EXACT forms are rewritten (anchored `^…$`; any other sample-like text stops the script):

| Form | Text today | Becomes |
|---|---|---|
| (a) 200 Booking Update | `[DEMO] Booking (On hold\|Booked\|Completed\|Cancelled); dữ liệu giả lập.` | `Đặt chỗ chuyển sang Chờ thanh toán.` / `Đã thanh toán.` / `Hoàn thành.` / `Đã huỷ.` (these messages are hidden in the UI since H6b; data cleanup only) |
| (b) 76 Quote Request / User Text | `[DEMO] Nhờ tư vấn [DEMO] <name> N · Xưởng N, đoàn N khách. Yêu cầu mẫu, không phải giao dịch thật.` | one of 5 "company asks the workshop" sentences, picked by `hashtextextended(message_id)` (same id, same sentence) |
| (c) 7 Booking Update | `Booking Đã huỷ: [DEMO] <name> N · Xưởng N, YYYY-MM-DD HH:MM–HH:MM, N pax, 1,200,000 VND` (thousands with commas, 2 or 3 groups) | `Đặt chỗ chuyển sang Đã huỷ.` |

Form (b): experience name = the **real** `experiences.name` (message → quote request → booking → chat); with none, the name in the text without `[DEMO] ` and the trailing number.
Guests = `đoàn N khách` of the message itself. Date = start of the booking in Hanoi time when the message has a booking; otherwise a variant without a date.
"Xưởng N" is dropped. The sender must be a `Tour_Agency` user (`user_accounts.role_code`, not `agency_profiles.user_id`): any other sender **stops** the script.
Templates (`{n}` guests, `{d}` dd/mm; the `no date` variant drops the date words):
1. `Chào xưởng, bên mình có đoàn {n} khách muốn tham gia "{tên}" ngày {d}, xưởng còn nhận không ạ?`
2. `Xin chào, mình đang tìm hiểu "{tên}" cho đoàn {n} khách. Xưởng cho mình hỏi lịch và giá nhé.` (no date slot)
3. `Chào xưởng, bên mình muốn đặt "{tên}" cho {n} khách vào {d}. Mong xưởng tư vấn thêm giúp.`
4. `Mình quan tâm đến "{tên}", đoàn khoảng {n} người. Xưởng gửi giúp mình thông tin chi tiết được không ạ?` (no date slot)
5. `Chào xưởng, đoàn bên mình có {n} khách, dự kiến {d}. Xưởng có thể nhận "{tên}" không?`

`booking_status_history.reason` (every row that looks like sample text, 200 on PROD) becomes a neutral reason of the target status:
`On hold` → `Đặt chỗ được giữ chờ thanh toán.`, `Booked` → `Xưởng xác nhận đã nhận thanh toán.`, `Completed` → `Đoàn đã hoàn thành trải nghiệm.`, `Cancelled` → `Công ty lữ hành đổi kế hoạch.`
(the survey prints the real shapes first: **approve the wording from section 6 of the survey**; every row of a status gets the same neutral sentence, whatever its old shape). Public names (experiences, workshops, companies, accounts) are **not touched**.
Not changed: `message_id`, `sender_user_id`, `sent_at`, kind, order, number of rows, real messages, attachments.

| File (`supabase/manual/`) | What |
|---|---|
| `h16_chat_text_survey.sql` | read only; counts, stray shapes, 5 examples before / after per form, the reasons |
| `h16_chat_text_backup.sh <folder outside the repo>` | CSV `(id, old, new)` of every row the fix will change |
| `h16_chat_text_fix.sql` | one transaction, `lock_timeout 5s`, advisory locks booking → pair → chat; **ends in ROLLBACK unless `-v apply=1`**; trigger `chat_message_immutable_trg` off inside the transaction and back on before the end; needs the table **owner** |
| `h16_chat_text_restore.sql` | undo (`-v dir=<folder>`); a row is restored only while it still holds the text the fix wrote |
| `h16_chat_text_sets.sql` | shared; never run on its own |

The fix stops (nothing changed) when: sample-like text matches neither exact form; a form-(b) sender is not a `Tour_Agency`; a message has no experience name; a reason has no rule;
rows updated ≠ rows counted; or `demo|giả lập|yêu cầu mẫu|giao dịch thật|Xưởng N` is still found in `chat_messages.text` or `booking_status_history.reason` afterwards.
**Unverified on PROD:** the exact characters of the real text (the separator `·` and the spaces are taken from the screenshots). If one differs, the messages count as "stray" and the script stops: tell the agent the shape from survey section 2.

## 2. Order (survey → backup → dry run → real → survey)

Check the owner first: `psql -X -c "SELECT tableowner, current_user FROM pg_tables WHERE tablename='chat_messages'"` → both equal.

```bash
cd ~/Desktop/dbiz3-prod && [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -f supabase/manual/h16_chat_text_survey.sql | tee ~/Desktop/h16-survey-before.txt
```
Check: section 1 `form_a` 200, `form_b` 76, `form_c` 7, `stray` **0**; 1b all `Tour_Agency`; section 3 `no_name_at_all` 0; sections 4, 5, 6b read the sentences; section 6 `reasons_to_change` 200, `reasons_without_rule` 0.

```bash
cd ~/Desktop/dbiz3-prod && [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && bash supabase/manual/h16_chat_text_backup.sh ~/Desktop/h16-backup-$(date +%Y%m%d)
```
Counts must be 283 and 200. The folder holds chat text: keep it private, outside the repository.

```bash
cd ~/Desktop/dbiz3-prod && [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v expect_msgs=283 -v expect_reasons=200 -f supabase/manual/h16_chat_text_fix.sql
```
Dry run: ends with `DRY RUN: ROLLBACK` and `chat_messages | 283 | 283`, `booking_status_history | 200 | 200`.

```bash
cd ~/Desktop/dbiz3-prod && [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v apply=1 -v expect_msgs=283 -v expect_reasons=200 -f supabase/manual/h16_chat_text_fix.sql
```
Ends with `apply=1: COMMIT`. Then run the survey again (first command): `form_a` 0, `form_b` 0, `form_c` 0, `stray` 0, `reasons_to_change` 0. Running the real command a second time changes nothing.

Undo (only if needed):
```bash
cd ~/Desktop/dbiz3-prod && [ "${PGUSER#*.}" = pdeioligjeksgfnodgzs ] && psql -X -v ON_ERROR_STOP=1 -v dir="$HOME/Desktop/h16-backup-YYYYMMDD" -f supabase/manual/h16_chat_text_restore.sql
```
Finish with `unset PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE PGSSLMODE PGSSLROOTCERT`.

## 3. Part B: name and avatar in the thread

`src/app/messages/message-view.ts`: `isTextBubble` = User Text, Attachment, or a Quote Request whose text is not a booking-request card (drawn as a normal bubble). `senderLabelIds` (name on the first
bubble of a run) and `avatarIds` (initials on the last) now group by `sender_user_id` and use that rule; the old code ignored such a Quote Request, so it had no name, no avatar and broke the run
(this is what the PROD screenshot showed for the sample messages). `page.tsx` decides "own message" by `sender_user_id === session.userId` instead of comparing names; the history API returns
`sender_user_id` per message (`src/lib/iac/chat-service.ts`). A day line always ends a run. No other change to screen 04.

## 4. Where the text came from

Not in the repository, not in git history (searched all branches). `data/seed/chat_messages.csv` and `data/scripts/generate_seed.py` only write two plain sentences, so a reload of the seed does not bring the text back
(`tests/unit/h16-no-sample-text-in-seed.test.ts`). The 283 rows came from a loader outside the repository; if it still exists somewhere, do not run it against PROD again.
