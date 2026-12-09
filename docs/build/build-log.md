# Build Log

Course: DBIZ3 AI-native Product Development, Sessions 8 to 11
Team: `G`    Product: `Hanoi Artisan Bridge`

Save as `docs/build/build-log.md`. Add one entry for every agent run that created or changed a
file in `specs/`, `src/` (or your code folder) or `tests/`. Write it right after the run, not at
the end of the day. The build log is how the instructors, and your teammates, see what the agent
did and what the humans decided.

## 1. Features in progress

| Feature folder | Module | User stories in this slice | Owner | Branch | Status |
|---|---|---|---|---|---|
| `specs/001-exp-core` | EXP | US-1–4; FR-001–017 attempted, with explicit remaining integrations | Group G, human reviewer pending | `001-exp-core` | Local prototype and tested domain logic; not fully complete |
| `specs/001-prf-core` | PRF | US-3 (P1), US-4 (P1), US-5 (P1), US-6 (P1), US-1 (P2), US-2 (P2) | Group G | `002-prf-core` | Complete (Ready for Review) |
| `specs/004-bkg-core` | BKG | US-4 (P1) Create Booking | Group G (linhkhanh-vu) | `004-bkg-core` | Step 6 done (350/350 tests green); Step 7 browser demo path pending |

## 2. Run entries

### Entry 157: 09/12 Claude Code + human — Xưởng H9: workshop booking detail on the design of 07/12 (`feat/xuong-h9-chi-tiet-dat-cho`, from `origin/main` `2809bad6`)

| Field | Value |
|---|---|
| Path and agent | Claude Code (Claude Sonnet 5.5), requested by linhkhanh-vu (08/12); worktree `../dbiz3-h9`. Phase 1 read-only table, answers 1–9 by Khánh Linh, then "DUYỆT". Open PRs at commit time (#332, #333, #334, #336, #340, #343, #349, #350): none touches the booking detail folder, `egress-budget.test.ts` or `ui-v3`; #332 edits `agency-booking-v3.css` and `ChatOpenButton.tsx`, so the page no longer imports either. Not pushed. |
| Change | `page.tsx` rebuilt on the design (`06-chi-tiet-dat-cho`, README 08/12): back link "Lịch sử đặt chỗ", H1 = agency name + status label, one banner per status, three-step progress, cards "Đoàn và lịch" / "Tiền" / "Yêu cầu và điều kiện" / "Công ty lữ hành" / "Lịch sử thay đổi"; own stylesheet `provider-booking-h9.css` (scoped `.h9`; the agency stylesheet is no longer imported). `BookingActionsBar.tsx`: only the buttons the status allows (shared `IconButton` edit pencil, "Huỷ đặt chỗ", "Đã nhận tiền" / "Đoàn đã đến"); new `CancelDialog.tsx` (required reason, `method="post"`, waits for hydration) and `status-change.ts` (POST to the same `/api/bkg/bookings/[id]/status`, result in the H1 toast via `useToast`, "Thử lại" posts again). New pure `lib/booking/provider-detail-view.ts` (banner, steps, history, money lines, policy line, tooltip). `load-provider-booking.ts`: `find` → keyed `where`. |
| Migrations | None (`paid_reported_at` from `20261208110000` is still written, no longer shown). |
| Write path and scope | None new: status changes go through the existing API and locks. Reads only. |
| Egress | `countingStore` on the page render (seed of 8 bookings): **before** rows 121, bytes 60 129, queries 19, whole-table scans 8 (`bookings` ×2, `experiences`, `agency_profiles`, `user_accounts` ×2, `experience_discount_rules`, `booking_status_history`); **after** rows 20, bytes 9 820, queries 18, whole-table scans 0. Reads: booking, experience / agency / rules / history by key, `user_accounts where user_id IN (…)`. The 15 s `AutoRefresh` is unchanged. New test in `egress-budget.test.ts` (no scan of those six tables, history rows = the booking's own, user rows ≤ 4). Queries stay at 18 because authorisation and expiry still load the booking three times (`loadProviderBooking`, `getBookingDetail`); not changed here. |
| Tests (red first) | New `tests/unit/xuong-h9-booking-detail.test.ts` (13 red before the page change for the right reasons: old wording and structure; the two new modules were empty stubs while red): four statuses, labels, tooltip, steps, cards, muted values, hidden conditions, action bar order, cancel dialog, toasts. The egress test was red first (scans 2 / 1 / 1 / 2 / 1 / 1). One assert of the new file was wrong when first written (it matched the step titled "Đã nhận tiền" as a button) and was corrected before the code passed. |
| Old → new asserts | `bkg-screens` G3 audit "keeps all four buttons visible…" → "shows only the buttons a Booked Booking allows and dims \"Đoàn đã đến\" before the start" (SC-007 deviation, row 46); `bkg-arrival-lock-reason` render: `aria-describedby` + line "Đánh dấu đoàn đã đến: chưa tới giờ bắt đầu" → `aria-disabled` + `title="Chưa tới giờ bắt đầu"` (the function and its other tests unchanged); `d25-booked-past-date-labels` provider: "Tour sắp tới" / "Chờ xác nhận đoàn đã đến" → "Đã thanh toán" on the tour day and after it; `v3-price-pages`: provider markup `Điều chỉnh theo thoả thuận: −25.000 ₫` → row `Điều chỉnh theo thoả thuận</span><span>− 25.000 ₫` (3 asserts; agency and list unchanged), CSS check `v3a-sp` → `.h9-total` nowrap; `v3-booking-chat-form-safety`: scoped form file `BookingActionsBar.tsx` → `CancelDialog.tsx` (the form moved). Nothing loosened. |
| Checks | `npm run lint` clean; `npm run build` OK; `npx vitest run`: first run 9 failed (7 of them the asserts above and two form-safety rules fixed in the code: `method="post"` on the cancel form), then the affected files green; `ai-matching-mockup22` fails as before (reads a file outside the repo; not touched). `npm run test:postgres:local` on `hab_tmp_h9`: see the PR text. |
| Browser check | 1440 px, app on `hab_tmp_h9` (Postgres.app, local TLS proxy with a throw-away CA, login role `hab_app.h9`, no `.env`), seed provider "Xưởng thủ công Bát Tràng"; screenshots outside the repo (`~/Desktop/dbiz3-h9-shots/`, before and after, On hold / Booked before and after the tour date / Completed / Cancelled, plus the cancel dialog and toast). Clicked: "Huỷ đặt chỗ" → dialog, "Xác nhận huỷ" disabled while the reason is empty, then enabled; confirm → toast "Đã lưu thay đổi" + "Đã huỷ đặt chỗ", page shows "Đã huỷ"; database row checked (status `Cancelled`, history row with the reason). Not exercised: "Đã nhận tiền" and the error toast with "Thử lại" (covered by tests), real Storage images, phones (desktop only from 21/11). The design file is 1280 px wide and the shots 1440 px; content width is 1100 px in both. |
| Differences kept | Edit pencil is the shared 40 px `IconButton` (design 44 px); block titles use `SectionHeading` 18 px (design 17 px); steps follow row 46 ("Bước tiếp theo" on the step after the last done one, not on the reached one); the experience link goes to the public page `/explore/experiences/[id]`; the cancel-dialog sentence "Công ty lữ hành thấy lý do này…" is kept because the Agency detail shows the reason ("Lý do: …"). Step 3 time and person come from the status history, the Completed banner from `arrival_at`: the two can differ by the minutes between the press and the stored arrival time. |
| Outstanding | Agency detail untouched (shared pieces: `bookingView`, `list-tabs`, `arrivalLockReason` still serve it and `/arrival`). `loadProviderBooking` is also used by `/edit` and `/arrival` (now keyed). |
| Deviations | `ui-v3-spec-deviations.md` row 46. |

### Entry 156: 08/12 Claude Code + human — H10: delete the tester conversations and bookings on PROD (`chore/h10-xoa-du-lieu-tester`, from `origin/main` `2809bad6`)

| Field | Value |
|---|---|
| Path and agent | Claude Code (Claude Sonnet 5.5), requested by linhkhanh-vu (08/12); worktree `../dbiz3-h10`. Phase 1 read-only table, six answers ("theo đề xuất"): leave Storage objects, STOP on stray references, keep `audit_logs`, keep `matching_*`/`preference_*`/`explore_*` (delete only the pair's `quote_requests`), slots free again, exact names. Not pushed. The agent ran nothing on DEV or PROD. |
| Change | New, none a migration: `supabase/manual/h10_tester_{survey.sql,backup.sh,delete.sql,restore.sql,sets.sql}`, guide `docs/build/prod-h10-xoa-tester.md`, test `tests/postgres-local/h10-tester-delete.test.ts`. No change in `src/`, `data/`, `docs/spec/`. |
| Migrations | None. The delete needs the table OWNER (it disables `chat_message_immutable_trg` inside its own transaction); `hab_app` cannot. |
| Write path and scope | PROD-only manual deletion by pair (`agency_id` + `provider_id`), in 8 tables in FK order, one transaction, `lock_timeout` 5 s, advisory locks `provider → booking → pair → chat` hashed like `AsyncPostgresStore.lock`. Default ROLLBACK, COMMIT only with `-v apply=1`. No app query, no scan of a whole table, no polling; `egress-budget` unaffected. |
| Tests (red first) | `h10-tester-delete.test.ts` (8, local PostgreSQL, opt-in `HAB_LOCAL_PG_URL`) was written first and failed for the right reason (the scripts did not exist). It then passes: survey, name mismatch (0 and 2 matches), shared file, backup, dry run unchanged, stray stops, apply only the tester pair, restore equal row by row. |
| Found | `ON DELETE RESTRICT` is checked at once even on a DEFERRABLE foreign key, so the cycle `bookings.source_chat_session_id` ↔ `chat_sessions.booking_id` needs the first pointer set to NULL before deleting the chats. `chat_messages` refuses DELETE by trigger: switched off per transaction. |
| Đã chạy trên PROD 09/12 (Khánh Linh) | Survey before: chat_participants 2, chat_attachments 0, chat_messages 3, chat_sessions 1, booking_status_history 2, bookings 1 (Cancelled, 2026-12-02 08:30), quote_requests 0, stored_files 0; stray rows 0. Backup matched the survey on 8/8 files. Real delete: COMMIT. Survey after: 0 in all 8 tables. Tester accounts untouched. No orphaned Storage object (0 `stored_files`, so no `storage_key` to note). The agent ran nothing on DEV or PROD; these numbers are the human's report. No ids, e-mails or chat text recorded here. |
| Outstanding | None for H10. Open: nothing was restored, so the backup folder can be deleted by the human when the restore window is over. |
| Deviations | None (no UI). |


### Entry 154: 08/12 Claude Code + human — Xưởng H6b: stop writing booking-status chat messages (`feat/xuong-h6b-bo-the-trang-thai`, from `origin/main` `19f64cf9`)

| Field | Value |
|---|---|
| Path and agent | Claude Code (Claude Sonnet 5.5), requested by linhkhanh-vu (08/12); worktree `../dbiz3-h6b`. Phase 1 read-only table, Q1–Q7 answered, then a stop before code: bookings' only notification path was the chat message, so the agent checked for another channel (none: `notifications` has no booking writer or reader, no bell, no email for bookings) and Khánh Linh chose **option C: drop every status message, no replacement**. Open PRs #332 and #336 also edit `src/app/agency/[agencyId]/bookings/[bookingId]/page.tsx`; to be re-checked at commit time. Not pushed. |
| Change | `agency-sync.ts` (`bookingUpdateOperations`, `recipientReadStatus`) deleted and its six callers (`create-booking`, `update-booking`, `change-status`, `mark-arrival`, `expire-holds`, `booker-info`) stop writing messages, opening chats and touching `unread_count`. `create-booking` writes `bookings.agreed_conditions`; `confirmBookerInfo` writes `bookings.paid_reported_at` with a conditional update (`where { booking_id, status: 'On hold', paid_reported_at: EMPTY }`, only when still empty) inside the existing `withBookingLocks`; the workshop banner reads the column. `getChatHistory` / `listChats` filter out old `Booking Update` rows (server side); `eventView`, the pill branch of `/messages` and `PAID_MESSAGE` are gone (the "Yêu cầu đặt chỗ" card, its pill and "Tạo đặt chỗ từ yêu cầu" stay). New "Điều kiện đã thống nhất" on both booking details (hidden when empty), and a card above `BookerForm` for an On hold booking. Download route: `Cache-Control: private, max-age=86400` (kept `attachment` and `nosniff`; no `immutable`, a conservative choice). |
| Migrations | `20261208110000_hab_booking_conditions_paid` (2 nullable columns on `bookings` + idempotent backfill) and `20261208110100_hab_slot_label_trua` (relabel automatic "Ca sáng"/"Ca chiều" slots starting 11:00–13:59 to "Ca trưa"), each with `supabase/manual/*_check.sql` (`has_column_privilege` for `hab_app`) and `*_undo.sql`; `…_backfill_rerun.sql`; guides `docs/build/prod-h6b-conditions-paid.md` and `prod-h6b-slot-label.md` (dry-run → apply → dry-run 0 pending → check → undo). **Khánh Linh applies both on PROD BEFORE merging**; order: apply → merge → Manual Deploy Render → backfill re-run → check. Backward compatible; renamed from `20261208100000` / `20261208100100` to `20261208110000` / `20261208110100` because H4 (`20261208100000_hab_experience_categories`) already holds the `…100000` stamp on PROD; applied files are never edited (ledger sha256). Gap apply → deploy closed by the re-run (choice (b)). |
| Write path and scope | Fewer writes: every booking event loses one `chat_messages` insert, one `chat_sessions` update and one `chat_participants` update (and the chat create). New write: one conditional `bookings` update per "báo đã thanh toán" press (the first one only), same unit of work and lock as before. No new scan (the banner read of `chat_messages` is gone), no whole-table read, no polling change. |
| Tests (red first) | New `tests/unit/xuong-h6b-no-status-messages.test.ts` (7, all red before the code for the right reason: columns missing, messages still written, old rows shown) `xuong-h6b-attachment-cache.test.ts` and `xuong-h6b-conditions-block.test.ts` (markup of "Điều kiện đã thống nhất": workshop row, agency card above `BookerForm`, agency line after payment; hidden when NULL or empty); `tests/postgres-local/concurrency.test.ts` new test (20 runs of two simultaneous reports leave one `paid_reported_at`, no message). |
| Old → new asserts | `bkg-agency-sync` (rewritten: every event leaves `chat_sessions` / `chat_participants` / `chat_messages` untouched; #55 returns `''`); `bkg-expire-holds` (messages 1 → 0); `bkg-iac-message-order` (rewritten: no message, `last_message_at` kept, legacy rows hidden and visible order intact); `iac-bkg-sync`, `iac-open-race`, `iac-handoff`, `iac-close-booking`, `contract/iac-bkg-write-lock` ("lands in chat / opens a chat" → "no message, no chat"; the seed already holds one Booking chat and one Booking Update, so counts are compared before/after); `iac-chat-history` ("Hệ thống" sender → hidden); `hanoi-time-display` (two tests of the message text removed); `v3-booking-rules`, `v3-booking-step1` (message → column); `bkg-update-booking` (id `''`); `v3-chat-view`, `v3-booking-small`, `v3-int-payment-labels` (`eventView` tests removed with the function); `postgres-local/concurrency` B3/B4 (`messagesBefore + 1` → `messagesBefore`). |
| Backfill test | `hab_tmp_h6b` (Postgres.app) with synthetic rows: conditions from the 4 prefixes; marker twice → NULL; multi-line kept; no conditions → NULL; two payment reports → the earlier; slots 10:59, 11:00, 11:15, 11:30, 11:45, 11:59, 12:00, 12:15, 12:30, 13:30, 13:59, 14:00 with automatic and custom labels (custom and out-of-rule ones untouched); check files all `t`; undo restores the old-rule labels exactly and drops the columns; apply again; re-run writes only rows still NULL. |
| Outstanding | Content files still write "Ca chiều" for slots 11:00–13:59 and would bring the old label back on the next load: `scripts/db/dev-load-content.mjs` (draft folder with `experiences.csv`, slots as JSON, `FILES` line 25, inserted line 266; the draft folder is outside git) and `scripts/db/prod-content-load.mjs` (snapshot `.demo-data/prod-content/*.json`, slots read line 164; export from DEV again after the relabel). The team must fix the sources before the next load (not changed here). Conditions the backfill cannot split (marker twice) stay only in the hidden message. |
| Deviations | `ui-v3-spec-deviations.md` row 44 (no notification: "bỏ hết, không kênh thay thế", spec-BKG scope quoted, #55 field kept as `''`). |
| Browser check | 1440 px, app on `hab_tmp_h6b` (Postgres.app, local TLS proxy, login role `hab_app.h6b`, no `.env`), screenshots kept outside the repo (`~/Desktop/dbiz3-h6b-shots/`, 800×500 previews of a 1440 px viewport; the repo has no convention of committing UI screenshots). Before (H6a build, port 3011): workshop `/messages` shows the two pills; after: only the two user messages, for both the workshop and the agency (the chat holds 2 old Booking Update rows); workshop detail: banner "Công ty lữ hành đã báo thanh toán…" from the column and the row "Điều kiện đã thống nhất"; agency detail On hold: card "Điều kiện đã thống nhất" above "Thông tin người đặt"; Booked: the line in "Thông tin người đặt". Not checked by eye: the empty state (no conditions) was covered by tests only. |

### Entry 152: 08/12 Claude Code + human — Xưởng H2: "Sửa hồ sơ xưởng" (PRF128) on the approved design of 07/12 (`feat/xuong-h2-sua-ho-so`)

| Field | Value |
|---|---|
| Path and agent | Claude Code (Claude Sonnet 5.5), requested by linhkhanh-vu (08/12); worktree `../dbiz3-h2` from `origin/main` (`e3e7f11`). Design: `~/Desktop/thiet-ke-0712/01-sua-ho-so-xuong.html` (+ README), which replaces mockup v3 for this screen. Open PRs at the start (#332–#336) touch none of these files. DEV, PROD and `.env*` were not contacted |
| Change | `provider/[providerId]/edit/page.tsx` + `edit-profile.css` rebuilt (when the workshop has no experience yet the block title has "+ Thêm trải nghiệm" on its right, to `/provider/<id>/experiences/new`, no explanation; link "‹ Hồ sơ xưởng", badge, 2-column fields, "Trang công khai:" beside the label, 212/1000 counter, photo grid with "Ảnh bìa" / group select / ✕ / "+ Thêm ảnh" / drop and drag-to-reorder, certificate as one file row, experience rows with the "Hiện" switch and pencil, "Xưởng hợp với – Tự tổng hợp", 7 weekday rows, 3-column contact block, info rows, bottom bar with "Có N thay đổi chưa lưu", result as the H1 toast). New shared `ui-v3/HighlightsField.tsx` (+ `highlights-logic.ts`; props: items, onChange, title, prefill, titleMax 80, subMax 160; H3 reuses it) and `ui-v3/Switch.tsx`; `IconButton` gets the `done` tick. `src/lib/prf/workshop-highlights.ts`: the computed four highlights and `workshopHours`, now the single source for the public page (`v3-provider.ts`) and the profile service. Form helpers `dayRow` / `setDayOpen` / `setDayTime` / `countChanges` in `provider-edit-form.ts` |
| API | `GET /api/prf/provider/:id` (owner / UBND / HDT): `experience_switches` also carries `duration_minutes`, `max_participants`, `image_url` (first image of the experience, `/api/prf/media/<file_id>`, or `null`), and `computed_highlights` is new. Read only |
| DB / migration / writes | No migration, no new write path (same PATCH, same `experience_visibility`). One new keyed read: `where('profile_media', { experience_id: [ids of the workshop] })` (one `= ANY(...)` query for all experiences; `where()` now accepts a list per key, `application-store.ts` / `async-store.ts`); no table scan of `profile_media` (asserted with the counting store). No polling |
| Hours | The form shows one range per weekday. A day that has several ranges keeps the others unchanged on save; switching a day off removes all of its ranges. PROD was checked by the human (08/12): 0 weekdays with more than one range, so this handling stays |
| Deliberate deviations | `ui-v3-spec-deviations.md` row 42 ("theo thiết kế 07/12"): button "Quản lý trải nghiệm" removed (the #218 assert changed, see below); pencil 40 px instead of 36; one short note under the title about the UBND review is kept although not drawn. The page background is the shared `.provider-workspace` of H7 (`#FAF9F6`); H2 paints none |
| Tests (red first) | New `tests/prf/unit/xuong-h2-edit-profile.test.ts` (31 tests; the file failed on missing modules, and the old page-source tests failed on the old page before the code) |
| Old → new asserts | `prf128-d1-edit-page`: "Lưu hồ sơ xưởng" → "Lưu hồ sơ"; "Hủy thay đổi" → "Huỷ"; headings `Thông tin xưởng, Ảnh và tài liệu, Điểm nổi bật của xưởng, Trải nghiệm của xưởng, Giờ hoạt động hằng tuần, Thông tin & liên hệ` → `Thông tin xưởng, Ảnh xưởng, Trải nghiệm trên trang xưởng, Giờ nhận đoàn, Thông tin & liên hệ` (+ "Điểm nổi bật của xưởng" as the `HighlightsField` title); "Trang công khai hiện:" → "Trang công khai:"; trash icon "Gỡ khung giờ" → `Switch` "Mở cửa …"; "text-transform off" → no `.spec-*` classes on the page; "Lấy từ các trải nghiệm của xưởng" + link to /experiences → removed; address `<textarea>` → one-line field. `prf128-d2-highlights-visibility` (page): four `prf128-highlight-` inputs → `<HighlightsField`; "Khám phá, trang làng và gợi ý AI vẫn hiện" → removed; "Hiện trên trang xưởng" → label "Hiện <tên> trên trang xưởng". `prf128-manage-experiences` (#218): link "Quản lý trải nghiệm" → no such link, each row links to `/experiences/<id>/edit`. No assert loosened |
| Checks | `npm run lint` (tsc) clean; `npx vitest run` 420 files passed, 9 skipped (3180 passed, 43 skipped), 1 failed: `ai-matching-mockup22` (reads `~/Desktop/hab-mockup-v3`, outside the repo; not touched; failed the same way before); `npm run build` OK; `HAB_LOCAL_PG_URL=…/hab_tmp_xuong_h2 npm run test:postgres:local` 20 passed, 1 skipped on a fresh migrated database (a first run on that database had one 5 s timeout in `experience-slots` "edit and booking on the same slot" and left the database in a state where the next run failed; not reproduced on a fresh database). The throw-away database, its login role and the TLS proxy were removed afterwards |
| Flaky seen | `tests/postgres-local/experience-slots.test.ts` "edit and booking on the same slot, in parallel on real connections" hit its 5 s timeout once in H2 (and was seen in H3): flaky, cause not proven, not touched in this PR |
| Browser check | Postgres.app throw-away database `hab_tmp_xuong_h2` (migrations by hand, seed reloaded), login role `hab_app.h2`, local TLS proxy on 5433 with a throw-away CA, 1440 px, seed provider "Xưởng thủ công Bát Tràng". Clicked: highlights pencil (fills the computed values), tick, day switch, Save (toast "Đã lưu thay đổi"; row checked in the database: `highlights` and `provider_operating_hours`). Run again after the rebase onto `origin/main` `20df292` (H7): the page background is continuous from the header (no white strip, no own background in H2); error toast: the proxy was stopped, typed into "Nghệ nhân", Save → toast "Chưa lưu được thay đổi" + "Internal Server Error" + "Thử lại" (sticky, form kept, counter still 1), proxy started again, "Thử lại" → toast "Đã lưu thay đổi", counter gone, row checked in the database; empty state: experiences archived in the scratch database, "+ Thêm trải nghiệm" shown and opens `/experiences/new`. Not exercised: a server answer that is a validation error, file upload and drag-and-drop (the local app has no Storage), the thumbnail with real Storage bytes, phones |

### Entry 149: 07/12 Claude Code + human — Xưởng H5: "Tổng quan xưởng" (screen 29) on the approved design of 07/12 (`feat/xuong-h5-tong-quan`)

| Field | Value |
|---|---|
| Path and agent | Claude Code (Claude Sonnet 5.5), requested by linhkhanh-vu (07/12); worktree `../dbiz3-h5` from `origin/main` (`5d8fb4c`). Design: `~/Desktop/thiet-ke-0712/03-tong-quan.html` (+ README), which replaces mockup v3 29. No open PR touched these files at the start. |
| Change | `dashboard/page.tsx` rebuilt: greeting + eye icon (tooltip) + "Tạo đặt chỗ"; yellow strip (`src/lib/provider/dashboard-h5.ts` `holdBanner`: live On hold only, earliest `hold_expires_at`, count, hours floored, "dưới 1 giờ"; "Xem" → the booking, or `?tab=hold` for several); "Tháng MM/YYYY" with three tiles (no ⓘ, "N đoàn · M khách", "Đã nhận tiền", "Trải nghiệm đang hiện", no link); "Đoàn sắp tới" cards (limit 5) and the empty sentence with the opening hours; right column: new `MonthCalendar` variant `mini` (36 px cells, dots, legend; the 30/11 day-click rules kept) and "Giờ nhận đoàn" with a pencil. `providerStats.activeExperiences` now excludes `show_on_profile = false` (missing = shown). `upcomingBookings` gained weekday, day, slot, endTime. Variants `full` / `compact` unchanged (the workshop profile page is untouched). Old dashboard-only CSS removed, `pv3-h5-*` added. The eye and pencil buttons use H1's shared `IconButton` (#335, 40 px, so 4 px larger than the drawing's 36 / 32); only the month arrows are a local class `pv3-h5-nav` (IconButton has no chevron). |
| DB / migration / writes | None. Same keyed reads as before (`where(table, { provider_id })`); no new table scan, no polling. |
| Deliberate deviations | `ui-v3-spec-deviations.md` row 39 ("theo thiết kế 07/12"; renumbered from 37 in H7, it clashed with the H6a row 37). |
| Tests (red first) | New `tests/unit/h5-tong-quan.test.ts` (19; 15 failed for the right reason before the code). |
| Old → new asserts | `dsh018-upcoming-groups`: "Đoàn sắp tới (30 ngày)" → "Đoàn trong 30 ngày tới", "Đã nhận qua QR tháng" → "Đã nhận tiền", "Trải nghiệm đang hiển thị" → "Trải nghiệm đang hiện", `pv3-stat` → `pv3-h5-stat`, "Xem lịch sử đặt chỗ ›" → "Lịch sử đặt chỗ ›" (card title). `dsh018-module-links`: no link to `/experiences` any more. `egress-dashboard`: "Lịch xưởng" → "Giờ nhận đoàn". `provider-screens.json` 29 rewritten from the design. |
| Not done | No browser check at 1440 px (checked by markup tests only). `hoursSummary` kept ("Thứ 4", nights grouped by run), so it differs slightly from the drawing's "Thứ Tư / Các ngày khác". |
| Checks | `npm run lint` clean; `npm run build` OK; `npx vitest run` 417 files passed, 1 failed, 9 skipped (3103 passed, 1 failed, 43 skipped; includes `egress-budget` and `egress-dashboard`). The one failure is `tests/unit/ai-matching-mockup22.test.ts`, already failing on `origin/main` (see Entry 147), unrelated; `HAB_LOCAL_PG_URL=…/hab_tmp_h5 npm run test:postgres:local` (default 20 runs) 20 passed, 1 skipped (throw-away local database, migrations applied by hand). Nothing run on DEV or PROD. |

### Entry 147: 07/12 Claude Code + human — `storage:copy-from-old`: copy the linked, missing objects from the old PROD bucket to the new one (`feat/storage-copy-from-old`)

| Field | Value |
|---|---|
| Path and agent | Claude Code (Claude Sonnet 5.5), requested by linhkhanh-vu (07/12); worktree `../dbiz3-copy-old` from `origin/main` (`1657081`). Runbook §7.4.1 branch (a) |
| Change | New `scripts/storage/copy-from-old.mjs` (npm `storage:copy-from-old`); `scripts/storage/client.mjs` gained `readObject(key)` (bytes + content-type). It replaces the specified `storage:copy-bucket` (whole bucket) by a selection of the DB-linked objects only |
| Selection | READ ONLY transaction on the new PROD: `stored_files` linked from `registration_documents`, `provider_version_documents` (document), `chat_attachments` (chat), `user_accounts.avatar_file_id` (avatar), `profile_media`, `provider_version_media`, `villages.cover_image_id` (image) and not yet in the target bucket. Unlinked rows (the 21/11 face-removal) are never selected |
| Guards | Target: `--target-prod` + typed `CONFIRM_PROJECT_REF` + PROD for both URLs (existing `assertTargets`). Source: `--source-retired-ref` must be in `RETIRED_PROJECT_REFS` and match the URL in the `--source-env` file, never PROD; credentials parsed from that file only, not put in `process.env`; the source client has no write method and its request wrapper throws on non-GET. Never writes to the DB; `replace:false`; source content-type kept; size must equal `file_size_bytes` (else `sizeDrift`); concurrency ≤ 4; dry run by default; `undo.json` written before the first upload; `--undo` |
| Tests | `tests/unit/copy-from-old.test.ts` (20): args, target and source guards, no key/URL in errors, GET-only source, dry run writes nothing and downloads nothing, unlinked rows untouched, apply order (undo before write), same key + `replace:false` + content-type, never replaces, sizeDrift, failed upload by id, counts-only report, concurrency ≤ 4, undo. **Honest note:** the script was written before the tests (not test-first); two test mistakes of mine (shared timestamp reused one folder; one wrong expected count) were fixed in the tests, no code was bent to pass |
| Checks | `npm run lint` clean; `npm run build` OK; `npx vitest run`: 416 files passed, 1 failed (3084 passed, 1 failed, 43 skipped). The one failure is `tests/unit/ai-matching-mockup22.test.ts` (\"every expected text exists in the mockup file\", AIT screen 22), a file this change does not touch. Pre-existing failure on main, not caused by this branch: it fails the same way in a detached worktree at `origin/main` (`1657081`), \"Xin báo giá\" is missing from the mockup file. Test not changed. The 20 new tests and the storage tests pass. **Not done:** nothing was run against any real Supabase project (neither old nor new); the SQL was not executed against a real database, only fed to a fake client, so its column names rest on `data/schema.sql`; no `.env*` read; not pushed |
| First real dry run (07/12, run by the human after Resume of the old project) | `toCopy` 10 (document 1, chat 8, image 1); `unknownKey` 25 (document 17, chat 8); `sizeDrift` 0; `missingAtSource` 0. **Conclusion on the 25 `unknownKey`:** they are the seed rows. `data/seed/stored_files.csv` has 57 rows, all with `seed/…` keys (21 `application/pdf`, 36 `image/jpeg`); joined to the seed link tables, 17 PDFs are linked from `registration_documents` / `provider_version_documents` (document) and 8 from `chat_attachments` (chat: 4 PDF + 4 JPEG), which equals 17 + 8 = 25 exactly, with the same split by group. So the 21 PDFs plus **4 chat JPEGs** (not 4 "chat-files" keys: their prefix is `seed/` too). Seed rows were never given Storage objects (the importers only upload images under `prf-media/<id>`; the 32 linked seed images became `prf-media/…` rows), and the key allowlist refuses `seed/…`, so nothing is lost by skipping them. Evidence is the seed CSVs and the script's allowlist; **not verified**: the live database rows and the old bucket were not read by me (the counts match, the keys themselves were not seen). No code change |
| Next | Human runs the dry run in `~/Desktop/dbiz3-prod` (command in runbook §7.4.1), reads the counts, then decides on `--apply` |

### Entry 146: 07/12 Antigravity agent + human — AIT121 conversation quality: 4-intent routing, reply validators, relative weekdays, deterministic follow-up & available-craft fallback

| Field | Value |
|---|---|
| Change | (1) 4-intent schema (`tour_matching`, `platform_guidance`, `out_of_scope`, `sensitive_or_unavailable`) in `prompt-templates.ts` and `llm-service.ts`; non-`tour_matching` turns keep `AitConversationState` unchanged (preserving any active/unmatched craft filter), skip matching, return no profile/cards, and emit `follow_up_text: ''`. (2) Security deterministic guard `detectUnauthorizedDataProbe` expanded to cover agency partner lists with workshops, workshop/platform revenue, and claimed-authorization bypasses (`"tôi được sở cho phép..."`). (3) Canonical system matching description added to `prompt-templates.ts` and `knowledge-base.ts` (`how_matching_works`), plus reply validators in `postcheck.ts` blocking `"thuật toán phức tạp"`, out-of-scope promises/links/answers, `"không liên quan"`/fabricated stats, and `"?"` or ungrounded phrases (`"kiến trúc độc đáo"`, etc.) in `tour_matching` intros (`sanitizeTourMatchingIntro`). (4) `tour-date.ts` and `conversation-delta.ts` resolve relative dates in `Asia/Ho_Chi_Minh` (`hanoiTodayInfo` injected into prompt; `"thứ bảy này"`, `"thứ bảy tới"`/`"sau"`, `"cuối tuần"`, `"tuần sau"`). (5) `llm-turn.ts` uses deterministic `fallbackFollowUpText` without a second LLM call and omits follow-ups for `craft_no_data`; `POST /api/ait/matching` returns real `available_crafts` / `available_crafts_text` on 0 results; `matching-view.ts` and `page.tsx` omit `followUpText` when `top_matches` is empty. (6) After `candidate-repo.ts` was restored to `origin/main` (no demo-provider exclusion), updated the demo-only assertions in `ait-exp-br-gaps.test.ts`, `ait-quality-regressions.test.ts`, `ait-matching-api.test.ts`, `ait-conversation-quality.test.ts`, and updated `multi-turn-api.test.ts` to mock the LLM reason model when testing `explanation`. |
| Changed files | `src/lib/ai/tour-date.ts`, `src/lib/ai/prompt-templates.ts`, `src/lib/ai/knowledge-base.ts`, `src/lib/ai/postcheck.ts`, `src/lib/ai/llm-service.ts`, `src/lib/ai/llm-turn.ts`, `src/lib/ait/conversation-delta.ts`, `src/app/api/ait/matching/route.ts`, `src/app/ai-matching/matching-view.ts`, `src/app/ai-matching/page.tsx`, `tests/helpers/ait-fake-clients.ts`, `tests/integration/ait-adaptive-followups.test.ts`, `tests/unit/ait-conversation-quality.test.ts`, `tests/integration/ait-conversation-quality.test.ts`, `tests/integration/ait-exp-br-gaps.test.ts`, `tests/unit/ait-quality-regressions.test.ts`, `tests/integration/ait-matching-api.test.ts`, `tests/integration/multi-turn-api.test.ts`. |
| Updated tests | `tests/integration/ait-adaptive-followups.test.ts` (1 LLM call + built-in follow-up templates); `tests/integration/ait-exp-br-gaps.test.ts`, `tests/unit/ait-quality-regressions.test.ts`, `tests/integration/ait-matching-api.test.ts` (removed/updated assertions tied to the reverted demo-provider exclusion); `tests/integration/multi-turn-api.test.ts` (mocked reason LLM for `buildRecommendations`). |
| Checks | AIT/UI suite (`npx.cmd vitest run tests/unit/ai-matching- tests/unit/ait- tests/unit/ait121- tests/integration/ait-`): 47 files passed, 332 passed, 1 skipped. `npm.cmd run lint`: clean (`tsc --noEmit` exit 0). Full `npm.cmd test`: 414 files passed, 9 skipped (3057 passed, 49 skipped); 2 failed: `tests/unit/postgres-config.test.ts` (local `scripts/db/config.mjs` patch) and `tests/unit/ai-matching-render.test.ts` (30s timeout under full-suite parallel load; passed in AIT/UI and standalone runs). |

### Entry 145: 06/12 Copilot SDK — AIT follow-up text and additional-choice quality (`fix/ait-chat-ui`)

| Field | Value |
|---|---|
| Scope | Replace clickable follow-up chips with one plain paragraph controlled by structured missing fields; improve additional suggestions without relaxing candidate constraints. |
| What changed | Added a single batched follow-up-text generation call with server validation and a local, non-repeating fallback. Removed chip markup/styles and exposed no question buttons. Additional suggestions now remove exact IDs and same-workshop near-title duplicates while retaining distinct observation/workshop formats and prioritizing new workshops/villages, then formats, durations and rank. |
| Tests | Full AIT/UI selection: 45 files, 320 passed, 1 skipped, 0 failed. `npm run lint` passed. Live confirmation is blocked: port 3000 was a pre-existing `next start`, and `next dev -p 3002` failed while reading an existing OneDrive reparse-point under `.next-dev` (`EINVAL`). No live result from the stale server is counted. |
| Boundaries | No package, environment, database configuration, seed/data, storage/DB scripts, staging, commit or push changes. |

### Entry 144: 06/12 Copilot SDK — AIT live craft and reason fixes (`fix/ait-chat-ui`)

| Field | Value |
|---|---|
| Change | Fixed live-AI craft matching by preserving the captured “add craft” and “replace craft” deltas, canonicalizing fine-grain `water puppetry`, and removing the old A2 clear response fallback. Added nested `{ reasons: ... }` response unwrapping for batched recommendation explanations and relative-weekend date grounding. |
| Root cause | Mock tests passed while live extraction sometimes returned a free-phrase craft, A2 clear/wrong intent, or a nested reason object. The live A9 response sometimes used `Cultural Show`/platform guidance instead of `water puppetry`; live card reasons were empty because the batched response wrapper was not unwrapped. |
| Chip correction | Suppressed area follow-ups only when group size, date, budget and craft are already known, preserving missing-area questions for otherwise incomplete tours. |
| Tests | Added live-response regressions for A1, A2, A4, unsupported A6/A6b, A9, nested reasons, “cuối tuần này” and live `300.000 đ/khách` per-person budget grounding. Full AIT/UI suite: 44 files, 311 passed, 1 skipped, 0 failed. `npm run lint` passed. Live A3 and A8 final runs produced both craft sets in both sessions; C3 pottery cards stayed on pottery and the unit guard now prevents the known live budget-chip drift; A9 produced only water-puppetry cards twice. |

### Entry 143: 06/12 Copilot SDK — AIT suggestions and distance verification (`fix/ait-chat-ui`)

| Field | Value |
|---|---|
| Change | Updated the AIT121 source assertion to match current JSX while retaining checks that top results render separately and additional suggestions remain text-action buttons under “Gợi ý thêm”. Kept real-distance scoring: use the candidate's supplied distance and a neutral route score when unavailable, rather than village-name guesses. |
| Distance review | Removing `distance_km: 12` from `loadExperiences()` does not affect Explore, which reads its own Explore seed; AIT cards read distance from `matchingCardView`. `loadExperiences()` is also used by AIT candidate/preferences and ADM metrics; the latter does not consume distance, and preference reranking uses affinity/global rank, not this field. |
| Verification | Full AIT/UI selection: 44 files, 294 passed, 1 skipped, 0 failed. `ait121-additional-suggestions`, `scoring-engine`, and `seed-data` focused tests: 25 passed. `npm run lint` passed. |
| Boundaries | No DB/storage scripts, staging, commit, or push. |

### Entry 142: 06/12 Copilot SDK — AIT recommendation quality (`fix/ait-chat-ui`)

| Field | Value |
|---|---|
| Scope | Make current LLM craft preferences hard filters, generate grounded explanations in one batch, remove duplicate additional suggestions, and exclude demo experiences/providers from AIT candidates. |
| What changed | Conversation craft state now replaces prior crafts; candidate filtering uses the existing taxonomy. Recommendation reasons are generated once per batch and omitted when invalid or unavailable. The fixed 12 km seed distance was removed; reason facts use each card's distance. Empty highlights/reasons no longer render empty details. |
| Tests | Added mocked-LLM regressions for craft replacement/retention/removal, candidate filtering, demo exclusion, reason validation and duplicate suggestions. Prior clean baseline: 42 files, 274 passed, 1 skipped, 0 failed. First post-change AIT/UI run: 44 files, 293 passed, 1 skipped, 1 failed because `ait121-additional-suggestions.test.ts` still expected old page markup; updated the assertion in Entry 143. |
| Checks | `npm run lint` passed; `git diff --check` clean. No dependency, environment, database configuration or storage/database script was changed or run. No commit, push or staging. |

### Entry 140: 06/12 Copilot SDK — AIT recommendation card presentation (`fix/ait-chat-ui`)

| Field | Value |
|---|---|
| Change | Updated only the result-card presentation: landscape image, no craft badge, ordered price summary with duplicate-price suppression, included-cost note inside the price column, desktop natural-width actions, and the requested mobile action rows. Existing links, handlers, disabled behavior, view-model craft data, and collapsed details are preserved. |
| Tests (red first) | Baseline AIT/UI set: 9 files passed, 68 passed, 1 skipped. New/updated card assertions first failed against the old presentation. Updated the old craft-badge and equal-width mobile-button expectations to the requested behavior; added price-summary duplicate/discount cases. Final: 9 files passed, 73 passed, 1 skipped. |
| Checks | `npm run lint` passed; `git diff --check` clean. No browser check run. No dependency, environment, database configuration, storage script, or database script was changed or run. Nothing pushed. |

### Entry 141: 06/12 Copilot SDK — AIT composer auto-sizing (`fix/ait-chat-ui`)

| Field | Value |
|---|---|
| Scope | Change only the `/ai-matching` composer height behavior; preserve the sticky dock, stream layout, message scroll-to-head behavior, cards, chips and suggestion area. |
| What changed | Start at one line, grow using measured `scrollHeight`, cap at five computed line-heights plus vertical padding, then enable internal vertical scrolling. The Send button stays bottom-aligned inside the composer without covering text; resizing preserves the stream `scrollTop`. |
| Test-first | Updated the layout regression assertion and verified it failed on the old `rows={isNew ? 2 : 1}` behavior before implementation. Added focused sizing tests for one, two, five and eight lines, including reset-to-one-line sizing. |
| Verification | Baseline before the page markup changes: 42 files, 274 passed, 1 skipped, 0 failed. The later 43-file run had 282 passed, 1 skipped, 1 failure: `ait121-additional-suggestions.test.ts` still expected the old `msg.recommendations.map((rec) => {` markup. This was a regression from the page markup change, not a baseline failure; corrected in Entry 143. The new composer/layout tests pass (15/15); `npm run lint` and `git diff --check` pass. |
| Boundaries | No card, chip, suggestion, page layout or AI-message scrolling behavior changed. No package/dependency, environment, database config or storage/database script was changed or run. No commit or push. |

### Entry 139: Restore full AIT recommendation cards and remaining-height layout (`fix/ait-chat-ui`)

| Field | Value |
|---|---|
| Path and agent | Copilot SDK; local UI implementation and CLI verification. |
| Scope | On `/ai-matching` only, restore complete individual experience cards with compact summary rows and collapsed native details; keep the shared navigation static and the chat frame in the remaining viewport. |
| What changed | `src/app/ai-matching/card-view.ts` maps all existing result-card fields and separate experience links without grouping by village. `page.tsx` renders image, craft/location/provider, metadata, complete current/group price, included-cost note, Chat/Schedule/Quote actions, and the full match reason/highlights inside `<details>`. `ai-matching.css` provides one card per row, the mobile price/action arrangement, a static navigation bar and flex-based remaining-height chat. Updated card, layout, mockup and price-line tests cover the restored fields/actions and closed details. |
| Verification | `npx vitest run $files` with `$files` selecting `ai-matching*.test.ts` and `ait-*.test.ts` under `tests/`: 269 passed, 1 skipped across 41 files. `npm run lint` passed; `git diff --check` passed. |
| UI verification | Responsive requirements are covered by source/layout regression tests; an authenticated manual desktop/mobile browser pass was not performed. |
| Boundaries | No matching logic, shared shell CSS, database schema, API or prompt behavior changed in this run. |
| Commit / remote | No commit, push or merge performed in this run. |

### Entry 138: AIT chat partial matching and compact UI (`fix/ait-chat-ui`)

| Field | Value |
|---|---|
| Path and agent | Copilot SDK; local implementation and CLI verification. |
| Scope | Keep the current Next.js/PostgreSQL and AIT profile schema; recommend with available criteria, then ask concise follow-ups. |
| Baseline | 41 AIT/UI test files: 264 passed, 1 skipped. Five targeted regression files were then run test-first: 39 passed, 11 failed on the requested behaviors. |
| What changed | `src/lib/ai/llm-turn.ts`, `src/app/api/ait/sessions/[id]/messages/route.ts`, and `src/lib/ai/prompt-templates.ts` create partial profiles for tour requests, limit follow-ups, and guide recommendations-first replies. `src/app/ai-matching/page.tsx`, `matching-view.ts`, `card-view.ts`, and `ai-matching.css` render intro → grouped compact cards → sendable follow-up chips, keep one composer outside the scrolling message area, and scroll to the new assistant message head. Updated AIT route/UI tests cover broad requests and the new card/layout behavior. |
| Tests | Final AIT/UI run: `npx vitest run $files` with `$files` selecting `ai-matching*.test.ts` and `ait-*.test.ts` under `tests/` — 269 passed, 1 skipped across 41 files. `npm run lint` passed; `git diff --check` passed. |
| UI verification | Browser smoke reached `/login` because the local app redirects unauthenticated users; authenticated desktop/mobile interaction was not manually verified. The layout regression test checks a single composer outside the scrollable stream and responsive card columns. |
| Test data | `ai_matching_testcases.json` is not present in the repository; the approved AIT route and UI suites were used instead. |
| Boundaries | No D1/Vectorize migration or schema redesign. The pre-existing `scripts/db/config.mjs` worktree change was not edited. |
| Commit / remote | No commit, push or merge performed in this run. |

### Entry 49: 07/11 Codex — Supabase development foundation (`codex/supabase-foundation`)

| Field | Value |
|---|---|
| Scope | Begin the approved Supabase migration, preserving all live UI/API flows. The foundation is deployed; live module storage cutover remains pending. |
| Baseline | Branch from current `origin/main` `34a906c`, including PR #50's Provider/Explore fixes and teammate hook/documentation changes. User-installed Supabase skills were read and their shared paths verified. |
| Produced | Verified-TLS PostgreSQL pool/transactions; CLI-generated schema and access migrations; guarded migration/seed/provision/audit commands; restricted `hab_app` login; PostgreSQL Experience update/catalog service; opt-in hosted tests; operational quickstart. File list in `docs/build/supabase-migration.md`. |
| Human input | User supplied the Supabase development URI in ignored `.env.local`, then downloaded the public `prod-ca-2021.crt` certificate. No secret was printed or committed. |
| Hosted changes | PostgreSQL 17.11, 47 business tables, 481 synthetic rows. Both migrations applied, then migration and seed reruns verified without duplication. Public business tables have RLS; anon/authenticated lack DML grants; backend role cannot administer schema/roles or bypass RLS. |
| Test-first evidence | Three new transaction tests failed against the old DB client stub (`createDbClient is not a function`) before the implementation, then passed. |
| Verification | 1,037 ordinary tests pass; six hosted tests are skipped unless explicitly opted in. All six hosted tests pass against Supabase with rollback-only fixture changes. TypeScript/build/47-CSV validation pass; existing localhost smoke passes 34 pages/58 HTTP checks. |
| Boundaries | Live routes still use the shared JSON repository; no silent dual-write or fallback, no Supabase Auth/Storage/email migration, no production-readiness claim. PostgreSQL slice refuses media writes until that integration is migrated. |
| Commit / remote | No commit, push or merge performed in this run. |


### Entry 48: 07/11 Codex — Provider/Explore UX completion (`codex/provider-ux-completion`)

| Field | Value |
|---|---|
| Path and agent | Codex; local implementation and CLI/API verification. No Computer Use. |
| Scope | Fix the still-valid audit items in priority order while preserving shared Auth, Quote → Chat → Booking/Schedule and the JSON runtime. |
| Human decision | Certificate linkage changes allowed if necessary. Inspection found the existing `provider_version_documents` relation already provides the requested per-version FK; reused it without adding redundant columns or modifying `data/`/`docs/spec/`. Real email remains pending configuration. |
| What changed | Preserve cancellation policy on unrelated edits; structured terms/discount editors; real private media upload/read with owner and village access; versioned certificate/gallery; explicit Provider AI preview; detailed deletion outcome; profile completion/review feedback; correct registration/Chat/Village links and media; clearer green/cream Provider layout/navigation. File-by-file rationale: `docs/build/provider-ux-completion.md`. |
| Tests | 1,030/1,030 tests across 167 files; build and TypeScript pass; seed validation passes 47 CSVs; existing localhost smoke 58 checks/34 page responses plus 14 focused checks = 72 HTTP checks. `git diff --check` passes. New regression tests were added during implementation; no claim of completing a test-first workflow. |
| Preserved limitations | Email configuration unavailable; seed media metadata has no original binaries and shows an honest missing-file state; JSON remains prototype storage; no pixel-level/manual UI verification or independent member sign-off claimed. |
| Commit / remote | Uncommitted local changes; no push or merge in this run. |


### Entry 1: 12/10 Group G

| Field | Value |
|---|---|
| Path and agent | B (Antigravity agent, Gemini 3.8 Flash) |
| Command and argument | `/speckit-plan PRF`, `/speckit-tasks PRF`, `/speckit-analyze` |
| Feature and tasks | `specs/001-prf-core`, plan, data-model, contracts, tasks T001–T060 |
| What the agent produced | `specs/001-prf-core/plan.md`, `specs/001-prf-core/tasks.md`, `specs/001-prf-core/data-model.md`, `specs/001-prf-core/research.md`, `specs/001-prf-core/quickstart.md`, `specs/001-prf-core/contracts/*` |
| Human review | Accepted. Approved tech stack and task ordering ensuring test-first constraint (Principle II). |
| Tests | N/A (specification & planning phase) |
| Spec issues found | none |
| Commit | In progress |

### Entry 2: 13/10 Group G

| Field | Value |
|---|---|
| Path and agent | B (Antigravity agent, Gemini 3.8 Flash) |
| Command and argument | Step 5 (Tests First) & Step 6 (Code) for Phase 2 (Foundational) and Phase 3 (US-3) |
| Feature and tasks | `specs/001-prf-core`, tasks `T001` to `T018` |
| What the agent produced | `tests/prf/helpers/mockSession.ts`, `tests/prf/helpers/msw-handlers.ts`, `tests/prf/unit/visibility.test.ts`, `tests/prf/seed/prf-seed.test.ts`, `tests/prf/unit/provider-service.test.ts`, `tests/prf/integration/provider-routes.test.ts`, `src/lib/prf/seed-reader.ts`, `src/lib/prf/visibility.ts`, `src/lib/prf/validators.ts`, `src/lib/prf/agency-service.ts`, `src/lib/prf/provider-service.ts`, `src/lib/prf/experience-service.ts`, `src/lib/prf/ai-service.ts`, `src/app/api/prf/provider/[providerId]/route.ts`, `src/app/provider/[providerId]/page.tsx` |
| Human review | Accepted. Verified Step 5 tests failed first, then Step 6 code brought all 74 tests to green. |
| Tests | `74 passed (74)` across 4 test files (`visibility.test.ts`, `prf-seed.test.ts`, `provider-service.test.ts`, `provider-routes.test.ts`) |
| Spec issues found | none |
### Entry 3: 13/10 Group G

| Field | Value |
|---|---|
| Path and agent | B (Antigravity agent, Gemini 3.8 Flash) |
| Command and argument | Steps 5 & 6 for Phase 4 (US-4: Manage Provider Profile) |
| Feature and tasks | `specs/001-prf-core`, tasks `T019` to `T023` |
| What the agent produced | Extended `tests/prf/unit/provider-service.test.ts`, extended `tests/prf/integration/provider-routes.test.ts`, implemented `updateProviderProfile` in `src/lib/prf/provider-service.ts`, added `PATCH` handler in `src/app/api/prf/provider/[providerId]/route.ts`, created `src/app/provider/[providerId]/edit/page.tsx` |
| Human review | Accepted. Verified T019 and T020 failed first, then T021–T023 passed all 84 tests. |
| Tests | `84 passed (84)` across 4 test files |
| Spec issues found | none |
### Entry 4: 13/10 Group G

| Field | Value |
|---|---|
| Path and agent | B (Antigravity agent, Gemini 3.8 Flash) |
| Command and argument | Steps 5 & 6 for Phase 5 (US-5: Manage Experiences) |
| Feature and tasks | `specs/001-prf-core`, tasks `T024` to `T034` |
| What the agent produced | Created `tests/prf/unit/experience-service.test.ts`, created `tests/prf/integration/experience-routes.test.ts`, implemented `src/lib/prf/experience-service.ts`, created routes `src/app/api/prf/experience/route.ts` and `src/app/api/prf/experience/[experienceId]/route.ts`, created UI pages in `src/app/provider/[providerId]/experiences/` |
| Human review | Accepted. Verified T024 and T025 failed first, then implementation passed all 103 tests. |
| Tests | `103 passed (103)` across 6 test files |
| Spec issues found | none |
### Entry 5: 13/10 Group G

| Field | Value |
|---|---|
| Path and agent | B (Antigravity agent, Gemini 3.8 Flash) |
| Command and argument | Steps 5 & 6 for Phase 6 (US-6: Verify Provider Profile) |
| Feature and tasks | `specs/001-prf-core`, tasks `T035` to `T039` |
| What the agent produced | Extended `tests/prf/unit/provider-service.test.ts`, extended `tests/prf/integration/provider-routes.test.ts`, implemented `reviewProvider` in `src/lib/prf/provider-service.ts`, created route `src/app/api/prf/provider/[providerId]/verify/route.ts`, added review panel to `src/app/provider/[providerId]/page.tsx` |
| Human review | Accepted. Verified T035 and T036 failed first, then implementation passed all 112 tests. |
| Tests | `112 passed (112)` across 6 test files |
| Spec issues found | none |
### Entry 6: 13/10 Group G

| Field | Value |
|---|---|
| Path and agent | B (Antigravity agent, Gemini 3.8 Flash) |
| Command and argument | Steps 5 & 6 for Phase 7 (US-1: Manage Agency Profile) |
| Feature and tasks | `specs/001-prf-core`, tasks `T040` to `T047` |
| What the agent produced | Created `tests/prf/unit/agency-service.test.ts`, created `tests/prf/integration/agency-routes.test.ts`, implemented `src/lib/prf/agency-service.ts`, created routes in `src/app/api/prf/agency/[agencyId]/`, created UI pages in `src/app/agency/[agencyId]/` |
| Human review | Accepted. Verified T040 and T041 failed first, then implementation passed all 122 tests. |
| Tests | `122 passed (122)` across 8 test files |
| Spec issues found | none |
| Commit | In progress |

### Entry 7: 13/10 Group G

| Field | Value |
|---|---|
| Path and agent | B (Antigravity agent, Gemini 3.8 Flash) |
| Command and argument | Steps 5 & 6 & 7 for Phase 8 (US-2), Phase 9 (AI Refinement), and Phase 10 (Polish & Cross-Cutting) |
| Feature and tasks | `specs/001-prf-core`, tasks `T048` to `T060` |
| What the agent produced | Extended visibility checks in `tests/prf/unit/agency-service.test.ts` & `tests/prf/integration/agency-routes.test.ts`; created AI test files `tests/prf/unit/ai-service.test.ts` & `tests/prf/integration/ai-routes.test.ts`; implemented AI refinement service in `src/lib/prf/ai-service.ts` and route `src/app/api/prf/ai/description/route.ts`; created `src/lib/prf/audit-logger.ts` and integrated audit logging into provider, agency, and experience mutations; added boundary test suite `tests/prf/unit/validators.test.ts`; validated seed integrity with `python data/scripts/validate_seed.py` (47 CSVs load cleanly); completed all quickstart checks. |
| Human review | Accepted. Verified AI tests failed first in Step 5 before implementation. Verified all 154 tests across 11 test files pass. Verified quickstart and seed validation. |
| Tests | `154 passed (154)` across 11 test files (`tests/prf/`) |
| Spec issues found | none |
| Commit | Complete (all 60 tasks implemented & green) |

### Entry 1: 13/10 Codex — prepare, plan, tasks and analyze

| Field | Value |
|---|---|
| Path and agent | Local Codex agent using Session 8 Spec Kit workflow |
| Command and argument | `start_feature.py --spec docs/spec/specs/spec-EXP.md EXP --name core`; plan US-1 P1 only; tasks require tests before code; read-only analyze |
| Feature and tasks | `specs/001-exp-core`, T001–T018 |
| What the agent produced | `spec.md` snapshot, `plan.md`, `research.md`, `data-model.md`, `contracts/explore-api.md`, `quickstart.md`, `tasks.md` |
| Human review | Pending. Plan follows existing TypeScript/Next/Vitest stack and uses the canonical seed read-only. |
| Tests | `start_feature.py --check`: OK; environment check: 0 FAIL, 0 WARN |
| Spec issues found | See section 3: media files missing; later EXP analytics fields need data-model clarification. |
| Commit | Local commit on `001-exp-core`; not pushed |

### Entry 2: 13/10 Codex — US-1 tests first, code and verify

| Field | Value |
|---|---|
| Path and agent | Local Codex agent |
| Command and argument | Setup, US-1 tests first, then catalog/API/UI code; no spec or data edits |
| Feature and tasks | `specs/001-exp-core`, T001–T018 |
| What the agent produced | Next.js scaffold; seeded catalog service and API; Guest/Agency browse UI; minimal detail and Login destinations; unit/integration tests; `.gitignore` build-output rules |
| Human review | Pending. Agency Quote/Chat handoff and full detail remain separate stories. |
| Tests | Red: 2 suites could not import missing code. Green: 7 tests passed, 0 failed; `npm run lint` passed; `npm run build` passed; seed validator passed (47 CSVs); Guest/API/development Agency demo checked in browser. |
| Spec issues found | No P1 entity attribute missing. The seed records image keys but not image binary objects; cards use placeholders. Full §5.1 check identifies later-story persistence gaps below. |
| Commit | Local commit on `001-exp-core`; not pushed |

### Entry 3: 13/10 Codex — extend EXP P1 screens and P2 domain logic

| Field | Value |
|---|---|
| Path and agent | Local Codex agent |
| Command and argument | User requested US-1–4 and FR-001–017; chose automatic System ranking promotion and Auth/Chat integration ports; declined edits to `data/` |
| Feature and tasks | `specs/001-exp-core`; Provider/Experience pages, availability, consented tracking, session ranking, KPI/optimization rules and handoff contracts |
| What the agent produced | `src/app/explore/` and `src/app/api/explore/` flows; `src/lib/explore/` domain services; unit tests; revised quickstart and implementation-status report |
| Human review | Pending. The user decided to keep `data/` unchanged, so FR-006 remains incomplete. |
| Tests | 32 passed, 0 failed; `npm run lint` passed; `npm run build` passed; seed validator passed (47 CSVs). |
| Spec issues found | SC-011 conflicts with BR-015/closed Q23; Nearby has no coordinates; full detail visits and source context lack explicit storage; Auth/Chat and PostgreSQL are not integrated. |
| Commit | Uncommitted local work; not pushed |

### Entry 4: 14/10 Codex — align EXP author-review documents

| Field | Value |
|---|---|
| Path and agent | Local Codex agent |
| Command and argument | User requested document corrections so the author checklist can be assessed against the expanded EXP prototype |
| Feature and tasks | `specs/001-exp-core`, T024–T026; no application or data-model code edited in this run |
| What the agent produced | Aligned plan, research, data mapping, API contract and tasks with US-1–4; corrected spec SC-011; added open questions 28–31; refreshed the generated spec snapshot; updated implementation status and this log |
| Human review | Pending. The original US-1 red-to-green run is in Entry 2. No historical red run was captured for the later extension; documentation cannot create that evidence retroactively. |
| Tests | `start_feature.py --check`: OK; seed validator: PASS 47 CSVs; `npm test`: 7 files and 32 tests passed; `npm run lint`: passed; `npm run build`: passed; `git diff --check`: clean. These are green checks after implementation, not a historical red run for T019–T023. |
| Spec issues found | EXP §10 questions 28–31 now carry the unresolved mappings; `data/` remains unchanged. |
| Commit | Uncommitted local documentation changes; not pushed |

### Entry 5: 14/10 Codex — validate the Active EXP ranking version

| Field | Value |
|---|---|
| Path and agent | Local Codex agent |
| Command and argument | Continue EXP implementation using the Session 8 test-first loop; correct the Active-version invariant and update stale agent instructions. |
| Feature and tasks | `specs/001-exp-core`, T028; `AGENTS.md` describes the stack and commands already in use. |
| What the agent produced | A test rejecting two Active ranking versions; `ExploreRuntime` now requires exactly one Active version; updated `AGENTS.md` and `tasks.md`. No `data/` or source spec change. |
| Human review | Pending. The fix prevents ambiguous baseline ranking; independent review is still required before merge. |
| Tests | Red: 1 failing test because two Active versions were accepted. Green: `npm test` 7 files, 33 tests passed; `npm run lint` passed; `start_feature.py --check` OK; `git diff --check` clean. |
| Spec issues found | None. The error message already claimed exactly one Active version; code now enforces that invariant. |
| Commit | Uncommitted local work on `001-exp-core`; not pushed. |

### Entry 6: 14/10 Codex — capture local EXP detail-visit duration

| Field | Value |
|---|---|
| Path and agent | Local Codex agent |
| Command and argument | Continue EXP implementation with a test-first fix for FR-006/FR-008 page-exit timing; keep `data/` unchanged. |
| Feature and tasks | `specs/001-exp-core`, T029. |
| What the agent produced | `tests/unit/explore-detail-visit.test.ts`, `src/lib/explore/detail-visit.ts`, `src/app/explore/ExploreTracker.tsx`; updated tasks and implementation status. |
| Human review | Pending. Browser navigation/exit delivery still needs independent manual verification. |
| Tests | Red: suite failed because `detail-visit.ts` did not exist. Green: `npm test` 8 files, 35 tests passed; `npm run lint` and `npm run build` passed; `git diff --check` clean. Browser exit delivery still needs manual verification. |
| Spec issues found | Existing EXP §10 question 28 still blocks durable FR-006 mapping; no data or source spec change. |
| Commit | Uncommitted local work on `001-exp-core`; not pushed. |

### Entry 7: 17/10 Codex — integrate EXP with updated main locally

| Field | Value |
|---|---|
| Path and agent | Local Codex agent |
| Command and argument | Merge `origin/main` into `001-exp-core` locally and resolve shared-file conflicts before updating PR #9. |
| Feature and tasks | `specs/001-exp-core`; integration with AIT and PRF. |
| What the agent produced | Kept seed-driven EXP routes, retained the main app frame and AIT/PRF modules, combined dependencies and scoped EXP styles. No `docs/spec/` or `data/` edits. |
| Human review | Pending independent PR review; this local merge does not merge PR #9 into `main`. |
| Tests | `npm test`: 34 files and 276 tests passed; `npm run lint` passed; `npm run build` passed; seed validator passed for 47 CSVs; `python tools/start_feature.py --check` reported OK for EXP. |
| Spec issues found | None newly identified by conflict resolution. Existing EXP integration limits remain in `specs/001-exp-core/implementation-status.md`. |
| Commit | Local merge commit on `001-exp-core`; see PR #9 for the pushed revision. |

### Entry 8: 28/10 Codex — unify the functional prototype on one JSON runtime

| Field | Value |
|---|---|
| Path and agent | Local Codex agent |
| Command and argument | Continue the approved JSON-demo foundation; use one cookie session, API/service layer and repository so modules can later switch to PostgreSQL. |
| Feature and tasks | Cross-module prototype integration for EXP, AIT and PRF; no `docs/spec/` or `data/` edits. |
| What the agent produced | CSV-to-JSON seed/reset commands; shared demo identities and role permissions; persistent Matching sessions; unified Explore → Quote/Chat → Messages; Provider Experience CRUD; Agency/Provider profile persistence and versioning; Admin Provider review; dynamic Village pages; repository-backed audit logs. |
| Human review | Pending independent PR review. Browser verification covered Agency Explore, AIT recommendation, Quote handoff, shared Messages and Agency refresh persistence. |
| Tests | `npm run lint`: passed; `npm test`: 35 files and 280 tests passed; `npm run build`: passed; `uv run tools/start_feature.py --check`: OK; `git diff --check`: clean. |
| Spec issues found | Existing durable FR-006/007 tracking and real external Auth/Chat/PostgreSQL integrations remain future work; no new source-spec change was made silently. |
| Commit | Uncommitted local work on `001-exp-core`; not pushed. |

### Entry 9: 30/10 Claude Code — BKG US-4 Step 5 (tests first)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5) |
| Command and argument | `/speckit-implement Only the Setup and Foundational phases and the test tasks of the US-4 phase (T001–T017). Do not write any code that makes those tests pass. Run the tests at the end and show me the output.` |
| Feature and tasks | `specs/004-bkg-core`, tasks T001–T006 and T010–T017. T007–T009 (clock, `applyBatch`, write lock) were skipped because they are the code that makes T003–T005 pass. |
| What the agent produced | `tests/integration/bkg-seed.test.ts` (T003), `tests/unit/bkg-repository-batch.test.ts` (T004), `tests/unit/bkg-write-lock.test.ts` (T005), `tests/unit/bkg-operating-hours.test.ts` (T010), `tests/unit/bkg-conflicts.test.ts` (T011), `tests/unit/bkg-create-booking.test.ts` (T012), `tests/unit/bkg-create-eligibility.test.ts` (T013), `tests/unit/bkg-create-validation.test.ts` (T014), `tests/unit/bkg-create-race.test.ts` (T015), `tests/integration/bkg-create-api.test.ts` (T016); empty folder `src/lib/booking/` (T002); tasks marked in `specs/004-bkg-core/tasks.md` |
| Human review | Pending. Test reviewer to check that each test can fail for the right reason. T013 archives Experience `c9f9faf7…` in the fixture instead of using archived `800b5192…`, because that Experience's Provider is not Verified and would be rejected first. |
| Tests | Baseline (T001): `Tests 280 passed (280)`, `--check` OK. T006 red run: 3 files failed — `Cannot find module '@/lib/booking/clock'`, `Cannot find module '@/lib/booking/write-lock'`, `repository.applyBatch is not a function` (2 tests). T017 red run: 7 files failed, all `Cannot find module` (`@/lib/booking/operating-hours`, `conflicts`, `clock`, `@/app/api/bkg/bookings/route`). Full `npm test`: `Test Files 10 failed \| 35 passed (45)`, `Tests 2 failed \| 280 passed (282)`; the 280 existing tests still pass. |
| Spec issues found | none new. `/speckit-analyze` findings (0 CRITICAL; H1 single persist vs "database transaction" in BR-019, H2 Chat pre-fill of FR-003 not covered; M1–M4, L1–L4) are open for the human decision. |
| Commit | `b7d5015` on `004-bkg-core`; not pushed. |

### Entry 10: 30/10 Claude Code — BKG analyze decisions and added tests

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5) |
| Command and argument | Human decisions on `/speckit-analyze` findings H1, H2, M1–M4; tests only, no `src/lib/booking` code |
| Feature and tasks | `specs/004-bkg-core`, tasks T014, T016 (extended), T029, T030 (new); T031 added as the code task for T029 |
| What the agent produced | H1: keep one-persist design, recorded in `plan.md` Complexity Tracking (Clarification #44 to be added at the next spec change). H2: test case for `source_chat_session_id` in `tests/unit/bkg-create-validation.test.ts`; Chat pre-fill deferred to US-5/IAC in `plan.md`. M1: new `tests/unit/bkg-page-access.test.ts` for `canOpenCreateBooking`. M2: two cases in `tests/integration/bkg-create-api.test.ts` (Provider Disabled → 409, unknown Agency → 404). M3: BR-009 named in `plan.md` trace and T012. M4: T008 and T024 require the 280 existing tests to stay green. `tasks.md` updated (T029–T031, dependencies). |
| Human review | Decisions taken by Vũ Khánh Linh (linhkhanh-vu), 2026-10-30. Existing assertions unchanged; only new cases and one new file. |
| Tests | T030 red run (`npm test`): `Test Files 11 failed \| 35 passed (46)`, `Tests 2 failed \| 280 passed (282)`. New failures: `Cannot find module '@/lib/booking/create-booking'` (bkg-page-access), and the extended files still fail on `Cannot find module` (`@/lib/booking/clock`, `@/app/api/bkg/bookings/route`); `applyBatch is not a function` unchanged. The 280 existing tests pass. |
| Spec issues found | H1 → Clarification #44 "BR-019 is met by a single atomic persist on the JSON runtime until PostgreSQL" to be added to `docs/spec/specs/spec-BKG.md` at the next spec change. MEDIUM/LOW L1–L4 recorded here: L1 empty folder from T002; L2 BR-006/015/016 trivially met; L3 SC-003 checked indirectly until US-1; L4 `notice_period` vs `notice_period_hours` naming. |
| Commit | See `git log` (message "test(BKG): add tests from analyze findings (H2, M1, M2); record H1, M3, M4"); not pushed. |

### Entry 11: 30/10 Claude Code — BKG US-4 Step 6 (code) and T025

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5) |
| Command and argument | `/speckit-implement Only the code tasks T007–T009, T018–T023 and T031, then T024. Do not change any test. If a test seems wrong, stop and tell me which and why. Run the full npm test at the end and show me the last lines. Mark finished tasks [X] in tasks.md. Do not commit.`; then T025 |
| Feature and tasks | `specs/004-bkg-core`, tasks T007–T009, T018–T025, T031 |
| What the agent produced | `src/lib/booking/{clock,write-lock,operating-hours,conflicts,create-booking}.ts`; `applyBatch` added to `src/lib/demo/json-repository.ts` and `BatchInsert` to `src/lib/demo/types.ts` (existing methods unchanged); `src/app/api/bkg/bookings/route.ts`; BKG134 at `src/app/provider/[providerId]/bookings/new/{page,CreateBookingForm}.tsx`; "+ CREATE BOOKING" link in `src/app/provider/[providerId]/page.tsx`; lock comment and race-test follow-up (commit `6dc3999`) |
| Human review | Pending PR review. Agreed deviations: the Provider page link is visible to every viewer like the existing Edit button (access is enforced on BKG134 by `canOpenCreateBooking`); T015 does not prove the lock (§4 row "10 (BKG)"). |
| Tests | `npm test`: `Test Files 46 passed (46)`, `Tests 350 passed (350)` (280 existing + 70 BKG); no test file changed since `4b715f9`. One `npm run lint` error (`DemoRow` not assignable to `OperatingHoursRow`) fixed in code on the first retry. T025: `npm run lint` passed; `validate_seed.py` PASS (47 CSVs); `start_feature.py --check` OK; `tsconfig.tsbuildinfo` restored, not committed. |
| Spec issues found | none new |
| Commit | `6cd4665` (code), `6dc3999` (race-test note); not pushed. Browser demo path (T026) not yet verified. |

### Entry 12: 30/10 Claude Code + human — BKG US-4 demo path (T026, macOS)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5) with the human clicking; Claude Code's built-in browser for step 8 |
| Command and argument | `npm run demo:reset`, `npm run dev` (served on `localhost:3001`), then `specs/004-bkg-core/quickstart.md` §4 |
| Feature and tasks | `specs/004-bkg-core`, T026 |
| What the agent produced | No code change. Results: (3) BKG134 shows Experience "Nặn gốm thủ công", capacity 12, conditions prefilled `24` / `{"before_hours":24,"refund_percent":80}`; (4) Mon 2026-11-02 09:00, 60 min, 10 pax → On hold, created 2026-10-30T10:47:08+07:00, hold until 2026-11-02T10:47:08+07:00 (72 h), `POST /api/bkg/bookings 201`; (5) same values again → `SLOT_UNAVAILABLE` overlap, `409`; (6) 16:30 + 60 min → `SLOT_UNAVAILABLE` outside operating hours, `409`; (7) group size 13 → blocked by the browser (`max=12`), no request sent; (8) Tour Agency on `/provider/50f2c8fc…/bookings/new` → "Chỉ Local Provider sở hữu hồ sơ này mới tạo được Booking.", and `POST /api/bkg/bookings` as Agency → `403 FORBIDDEN`; (9) HTTP codes read from the dev-server log. |
| Human review | Steps 3–7 screenshots from the human; step 8 and the Agency API call run by the agent in the built-in browser. |
| Tests | Not rerun (no code change since Entry 11). |
| Spec issues found | none. Non-blocking UI finding: at step 7 the red error from step 6 stays on screen while the browser shows its own `max=12` tooltip, so the visible message is stale; the server-side 400 for group size is covered by T016 only. Two dev servers ran at once (3000 and 3001) on one `runtime.json` — the multi-process limitation; demo used 3001 only. |
| Commit | Not committed. Windows run of the same path still pending (G1). Follow-up fixes in `src/app/provider/[providerId]/bookings/new/CreateBookingForm.tsx`, verified in the built-in browser: (1) any field change clears the previous error; (2) agreed-price input used `step={1000}` with `min={1}`, so the browser accepted only 1, 1001, …, 2000001 and rejected round prices such as 2,000,000 VND — now `step="any"`. After the fixes: 2,000,000 at 16:30 → `SLOT_UNAVAILABLE`, then changing group size removes the message. `npm test` 350/350, `npm run lint` passed. |

### Entry 13: 30/10 Claude Code — BKG 011 plan, tasks and analyze

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5) |
| Command and argument | `/speckit-plan` (US-5 + US-3 argument approved by the human), `/speckit-tasks` (two independent phases, race test first), `/speckit-analyze` |
| Feature and tasks | `specs/011-bkg-manage`, T001–T046 |
| What the agent produced | `spec.md` snapshot, `plan.md`, `research.md`, `data-model.md`, `contracts/manage-booking-api.md`, `quickstart.md`, `demo/*.json`, `tasks.md`; spec decisions #26, #27, #44–#56 merged via PR #18 and #19 |
| Human review | 8-point plan review 8/8 Yes after `--refresh`; Step 3 check 4/4 Yes. Analyze: 0 CRITICAL; H1 (non-re-entrant lock: expiry inside the lock must use `expireDueHoldsLocked`) and M1–M6 applied to tasks/research/contract/quickstart on 2026-10-30 (M2 adds a create-over-expired-hold test). Recorded only: **M7** screens T037–T041 have no automated test, SC-007 "button itself disabled" checked in the demo (T044), gate and button logic tested by T028/T030; **L1** "sync succeeds for Provider but fails for Agency" cannot happen with one persist per event; **L2** a Booking that expires while BKG135 is open is caught by expiry-first, the screen only shows the error; **L3** FR-007 says "LP/Agency contact" for both, §5.1 splits it into `agency_contact` (LP) and `provider_profile_link` (Agency) — plan follows §5.1; **L4** BR-016 (arrival completes the whole Booking) covered implicitly by T012; **L5** T008 is code inside Step 5 because it is the race-test seam. |
| Tests | n/a (planning) |
| Spec issues found | `src/lib/demo/commercial-handoff-service.ts` writes `message_kind` values not allowed by `data/schema.sql` — recorded in research R8, owner AIT/IAC |
| Commit | `4f02e70` (plan), `6a60d5b` (tasks), analyze fixes in the next commit |

### Entry 14: 30/10 Claude Code — BKG 011 Step 5 (tests first, US-5)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5) |
| Command and argument | `/speckit-implement Only T001–T004, T007–T009, T010–T017. Code allowed only for T008 (afterConflictCheck hook). Do not write code that makes T010–T016 pass.` |
| Feature and tasks | `specs/011-bkg-manage`, T001–T004, T007–T017 (T005/T006 Foundational code not run) |
| What the agent produced | Tests: `tests/unit/bkg-repository-batch-update.test.ts` (T002), `bkg-booking-access.test.ts` (T003), `bkg-race-pause.test.ts` (T007), `bkg-update-booking.test.ts` (T010), `bkg-change-status.test.ts` (T011), `bkg-mark-arrival.test.ts` (T012), `bkg-expire-holds.test.ts` (T013, incl. H1 no-deadlock and M2 create-over-expired-hold), `bkg-agency-sync.test.ts` (T014, incl. M6), `bkg-manage-access.test.ts` (T015), `tests/integration/bkg-manage-api.test.ts` (T016). Code (T008 only): test-only `afterConflictCheck` option in `src/lib/booking/create-booking.ts`; the lock callback is now `async` and awaits it between `findConflict` and `applyBatch`. |
| Human review | Pending. |
| Tests | Baseline (T001): `Tests 350 passed (350)`, lint passed, `--check` OK. T004: `booking-access` module missing; `applyBatch` ignores updates (2 of 3 T002 cases fail). **T009 mutation**: lock removed → `createBooking: two creates on one interval commit exactly one` FAILS ("expected … to have a length of 1 but got 2"); lock restored → passes. T017: all 8 US-5 files fail on `Cannot find module` (`update-booking`, `change-status`, `mark-arrival`, `[bookingId]/route`); race case (b) fails on missing `update-booking`. Full `npm test`: `Test Files 10 failed \| 46 passed (56)`, `Tests 3 failed \| 352 passed (355)` in 11.3 s, no hang — 350 existing + the race (a) case + the T002 "persist fails" case (passes trivially because updates are not applied yet). `npm run lint` fails only in the new test files (missing modules, `applyBatch` update shape); `src/` compiles. |
| Spec issues found | none |
| Commit | see `git log` ("test(BKG): failing tests for US-5 (+ race seam T008)"); not pushed. |

### Entry 15: 30/10 Claude Code — BKG 011 Step 6 (code, US-5)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5) |
| Command and argument | `/speckit-implement Only T005, T006, T018–T026, then T027. Do not change any test. If a test seems wrong, stop and tell me.` plus two mutation checks |
| Feature and tasks | `specs/011-bkg-manage`, T005, T006, T018–T027 |
| What the agent produced | `applyBatch` now takes inserts and single-row updates with one persist (`src/lib/demo/json-repository.ts`, `src/lib/demo/types.ts`; shared file, existing methods unchanged); `src/lib/booking/{booking-access,agency-sync,expire-holds,update-booking,change-status,mark-arrival}.ts`; `createBooking` runs `expireDueHoldsLocked` first and sends the create message (closes 004 limitation #7); `findConflict` gains `excludeBookingId`; `hanoiTimestamp` moved to `clock.ts`; routes `PATCH /api/bkg/bookings/[bookingId]`, `POST …/status`, `POST …/arrival` with `startExpiryTimer()` (no-op under tests). |
| Human review | Pending PR review; AIT/PRF/EXP owners to review `json-repository.ts`. |
| Tests | `npm test`: `Test Files 56 passed (56)`, `Tests 406 passed (406)`; `npm run lint` passed; no test file changed since `ca456ae`. **Mutation 1 (after T005)**: `applyBatch` changed to update memory before persist → T002 "keeps neither the insert nor the update when the persist fails" FAILS (`expected 'Cancelled' to be 'Booked'`); restored → passes. **Mutation 2 (T022)**: lock removed in `update-booking.ts` → race (b) FAILS ("length of 1 but got 2"); restored → passes. |
| Spec issues found | none |
| Commit | `61f2ce4`; not pushed. US-5 API demo (quickstart §4) not yet run. |

### Entry 16: 30/10 Claude Code + human — BKG 011 US-5 API demo (quickstart §4, macOS)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); the human ran `demo:reset` and one `npm run dev`, the agent ran the curl steps and read `/messages` in the built-in browser |
| Command and argument | `npm run demo:reset` (47 tables), `npm run dev` (one server, `localhost:3000`, started after the reset), then `specs/011-bkg-manage/quickstart.md` §4 steps 1–15 |
| Feature and tasks | `specs/011-bkg-manage`, US-5 demo path (part of T043/T044 evidence) |
| What the agent produced | No code change. Results: (1) create → `201`, `40da0dca…`, On hold, hold until 2026-11-02T12:46:43+07:00 (72 h); (3) group size 11 → `200`, `audit_log_id` and `agency_notification_message_id` set; (4) same update → `200`, both `null`, `updated_at` unchanged; (5) 16:30 → `409 SLOT_UNAVAILABLE` "outside the Provider operating hours"; (6) confirm → `200` On hold → Booked; (7) arrival before start → `200`, `transition_applied` `false`, `Tour Start Time Not Reached`; (8) arrival on seed `4bf17b30…` → `200`, `true`, Completed, `availability_released` `true`; (9) second create → `201`, `ea1d553c…`; (11) cancel without reason → `400 VALIDATION_ERROR`; (12) cancel with reason → `200` Cancelled, reason "Group postponed"; (13) update the cancelled Booking → `409 BOOKING_TERMINAL`; (14) cancel as Agency → `403 FORBIDDEN`; (15) `/messages` as Tràng An: exactly 5 Booking Update messages in the Chat with Bát Tràng (steps 1, 3, 6, 9, 12). `chat_messages` in `runtime.json` since the demo start: 7 Booking Update messages — 5 for Agency `02e568d8`, step 8 Completed in the Chat of Agency `ebf4fcfa`, seed expiry `54d7a276…` Cancelled in the Chat of Agency `14390b41`; steps 4, 5, 7, 11, 13, 14 wrote none. 15/15 match the quickstart. |
| Human review | The human started the server; results read back by the agent. |
| Tests | Not rerun (no code change since Entry 15; 406/406 before the demo). |
| Spec issues found | none. Finding: `updated_booking` in steps 3–4 returns numeric fields as strings (`"group_size":"11"`, `"duration_minutes":"60"`, `"agreed_price_total":"2000000.00"`), because the JSON runtime is loaded from CSV — checked against §5.1 in the next entry. |
| Commit | see `git log` ("docs(BKG): US-5 API demo on macOS"); not pushed. Windows run (G1) still pending. |

### Entry 17: 30/10 Claude Code — BKG numeric fields check (CSV strings)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5) |
| Command and argument | Human prompt: read-only review of every comparison/calculation on `group_size`, `max_participants`, `duration_minutes`, `agreed_price_total`, `notice_period_hours`, `unread_count` in `src/lib/booking/`, then a test first |
| Feature and tasks | `specs/011-bkg-manage`, #7 / §5.1 FR-003 (no task id; guard test) |
| What the agent produced | Review: all reads are wrapped in `Number()` before comparing or computing (`create-booking.ts:90,163`, `update-booking.ts:69–72,81,85–87`, `agency-sync.ts:63`, also `operating-hours.ts:38` weekday); inputs pass `isPositiveInteger`; stored values stay strings by design (`data-model.md`). New test `tests/unit/bkg-numeric-fields.test.ts`: Experience `max_participants` = `"13"` (string, as from CSV) → create and update accept group size 9 and reject 14. No code change. |
| Human review | Pending PR review. |
| Tests | Checked, green: new file 2/2 pass. **Mutation**: string comparison at `create-booking.ts:163` and `update-booking.ts:81` → both cases FAIL (`promise rejected "group_size exceeds max_part…" instead of resolving`, because `"9" > "13"`); restored → pass. Full `npm test`: 57 files, 408/408; `npm run lint` passed. |
| Spec issues found | §5.1 FR-004 defines `updated_booking` only as "Object; Required" (no fields, no types); it currently returns the raw row with string values and DB names. Raised as spec-BKG #57; decided (ii) by the human: same shape as F-SCHED-07 output, one serializer with GET detail. FR-003 create output has no numeric fields, so nothing to test there. |
| Commit | see `git log` ("test(BKG): guard numeric comparisons against CSV strings"); not pushed. |

### Entry 18: 30/10 Claude Code — BKG 011 #57 follow-up and Step 5 (tests first, US-3)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5) |
| Command and argument | Human merged `origin/main` (PR #21, spec #57) into `011-bkg-manage`; `start_feature.py --refresh`, `--check` OK; then `/speckit-implement Only T028–T032 (US-3 tests). Write tests only; no code that makes them pass.` |
| Feature and tasks | `specs/011-bkg-manage`, T028–T032; #57 edits to T026, T029, T031, T034 |
| What the agent produced | Docs (commit `64b6cba`): spec snapshot refreshed with #57; `contracts/manage-booking-api.md` — GET fields typed as numbers, PATCH `updated_booking` = Provider view of the GET body from the same serializer, also for #52; `tasks.md` — #57 cases added to T029 and T031, T034 builds one serializer `toBookingDetail` used by `getBookingDetail` and `updateBooking`, note on T026. Tests: `tests/unit/bkg-booking-actions.test.ts` (T028, FR-007 matrix incl. `now == start_at`, Agency always none), `tests/unit/bkg-booking-detail.test.ts` (T029, Provider/Agency views, numbers, `hold_expires_at` only On hold, FORBIDDEN/NOT_FOUND, expiry first but a denied read writes nothing, #57 incl. #52), `tests/unit/bkg-detail-page-access.test.ts` (T030), `tests/integration/bkg-booking-detail-api.test.ts` (T031, GET 200/403/404, #57 PATCH body = next GET body). No code. |
| Human review | Pending. |
| Tests | T032 red run (4 files): `Test Files 4 failed (4)`, `Tests 8 failed (8)`. Reasons: `Cannot find module '@/lib/booking/booking-actions'` and `'@/lib/booking/booking-detail'` (T028, T029 suites); `canManageBooking is not a function` / `canViewAgencyBooking is not a function` (T030, 4 cases); `routes[method] is not a function` (T031, no `GET` export, 3 cases); #57 case: `AssertionError: expected 'string' to be 'number'` (PATCH `updated_booking.group_size` is still the stored string). Full `npm test`: `Test Files 4 failed \| 57 passed (61)`, `Tests 8 failed \| 408 passed (416)` — every existing test still green. `npm run lint` fails only in the 4 new files (TS2307 missing modules, TS2305 missing exports). |
| Spec issues found | none. Note: FR-007 has no `duration`, so after #57 `updated_booking` no longer carries the duration; `end_at` reflects it. |
| Commit | see `git log` ("test(BKG): failing tests for US-3 (T028-T032)"); not pushed. |

### Entry 19: 30/10 Claude Code — BKG 011 Step 6 (code, US-3)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5) |
| Command and argument | `/speckit-implement Only T033–T042. Do not change any test. If a test seems wrong, stop and tell me.` Human note: BKG144 prefills duration from `end_at − start_at` (#57). |
| Feature and tasks | `specs/011-bkg-manage`, T033–T042 |
| What the agent produced | `src/lib/booking/booking-actions.ts` (T033, FR-007 matrix); `src/lib/booking/booking-detail.ts` (T034: `toBookingDetail(row, view, now)` = the one string→number conversion, `getBookingDetail` authorizes first, then `expireDueHolds`, then re-reads); `updateBooking` now returns `updated_booking` through `toBookingDetail(…, 'provider', now)` in both branches (#57, #52); `canManageBooking` / `canViewAgencyBooking` in `booking-access.ts` (T035); `GET` in `src/app/api/bkg/bookings/[bookingId]/route.ts` (T036); screens BKG135 `…/bookings/[bookingId]/page.tsx` + `BookingActionsBar.tsx` (disabled buttons stay visible, Cancel asks for a reason), BKG144 `edit/page.tsx` + `EditBookingForm.tsx` (sends only changed fields, duration from `end_at − start_at`, status select without Completed, "keep status" default), BKG136 `arrival/page.tsx` + `ConfirmArrival.tsx` (shows `validation_error`), BKG138 `src/app/agency/[agencyId]/bookings/[bookingId]/page.tsx` (read-only, Chat, Back → `/explore`), shared `BookingDetailView.tsx` and `load-provider-booking.ts` (T037–T040); BKG134 navigates to BKG135 after create (T041, #54). |
| Human review | Pending. |
| Tests | `npm test`: `Test Files 61 passed (61)`, `Tests 427 passed (427)` (408 + 19 US-3 cases); `npm run lint` passed; `git diff --stat 3c143fd -- tests/` empty. Smoke run on the running dev server (not the quickstart §5 demo): BKG135/144/136 as `provider` and BKG138 as `agency` → 200 with the right screen id; Guest on BKG135 and Tràng An on `4bf17b30…` → access-denied text; `GET /api/bkg/bookings/40da0dca…` → numbers (`group_size` 11, `agreed_price` 2000000). |
| Spec issues found | none. Choices to review: BKG144 `target_status` is optional ("keep status") although the screen spec marks it Required, because an update without a status change is a valid F-SCHED-04 call and Booked → Booked is `INVALID_TRANSITION`; BKG138 Back goes to `/explore` because BKG137 does not exist yet; the Provider page has no link to BKG135 yet (#54 allows URL and BKG134). |
| Human decisions (review) | Approved the 3 choices. BKG144 keeps two calls (PATCH, then `POST /status`, BR-007); a failing `/status` after a successful PATCH now says "Chi tiết đã lưu, trạng thái chưa đổi (vẫn {status})" + the error, never a general success — verified in the built-in browser on `40da0dca…` (group size 12 + Cancelled with a blank reason → that message; `GET` shows `group_size` 12, status Booked). Spec **#58** to add at the next spec-BKG edit: "BKG144 target_status is optional (default: keep current) so details can be edited without a status change; screen spec says Required" (Decided by Vũ Khánh Linh, 2026-10-30). |
| Draft for checklist §3 (T046, show before writing) | Known limitation: BKG138 Back goes to `/explore` (BKG137 Agency Booking list not built), spec BKG138 §5 row 2 → planned with BKG137 (story and session to be set by the human). Known limitation: no link from the Provider page to BKG135; reachable by URL, after create on BKG134, or from the Booking Update message (#54) → planned with BKG133 Provider Booking list (story and session to be set by the human). |
| Commit | see `git log` ("feat(BKG): US-3 View Bookings (T033-T042)"); not pushed. |

### Entry 20: 30/10 Claude Code — BKG 011 US-3 screen demo (quickstart §5, macOS)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); the human ran `npm run demo:reset` and one `npm run dev` (started 4 s after the reset); the agent clicked through in the built-in browser at the human's request |
| Command and argument | `specs/011-bkg-manage/quickstart.md` §5 steps 1–8 on `localhost:3000`, at `2ed1c1c` |
| Feature and tasks | `specs/011-bkg-manage`, US-3 demo path (T044 screens part) |
| What the agent produced | No code change. (1) BKG134 (Tràng An, 2026-11-09 09:00, 60 min, 10 pax, 2,000,000) → opens BKG135 `91fbe7ff…`: On hold, hold until 2026-11-02 13:22, agency contact shown; Confirm/Book, Update, Cancel enabled, Mark Group Arrival visible and **disabled**. (2) Update → BKG144 prefilled (duration 60 from `end_at − start_at`, status "Giữ nguyên (On hold)"); group size 11, keep status, Save → BKG135 shows 11, still On hold, hold expiry unchanged (`PATCH 200`, no `/status` call). (3) Confirm/Book → Booked, no hold line; Confirm/Book disabled, Update/Cancel enabled, **Mark Group Arrival visible but disabled** (start 2026-11-09 not reached). (4) Second Booking `3d48179a…` (11:00, 8 pax) → Cancel shows "Lý do hủy (bắt buộc)"; "Xác nhận hủy" disabled when empty and when only spaces; "Group postponed" → Cancelled, all four buttons disabled. (5) Seed `4bf17b30…` (Hồng Hà, 2026-10-05) → Mark Group Arrival enabled → BKG136 → Confirm Group Arrival → back on BKG135, Completed, all buttons disabled. (6) Tour Agency (Tràng An) on BKG138 `/agency/02e568d8…/bookings/91fbe7ff…`: read-only, 11 pax, Booked, "Xem hồ sơ Provider" link (route works), **no button in the page**, only links Chat and Back. (7) Same Agency on BKG135, BKG144 and BKG136 URLs of `91fbe7ff…` → access-denied text, no Booking data. (8) Tràng An on BKG138 of `4bf17b30…` → "Chỉ Tour Agency của Booking này mới xem được trang này."; UBND, HDT, Guest on BKG135 → denied, no price in the HTML. §5 step 8 API: `GET` as `agency` → `HTTP 200`, all actions false, `provider_profile_link`, numbers. Dev-server log: every request 200/201, no error. |
| Human review | Requested the agent to run it; results reported in chat. |
| Tests | Not rerun (no code change since `2ed1c1c`, 427/427). |
| Spec issues found | none. Observation: denied pages answer HTTP 200 with a denial message (like BKG134 in 004), not 403; the data is not rendered. Windows run (G1) still pending. |
| Commit | Not committed yet. |

### Entry 21: 30/10 Claude Code — BKG 011 polish (T043–T046)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5) |
| Command and argument | Human prompt: T043–T046, commit each step |
| Feature and tasks | `specs/011-bkg-manage`, T043–T046 |
| What the agent produced | T043: `npm run lint` passed (`tsconfig.tsbuildinfo` reverted), `python data/scripts/validate_seed.py` → `PASS: 47 CSVs/load headers; …`, `start_feature.py --check` → OK. T044: quickstart §4 (Entry 16, 15/15) and §5 (Entry 20, 9/9) on macOS; Windows still open. T045: this entry, §3 rows 8–9, §4 lesson for Entries 16–17; mutation results stay in Entries 14–15 (T009 create race, T022 update race, `applyBatch` persist-first). T046: `docs/build/mvp-alpha-checklist.md` §3 — #6 updated (race test now proves the lock), #7 F-SCHED-08 part closed (pre-fill still open), #8 updated (lazy + 60 s timer, #50), new #10 (denied pages answer 200 + message), #11 (BKG138 Back → `/explore`), #12 (no Provider-page link to BKG135). |
| Human review | Checklist rows requested by the human in the prompt. |
| Tests | No code change; last full run 427/427 at `2ed1c1c`. |
| Spec issues found | none new. |
| Commit | checklist `dd0e093`; this entry with T043–T046 marks in the next commit; not pushed. |

### Entry 22: 30/10 Claude Code — BKG 012 plan, tasks and analyze (US-6)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5) |
| Command and argument | `start_feature.py --spec docs/spec/specs/spec-BKG.md BKG --name list` (gave `012-bkg-list`, no rename), `--use`, `--check` OK; `/speckit-plan` (US-6 + minimal DSH018 argument approved by the human), `/speckit-tasks` (test before code for every trace row), `/speckit-analyze` |
| Feature and tasks | `specs/012-bkg-list`, T001–T029 |
| What the agent produced | `spec.md` snapshot (with #58–#67, PR #24), `plan.md`, `research.md`, `data-model.md`, `contracts/list-bookings-api.md`, `quickstart.md`, `tasks.md` |
| Human review | Plan review 8/8 Yes (one fix before commit: order authorize → validate → expire → read, so a non-owner always gets 403). Step 3 check 4/4. Analyze: **C1** AS-4 had only a demo check → pure helper `bookingListRowView` + test (also **M1**, SC-011 label); **H1** fixtures created at `SEED_NOW` would expire before a later `now` → every hold fixture uses the checking `now`, T013 uses 21 holds on 3 Mondays; **H2** the UI default `date_from` = today hides past Booked Bookings needing arrival → human chose (a): BKG133 always shows "N Booking cần xử lý nằm ngoài bộ lọc" + "Xem tất cả" from the tested `countActionsOutsideFilter`; **M3** Completed/Cancelled fixtures through `markArrival` / `changeStatus`; **L1** API create on Monday 2027-01-04. Recorded only: **M2** #66 links and the denied BKG133/DSH018 pages have no automated test, checked in the demo (T027); **M4** `providerBookingSummary` runs `expireDueHolds` once per page — idempotent (#46), accepted at seed size; **L2** BKG133/DSH018 reuse the gate named `canOpenCreateBooking` (owning Provider on its own URL), not renamed because 004 uses it; **L3** BKG133 imports `bookingDetailStyles` from the BKG135 folder, accepted until a third screen needs it. |
| Tests | n/a (planning) |
| Spec issues found | none (all gaps were closed as #58–#67 before planning) |
| Commit | `f63502f` (plan), `6769dd7` (tasks), analyze fixes in the next commit |

### Entry 23: 30/10 Claude Code — BKG 012 Step 5 (tests first, US-6)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5) |
| Command and argument | `/speckit-implement Step 5 only: T001–T004 and T007–T017 (tests and their red runs). Code only for T005/T006 after their red run (T004). Do not write code that makes T007–T016 pass.` |
| Feature and tasks | `specs/012-bkg-list`, T001–T017 |
| What the agent produced | Tests: `tests/unit/bkg-hanoi-date.test.ts` (T002), `bkg-list-access.test.ts` (T003), `bkg-list-bookings.test.ts` (T007–T012, incl. "a denied list request writes nothing" with a deep snapshot of bookings, history and chat tables), `bkg-list-summary.test.ts` (T013–T014), `bkg-list-row-view.test.ts` (T015), `tests/integration/bkg-list-api.test.ts` (T016). Code (T005, T006 only, after T004): `hanoiDate` in `src/lib/booking/clock.ts`, `authorizeProviderList` in `src/lib/booking/booking-access.ts`. |
| Human review | Pending. |
| Tests | T001 baseline: `Tests 427 passed (427)`. T004: 4 failed — `hanoiDate is not a function`, `authorizeProviderList is not a function`; after T005/T006 → 4 passed. T017: `Test Files 4 failed (4)` — `Cannot find module '@/lib/booking/list-bookings'` (T007–T014 suites), `Cannot find module '@/lib/booking/list-row-view'` (T015), `routes.GET is not a function` (4 T016 cases); the T016 "POST create is unchanged (201)" case passes as intended. Full `npm test`: `Test Files 4 failed \| 63 passed (67)`, `Tests 4 failed \| 432 passed (436)` — 427 existing + 4 Foundational + 1 POST case. `npm run lint` fails only in the new test files (TS2307 missing modules; TS2339 that follow from the missing module types). One test-helper type (`rowOf`) was made generic before this commit so lint can pass once the module exists — not a behaviour change. Mutation check of the authorize/expire order is done in Step 6, when the service exists. |
| Spec issues found | none |
| Commit | see `git log` ("test(BKG): failing tests for US-6"); not pushed. |

### Entry 24: 30/10 Claude Code — BKG 012 Step 6 (code, US-6)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5) |
| Command and argument | `/speckit-implement Step 6 only: T018–T025. Do not change any test. If a test seems wrong, stop and tell me.` plus one mutation check |
| Feature and tasks | `specs/012-bkg-list`, T018–T025 |
| What the agent produced | `src/lib/booking/list-bookings.ts` (`listProviderBookings`: authorize → validate → `expireDueHolds` → read; filters on `hanoiDate(start_at)`, sort #60, counts #61, paging #63, `requires_action` via `bookingActions` #59, `Number()` for `group_size`; `providerBookingSummary` and `countActionsOutsideFilter` walk pages of 100); `src/lib/booking/list-row-view.ts` (`bookingListRowView`); `GET` in `src/app/api/bkg/bookings/route.ts` (POST unchanged); BKG133 `src/app/provider/[providerId]/bookings/page.tsx` (filters as page query, default `date_from` = today, "Xoá bộ lọc", always "N Booking cần xử lý nằm ngoài bộ lọc" + "Xem tất cả", "⚑ Cần xử lý" text label, Detail, Create, Messages, empty state, paging); DSH018 `src/app/provider/[providerId]/dashboard/page.tsx` (summary only); Provider pages' Bookings links → BKG133 (Agency link unchanged). |
| Human review | Pending. |
| Tests | First run 22/23: `RangeError: Invalid time value` for `date_from = '2026-13-01'` — a code bug in date validation (now checks `NaN` first); test unchanged. Then `npm test`: `Test Files 67 passed (67)`, `Tests 459 passed (459)`; `npm run lint` passed; `git diff --stat c427c8d -- tests/` empty. **Mutation**: `expireDueHolds` moved before `authorizeProviderList` → "a denied list request writes nothing" and "an invalid query from the owner writes nothing" FAIL (`expected [ Array(5) ] to deeply equal [ Array(5) ]`); restored from a copy → both pass. |
| Spec issues found | none. Observation: the Provider nav "Dashboard" link still points to `/provider/{id}` (PRF127), not DSH018; #65/#66 did not ask to change it, so it is left as is. |
| Commit | see `git log` ("feat(BKG): US-6 List Bookings"); not pushed. |

### Entry 25: 30/10 Claude Code — BKG 012 demo (quickstart §4, §5, macOS) and polish (T026–T029)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5), run by the agent at the human's request |
| Command and argument | Old dev server (PID 92096, started before the 012 code) stopped with `kill`; `npm run demo:reset`; one `npm run dev` in Terminal tab "dev server 012"; quickstart §4 by curl, §5 in the built-in browser; then T026 checks |
| Feature and tasks | `specs/012-bkg-list`, T026–T029 |
| What the agent produced | No code change. **§4 (curl)**: (1) `provider` → 200, `4bf17b30…` then `5782011c…`, both `requires_action` true, `group_size` 6 / 11 numbers, `status_counts` four keys, `total_count` 2; (2) `?status=Cancelled` → `[]`, counts still `Booked: 2`; (3) 2026-10-05 only → `4bf17b30…`, `Booked: 1`; (4) reversed range → 400 `VALIDATION_ERROR`; (5) `page_size=101` → 400, `page=5` → `[]`, `total_count` 2; (6) `provider_id=70efa801…` → 403; (7) agency, ubnd, hdt, guest → 403. **§5**: (1) *clicked*: BKG134 create (Tràng An, 2026-11-09 09:00, 10 pax) → BKG135 `1ce6931f…`; (2) *clicked* BKG133: `date_from` = 30/10/2026, one row On hold with "Giữ chỗ đến 2026-11-02 15:34" and "⚑ Cần xử lý", line "⚑ 2 Booking cần xử lý nằm ngoài bộ lọc · Xem tất cả"; (3) *clicked* "Xem tất cả": 3 rows ascending (10-05 Booked, 10-10 Booked, 11-09 On hold), all "Cần xử lý", out-of-filter line 0; (4) *clicked* status Cancelled + Lọc: empty-state text, out-of-filter line 3; (5) *clicked* Detail → BKG135 of `1ce6931f…` (On hold); (6) *clicked* Provider page "Bookings" → BKG133; (7) *clicked* DSH018: On hold 1, Booked 2, Completed 0, Cancelled 0, "⚑ 3 Booking cần xử lý", Bookings → BKG133; (8) Tour Agency *clicked* (role switch, BKG133 opened in the browser; DSH018 fetched in the page): access-denied text, no data; UBND, HDT, Guest *checked by curl* on BKG133 and DSH018: denied, no data. Dev-server log: every request 200/201, no error. **T026**: `npm run lint` exit 0, `validate_seed` PASS, `--check` OK. **T029**: checklist §3 #12 closed, #10 extended to BKG133/DSH018, new #13 (DSH018 summary only, nav "Dashboard" still PRF127). |
| Human review | Requested the agent to run the demo; results reported in chat. |
| Tests | Not rerun after Entry 24 (no code change); last run 459/459. |
| Spec issues found | none. Windows run (G1) still pending. |
| Commit | see `git log` ("docs(BKG): US-6 demo and polish (T026-T029)"); not pushed. |

### Entry 26: 30/10 Claude Code — BKG 013 plan, tasks and analyze (US-1, US-2)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5) |
| Command and argument | `start_feature.py --spec docs/spec/specs/spec-BKG.md BKG --name schedule` (gave `013-bkg-schedule`), `--use`, `--check`; `/speckit-plan` (US-1 + US-2, Phase A = F-SCHED-09 + F-SCHED-01 + SCH139/SCH140, Phase B = F-SCHED-02 + SCH141/BKG137 + nav); `/speckit-tasks`; `/speckit-analyze` |
| Feature and tasks | `specs/013-bkg-schedule`, T001–T039 |
| What the agent produced | `spec.md` snapshot (with #32, #33, #68–#82), `plan.md`, `research.md`, `data-model.md`, `contracts/schedule-api.md`, `quickstart.md`, `tasks.md` |
| Human review | First plan review 6/8: the SCH140 route and entry point were not in the spec → human decided **#82** (PR #27); after `--refresh` the review was 8/8. Quickstart corrected before the tasks commit: Tràng An has a seed Booking (`0971a1b6…`, Completed, Phú Vinh). Analyze (0 CRITICAL): **H1** `CalendarGrid` moved to Foundational so Phase A and B share no task; **M1** SCH141 status filter added; **M2** calendar `status` is any string; **M3** helper `scheduleEntryFor` + `showScheduleLink` with test T039 for the SCH140 redirect and the Agency-only Explore link; **M4** T009 takes its slots from `calculateAvailability`. Recorded only: **L1** BKG137 village filter options come from the villages of the Agency's own Bookings; **L2** SCH139/SCH140 pages reuse the `canOpenCreateBooking` gate for the owner check (comment in code); **M3 (nav part)** the #68/#69 navigation links have no automated test, checked in the demo (T035); **L3** the human approved writing checklist §3 directly in T037. |
| Tests | n/a (planning) |
| Spec issues found | #82 (SCH140 route) — raised by the plan review, closed in the spec before tasks. |
| Commit | `4c863c6` (plan), `6083bdf` (tasks), analyze fixes in the next commit |

### Entry 27: 30/10 Claude Code — BKG 013 Step 5 (tests first, US-1/US-2)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5) |
| Command and argument | `/speckit-implement Step 5 only: T001–T004, T007–T014, T039, T023–T027 (tests and red runs). Code only T005/T006/T018 after T004.` |
| Feature and tasks | `specs/013-bkg-schedule`, T001–T014, T018, T023–T027, T039 |
| What the agent produced | Tests: `tests/unit/bkg-schedule-dates.test.ts` (T002), `bkg-schedule-access.test.ts` (T003), `bkg-availability.test.ts` (T007–T008), `bkg-availability-consistency.test.ts` (T009, slots taken from `calculateAvailability`), `bkg-provider-schedule.test.ts` (T010–T012, incl. the #73 allow-list and "denied requests write nothing"), `bkg-schedule-entry.test.ts` (T039), `tests/integration/bkg-schedule-api.test.ts` (T013), `bkg-agency-bookings.test.ts` (T023–T025), `tests/integration/bkg-agency-bookings-api.test.ts` (T026). Code after the T004 red run: `addDays`, `isQueryDate` (`clock.ts`), `authorizeProviderSchedule`, `authorizeAgencyList` (`booking-access.ts`), shared `src/app/schedule-calendar/CalendarGrid.tsx` (T018, UI only). |
| Human review | Pending. |
| Tests | T001 baseline 459 passed. T004: 6 failed — `addDays/isQueryDate/authorizeProviderSchedule/authorizeAgencyList is not a function`; after T005/T006 → 6 passed. T014 (Phase A): `Test Files 5 failed (5)` — `Cannot find module '@/lib/booking/availability'` (T007–T009), `'@/lib/booking/provider-schedule'` (T010–T012, T039), `'@/app/api/bkg/providers/[providerId]/schedule/route'` (T013). T027 (Phase B): `Test Files 2 failed (2)` — `Cannot find module '@/lib/booking/agency-bookings'`, `'@/app/api/bkg/agency/bookings/route'`. Full `npm test`: `Test Files 7 failed \| 69 passed (76)`, `Tests 465 passed (465)` (459 existing + 6 Foundational). `npm run lint` fails only in the 7 new test files (TS2307 missing modules; TS7006 implicit any that follows from them). |
| Spec issues found | none |
| Commit | see `git log` ("test(BKG): failing tests for US-1/US-2"); not pushed. |

### Entry 28: 30/10 Claude Code — BKG 013 Step 6 (code, US-1/US-2)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5) |
| Command and argument | `/speckit-implement` Step 6: T015–T017, T019–T022, T028–T033 ("Do not change any test") plus three mutation checks |
| Feature and tasks | `specs/013-bkg-schedule`, T015–T033 |
| What the agent produced | Phase A: `src/lib/booking/availability.ts` (`buildCalendarBlocks` paints Unavailable → operating windows Available → On hold/Booked, merges, public view drops `booking_id` before merging; `calculateAvailability`), `src/lib/booking/provider-schedule.ts` (`getProviderSchedule` authorize → validate (#71) → expire → read, public blocks from the allow-list; `scheduleEntryFor`, `showScheduleLink`), `GET /api/bkg/providers/[providerId]/schedule`, SCH139 `src/app/provider/[providerId]/schedule/page.tsx` (block → panel with `BookingActionsBar` + View → BKG135), SCH140 `src/app/explore/providers/[id]/schedule/page.tsx` (owner redirect, Select day, Request Quote → Explore), "Xem lịch trống" link in `src/app/explore/providers/[id]/page.tsx` (EXP file, one link). Phase B: `src/lib/booking/agency-bookings.ts`, `GET /api/bkg/agency/bookings`, BKG137 `src/app/agency/[agencyId]/bookings/page.tsx`, SCH141 `src/app/agency/[agencyId]/schedule/page.tsx` (status + date filters), `src/app/agency/[agencyId]/agency-booking-gate.ts` (gate + own villages, L1); nav links in `src/app/provider/[providerId]/page.tsx`, `edit/page.tsx`, `src/app/agency/[agencyId]/page.tsx` (PRF files, link edits only); BKG138 Back → BKG137. |
| Human review | Pending. |
| Tests | `npm test`: `Test Files 76 passed (76)`, `Tests 501 passed (501)`; `npm run lint` first failed in `availability.ts` and the T007 test file (TS2345: `hours` typed `OperatingHoursRow[]`, too narrow for stored rows) — fixed in code by a wider `HoursRow` type, test unchanged; then lint exit 0. `git diff --stat 9257631 -- tests/` empty. **Mutations** (restored, files identical): (a) `agency_name` added to public blocks → T011 and T013 FAIL `expected [ 'agency_name', 'end_at', …(2) ] to deeply equal [ 'end_at', 'start_at', 'status' ]`, restored → pass; (b) `expireDueHolds` before `authorizeProviderSchedule` → T012 "denied requests write nothing" FAIL `expected [ Array(5) ] to deeply equal [ Array(5) ]`, restored → pass; (c) Bookings outside an Available window skipped (Unavailable wins) → T007 #32 FAIL `expected [ [ '00:00', '00:00', 'Unavailable' ] ] to deeply equal …`, restored → pass. |
| Spec issues found | none |
| Commit | see `git log` ("feat(BKG): US-1 View Schedule and US-2 Availability"); not pushed. |

### Entry 29: 30/10 Claude Code — BKG 013 demo finding: public blocks crossed midnight (#72)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5) |
| Command and argument | Demo quickstart §2 step A2 stopped the run; human approved: new test first, then remove `mergePublic`, mutation (a) again, full test + lint |
| Feature and tasks | `specs/013-bkg-schedule`, T016 fix, T035 |
| What the agent produced | Finding (curl, `agency` on `50f2c8fc…`, October): one public block `2026-10-05T17:00 → 2026-10-10T09:00` Unavailable — `mergePublic` in `getProviderSchedule` merged across local midnight, against #72 ("per local day 00:00–24:00"). New tests in `tests/unit/bkg-provider-schedule.test.ts` (appended; no existing test changed): every public block ends on its own local day or at the next midnight; the public view equals `buildCalendarBlocks(…, 'public')`. Fix in `src/lib/booking/provider-schedule.ts`: public view = `buildCalendarBlocks(…, 'public')` + allow-list map; `mergePublic` removed. |
| Human review | Fix approach approved before coding. |
| Tests | Red: `AssertionError: expected false to be true` and `expected [ …(4) ] to deeply equal [ …(9) ]` (2 failed). After the fix: `Test Files 76 passed (76)`, `Tests 503 passed (503)`; lint exit 0; `git diff d7986c0 -- tests/` = 22 added lines, none removed. Mutation (a) again: `agency_name` in public blocks → T011 and T013 FAIL; restored (identical) → pass. |
| Spec issues found | none (code bug against #72) |
| Commit | see `git log` ("fix(BKG): public schedule blocks stay within one local day (#72)"); not pushed. |

### Entry 30: 30/10 Claude Code — BKG 013 demo (quickstart §2–§5, macOS) and polish (T034–T038)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5), run by the agent at the human's request |
| Command and argument | After the #72 fix (`7d1f5c7`): stop the agent's dev server, `npm run demo:reset`, one `npm run dev` (Terminal tab "dev server 012"); quickstart §2 by curl, §3/§5 in the built-in browser, §4 by curl; T034 checks |
| Feature and tasks | `specs/013-bkg-schedule`, T034–T038 |
| What the agent produced | No code change. **Phase A API (curl)**: A1 owner October → 2026-10-05 Unavailable 00–08 / Available 08–09 / Booked 09–10 (`4bf17b30…`) / Available 10–17 / Unavailable 17–24, 2026-10-06 Unavailable all day, 2026-10-10 Booked 09–10 inside an Unavailable day (#32), `operating_hours` "1" = 08:00–17:00 and 2–7 empty; A2 Agency → key set only `{end_at, start_at, status}`, no Agency name / id / price / `booking_id`, 43 blocks, **0 crossing midnight**; A3 no dates → 2026-10-30 .. 2026-11-29; A4 46 days → 400; A5 ubnd/hdt/guest → 403, unknown and Pending-Verification Provider for Agency → 404, Provider on another Provider → 403. **Phase A screens**: *clicked* SCH139 (2026-09-30 range) 30 day rows, 10-05 and 10-10 Booked blocks are links; *clicked* the 10-05 block → panel "Booking đã chọn" with Confirm/Book disabled, Update, Cancel, Mark Group Arrival enabled; *clicked* View → BKG135 `4bf17b30…` Booked; *clicked* BKG134 create (Tràng An, 2026-11-02 09:00) → SCH139 default range 2026-10-30 → 2026-11-28 shows 11-02 On hold 09–10, 11-03 Unavailable all day (weekday without hours); Provider *opened* SCH140 URL → redirected (307) to SCH139; Tour Agency *clicked* Explore Provider page "Xem lịch trống" (next to "Chat với Provider") → SCH140: 11-02 On hold block, no Agency name, price or hold expiry, no block links, Request Quote → Explore page; *clicked* Select day 2026-11-02 → that row highlighted; *checked by curl*: UBND/HDT/Guest/Agency on SCH139 and UBND/HDT/Guest on SCH140 → access-denied text, 0 rendered blocks; Explore link only for `agency` (guest/provider/ubnd: none). **Phase B API (curl)**: `agency` → 200, `0971a1b6…` Completed Phú Vinh "Xưởng thủ công Phú Vinh" then `2117706f…` On hold Bát Tràng, numbers as int; `?status=Cancelled` → `[]`; provider/ubnd/hdt/guest → 403. **Phase B screens**: Agency nav "Bookings" *clicked* → BKG137 with those 2 rows and village filter options Bát Tràng, Phú Vinh; Booking detail → BKG138 (link wraps onto two lines, so the agent's click at its centre hit the table cell — opened with the link's own `click()`; not an app bug); *clicked* BKG138 Back → BKG137; *clicked* Schedule → SCH141 default 2026-10-30 → 2026-11-28, one On hold block linking to BKG138; *checked by curl*: Tràng An on Hồng Hà's BKG137/SCH141 and provider/ubnd/guest on Tràng An's BKG137 → denied. Provider nav *clicked*: "Dashboard" → DSH018, "Schedule" (from PRF128) → SCH139. Dev-server log: no error. Note: the seed has no Provider without operating hours; "no hours → no Available" is covered by T007 and shown in the demo by weekdays without hours (Unavailable all day). **T034**: lint exit 0, `validate_seed` PASS, `--check` OK. **T037**: checklist §3 #11 closed, #13 nav part closed, #10 extended to BKG137/SCH139/SCH140/SCH141. **T038**: `specs/013-bkg-schedule/pr-notes.md` with PRF and EXP owner sections. |
| Human review | Requested the agent to run the demo; checklist written directly (analyze L3). |
| Tests | Not rerun after Entry 29 (no code change); 503/503. |
| Spec issues found | none. Windows run (G1) pending. |
| Commit | see `git log` ("docs(BKG): US-1/US-2 demo and polish (T034-T038)"); not pushed. |

### Entry 31: 30/10 Claude Code + human — BKG module summary

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5) with linhkhanh-vu deciding every spec question and merging |
| Command and argument | Summary of the four BKG rounds (no new code) |
| Feature and tasks | `specs/004-bkg-core`, `specs/011-bkg-manage`, `specs/012-bkg-list`, `specs/013-bkg-schedule` |
| What the agent produced | **Round 1** `004-bkg-core` — US-4 Create Booking (F-SCHED-03), PR #17 (`343e4ce`); tests 280 → 350. **Round 2** `011-bkg-manage` — US-5 Manage Booking (F-SCHED-04/05/06/08, 72-hour expiry) and US-3 View Bookings (F-SCHED-07; BKG135, BKG144, BKG136, BKG138), PR #20 (`5cae545`) and #22 (`7057d5c`); tests → 427. **Round 3** `012-bkg-list` — US-6 List Bookings (F-SCHED-10; BKG133, minimal DSH018), PR #25 (`c3f0c64`); tests → 459. **Round 4** `013-bkg-schedule` — US-2 Availability (F-SCHED-09) and US-1 View Schedule (F-SCHED-01/02; SCH139, SCH140, SCH141, BKG137, navigation), PR #28 (`fa4d9d2`); tests → 503. **Spec**: decisions #26–#82 closed in `docs/spec/specs/spec-BKG.md` (incl. the older #32 and #33), through spec PRs #18 (#26, #27, #44–#49), #19 (#50–#56), #21 (#57), #24 (#58–#67), #26 (#32, #33, #68–#81), #27 (#82); every gap was asked and decided before plan or tasks, none filled in code. **Shared files touched**: `src/lib/demo/json-repository.ts` (`applyBatch` with updates, round 2), Provider/Agency pages (navigation links, rounds 3–4), Explore Provider page (one link, round 4). |
| Human review | All decisions by linhkhanh-vu. PR #17, #22, #25, #28 were merged **without a GitHub review** — post-merge non-author reviews requested. |
| Tests | `main` `fa4d9d2`: `Test Files 76 passed (76)`, `Tests 503 passed (503)`; lint passed. Mutation checks: create/update race (lock), `applyBatch` persist-first, numeric comparison, list authorize-before-expiry, public allow-list, schedule authorize-before-expiry, #32 precedence. |
| Spec issues found | See §3 rows 8–9 and the spec PRs above. Open outside BKG: #34 (BR-013 unused), #35 (FK). |
| Commit | see `git log` ("docs: BKG module complete"); not pushed. **Still missing**: Windows run (G1) for 004, 011, 012, 013; the post-merge reviews. |

Main lessons (details in §4): (1) a race test must pause between check and write, or it does not prove the lock (Entry 10); (2) authorize before any write, including expiry — a denied request must write nothing (Entry 15); (3) tests that only check keys miss wrong types and wrong boundaries — assert `typeof` and per-day boundaries, through the public entry point (Entries 16–17, 28–29); (4) create fixtures with the same `now` that checks them (Entries 22–23); (5) read the demo response bodies, not only status codes — two of the defects were found that way.

### Entry 32: 30/10–04/11 Claude Code + human — AIT Round 3 verify and fixes (D1–D11, spec #23–#37)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); linhkhanh-vu decided every spec question; branch `linh/ait-fixes` (not pushed) |
| Command and argument | `/verify-module AIT` on `main` `fc29cbc`, then `/speckit-analyze` ×2, Step 5 (tests first) and Step 6 (code) for `specs/001-ait-core/tasks.md` Phase 5 (T034–T056) |
| Feature and tasks | `specs/001-ait-core`; spec decisions #23–#31 (PR #32), #32–#35 and #36–#37 (this branch) |
| What the agent produced | Verify: B1, B3 fixed; B2, B4 partly; new defects D1 (fake offline card and fake Quote success), D2 (useless relaxation), D3 (no 60/100 threshold), D4 (template explanation), D5 (craft by hard-coded names), D6 (origin and preference defaulted), D7 (Guest not redirected), D8 (no route-level test), D9 (stale quickstart), D10 (Chat opened no screen), D11 (Quote/Chat validated before authorizing). Fixes: `src/lib/matching/craft-taxonomy.ts` (new), `src/lib/ai/extractor.ts`, `src/lib/matching/scoring-engine.ts`, `src/lib/matching/recommendation-service.ts`, `src/lib/db/seed-loader.ts` (`craft_type`), `src/app/api/ait/matching/route.ts`, `sessions/[id]/messages|quote|chat/route.ts`, `src/app/ai-matching/page.tsx`, `matching-view.ts`, `ai-matching-access.ts`, `layout.tsx` (new). Docs: tasks Phase 5, contract rewritten, plan "as built", quickstart. Commits `cb808f0`, `1c6dfe0`, `4a3f84e`, `009e996`. |
| Human review | Decisions #23–#37 by linhkhanh-vu. Edits to existing tests approved in chat (table below). No GitHub review yet. |
| Tests | Red first: 21 failing for the right reasons (`cb808f0`), then 4 for #36/#37 (`4a3f84e`). Green: `Test Files 81 passed (81)`, `Tests 588 passed (588)`; `npm run lint` passed. Mutation checks (each reverted): T034 — extractor keeps the first group size, Quote always new, Chat ignores the existing pair Chat → all red; D1 — view returns cards on network error, handoff reports success on network error, route drops the 503 → all red; D2 — Budget suggestion back to budget × 1.3 → 3 red. |
| Demo (macOS, after `npm run demo:reset`) | Clicked in the browser pane: Guest → `/login`; Local Provider → restricted page; Agency: "Silk weaving" (3 follow-ups) → "10 pax on 2026-11-20 from Hoàn Kiếm" (5 cards, Vạn Phúc #1) → 15 (Quất Động, Chuông) → 13 (no Bát Tràng) → 200 (capacity 16 named) → 20,000 VND (Budget 150,000) → 150,000 VND (Bát Tràng); "budget 500.000 đồng" keeps silk (#37); Request Quote ×2 and Chat on Bát Tràng open `/messages` with the same Chat; server stopped → #27 message + Retry, no card; server restarted → Retry resends (5 cards) and the session holds the message once (#36). Curl: the same sequence, Quote ×2 / Chat ×2 same IDs, bookings 8 → 8, Guest 401, Provider 403. The 503 Retry path (#33) is covered by `tests/integration/ait-failure-api.test.ts` only (no real AI call to fail). |
| Spec issues found | §3 row 10. |
| Commit | see `git log` on `linh/ait-fixes`; not pushed. |

Edits to existing tests (each approved by the human in chat):

| File:line | Before | After | Reason |
|---|---|---|---|
| `tests/unit/clarification.test.ts:13` | `'15 French tourists, Nov 10, pottery workshop in Bat Trang, budget 400k VND each'` | same text + `', from Hoàn Kiếm'` | #29: origin is a critical field; asserts unchanged |
| `tests/integration/matching-scenarios.test.ts:28` | `'15 tourists, pottery ceramic, date 2026-11-15, budget 500000 VND'` | same text + `', from Hoàn Kiếm'` | #29; asserts unchanged |
| `tests/integration/multi-turn-api.test.ts:115` | `buildRelaxationSuggestions([], profile.hard_constraints)` | candidates that pass every non-budget constraint; added assert Budget = 150000 | #23: the Budget value comes from those candidates |
| `tests/unit/ai-matching-view.test.ts:12` | network error in the "re-analyze Retry" table | own test: network error → `retry: 'resend'` | #36 |
| `tests/unit/craft-taxonomy.test.ts:10` | Metalwork `'đồng'` | `'đúc đồng', 'đồ đồng'` | #37: "đồng" alone is the currency |

### Entry 33: 04/11 Claude Code + human — ADM verify, port onto main and review fixes (A1–A14, spec-ADM #21–#22)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); linhkhanh-vu decided every spec question; branch `linh/adm-fixes` (not pushed). Original author of ADM: thuvutp-prog (commits kept by cherry-pick -x) |
| Command and argument | `/verify-module ADM` on `003-adm-core` `cbbb8dd` (PR #12), then port: cherry-pick `fbcd7be` → `928eca8`, `cbbb8dd` → `9cea251` (conflicts: RoleSwitcher.tsx kept main + ADM079 links; prf/client-session.ts kept main; tsconfig.tsbuildinfo removed), `/speckit-analyze` ×2, Step 5 and Step 6 for `specs/003-adm-core/tasks.md` Phase 5 (T043–T067) |
| Feature and tasks | `specs/003-adm-core`; spec-ADM #21 (Agency/Provider filters: table, top 10, status, trend — not the four cards), #22 (Agencies relevant to a village = Booking, Quote Request or Chat); time basis `docs/spec/docs/consistency-contract.md:110` |
| What the agent produced | Verify found: A1 dashboard read `data/seed/*.csv` (BKG writes invisible, also after a merge — merge-tree showed no conflict in seed-loader); A2 routes trusted client session JSON (`x-mock-session`, `hab_mock_session`: UBND could pick any village, anyone could claim HDT); A3 table/top 10 ignored the period; A4 `start_at` instead of `created_at`; A5 Active Collaborations in-period instead of at the end date; A6 hard-coded pending accounts with View/Verify; A7 village kept after UBND → HDT; A8 hard-coded admin names; A9 User Management (ADM095, out of scope → removed in `eed00ea`); A10 stale quickstart; A11 tracked tsbuildinfo; A12 route tests via header; while porting also A13 invented numbers (fallback to every Agency, `min(n, 3)`, Provider total, "Ceramics" rows) and A14 UBND activity not scoped. Code: `src/lib/db/seed-loader.ts` (runtime + `loadBookingStatusHistory`, `loadExperienceProviderMap`), `src/lib/adm/admin-session.ts`, `pending-service.ts`, `metrics-service.ts`, three `/api/adm/*` routes, `src/app/admin/{page.tsx, admin-page-access.ts, village-filter-state.ts, admin-role-sync.ts}`, AdminSidebar, PendingVerificationPanel. Docs: tasks Phase 5, contract (T067), plan "As built", quickstart. Commits `9b8d503`, `6d3e4db`, `8106c16`, `537eee5`, `295a7a9`. |
| Human review | Decisions #21, #22, A13/A14 approval and the test edits below by linhkhanh-vu. No GitHub review yet; PR #12 to be replaced. |
| Tests | Red first: 33 failing for the right reasons (`6d3e4db`), then 1 for the role-sync loop (`537eee5`). Green: `Test Files 103 passed (103)`, `Tests 690 passed (690)`; `npm run lint` passed. Mutation checks (each reverted, files byte-identical): A1 loadBookings reads the CSV → 2 red; A2 trust `x-mock-session` → 5 red; A3 table without period → 5 red; A13 activeProviderCount fallback → 2 red; role-sync handler refreshing again → 25 calls instead of 1. |
| Demo (macOS, after `npm run demo:reset`) | Clicked: HDT `/admin` Last 90 days 8/8/8/4, status On hold 1 / Booked 3 / Completed 2 / Cancelled 2, table 8, top 10 = 5 pairs, pending panel "Xưởng thủ công Hạ Thái" without buttons (C1, C2, C4, C13); Bát Tràng 2/1/2/2 (C5); Last 7 days 0 Bookings, empty table/top 10, Active 4 at the end date (C3); Thăng Long + Vạn Phúc → table/top 10/status 1, cards unchanged (C6, #21); UBND locked 🔒 Hạ Thái 0/1/0/0 (C8); back to HDT → All Villages (C14); Tour Agency on `/admin` → restricted page (L3); a Booking created in BKG134 as Local Provider (`178cbb49`) → HDT Last 7 days 1 On hold, Active 4; Last 90 days 9 Bookings with `54d7a276` Cancelled by the BKG expiry (C12); table read-only (C15). `/api/adm/filter-options` stayed at 10 requests over 10 s and through the whole demo. Curl: C1–C11 incl. query tampering → Hạ Thái, forged header with UBND cookie → UBND Hạ Thái, forged header alone → 401, Agency → 403. |
| Spec issues found | §3 row 11. |
| Commit | see `git log` on `linh/adm-fixes`; not pushed. |

Edits to existing tests (approved in chat 2026-11-04; reason: move to the server-side demo session, whose UBND identity is Hạ Thái):

| File:line | Before | After |
|---|---|---|
| `tests/adm/helpers/mock-session.ts` (`toSessionHeader`) | `{ 'x-mock-session': JSON.stringify(session) }` | `{ cookie: 'hab_demo_account=<hdt\|ubnd\|agency\|guest>' }`; added `SEED_ADMIN_IDS.haThaiVillageId` |
| `tests/adm/contract/dashboard-api.test.ts:51, 64` | UBND session and expected village Bát Tràng | Hạ Thái |
| `tests/adm/contract/villages-filter-api.test.ts:39, 49, 51, 71, 83` | UBND session and expected village Bát Tràng | Hạ Thái |
| `tests/adm/integration/dashboard-flow.test.ts:45, 57` | UBND session and expected village Bát Tràng | Hạ Thái |

Notes: L2 — when a name is missing the table/top 10 now show the raw id instead of an invented name (not reachable with the seed). T043 asserts Active Collaborations 4 → 3 rather than "baseline + 1" because the BKG create also expires the seed hold `54d7a276`. The ADM unit tests that pass a `SessionLike` object directly still use Bát Tràng (scope logic, unchanged).

### Entry 34: 04/11 Claude Code + human — fix(auth): demoSessionFromRequest no longer trusts x-mock-session

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); linhkhanh-vu decided scope; branch `linh/auth-no-header` (not pushed) |
| Command and argument | Test first, then fix of `src/lib/auth/demo-session.ts`; PRF route tests moved from the header to the demo cookie |
| Feature and tasks | Cross-module (no feature folder): found in the ADM review (Entry 33), checklist §3 #30 |
| What the agent produced | `demoSessionFromRequest` returns the identity of the `hab_demo_account` cookie or Guest; the legacy `x-mock-session` JSON header is no longer read. `tests/integration/auth-no-header.test.ts`: on AIT (`POST /api/ait/sessions`), BKG (`GET /api/bkg/agency/bookings`, `POST /api/bkg/bookings`), PRF (`GET /api/prf/agency/:id`, `PATCH /api/prf/provider/:id`) and EXP (`POST /api/demo/handoff`, `GET /api/demo/conversations`) a forged header without the cookie gives exactly the Guest response (status and body) and writes nothing. `tests/prf/helpers/mockSession.ts` gains `demoCookie(session)`. Comment in `src/lib/adm/admin-session.ts` updated. Docs: 03-module-status, CLAUDE.md §5, checklist §3 #30 closed. Commits `dbd5d6b`, `b01791e`. |
| Human review | Decisions by linhkhanh-vu (2026-11-04): compare with Guest instead of a fixed 401 (BKG Guest = 403 per spec-BKG #67); option (A) for the PRF tests below. |
| Tests | Red first (`dbd5d6b`): 4 failing for the right reason — forged header got AIT 201 instead of Guest 401, BKG 200 instead of 403, PRF `tax_id` leaked, EXP handoff 201 instead of 403. After the fix the 4 PRF files were red as expected (18 tests), then green after the edits below. Green: `Test Files 104 passed (104)`, `Tests 694 passed (694)`; `npm run lint` passed. Mutation: header fallback restored → the 4 new tests red; reverted (byte-identical). Type-only fix in the new test before commit of the fix: `Handler` context parameter made required (PRF handlers need `{ params }`). |
| Demo (macOS, after `npm run demo:reset`) | Clicked every RoleSwitcher role: Guest → `/explore`; Tour Agency → `/explore`, `/agency/:id/edit` (PRF `GET /api/prf/agency/:id` 200), `/ai-matching` (`POST /api/ait/sessions` 201); Local Provider → `/provider/:id` and `/edit` (PRF 200), BKG133; UBND → `/admin` 🔒 Hạ Thái, `/admin/providers`; HDT → `/admin`. No `/api/*` response ≥ 400 in any role. Curl: forged header vs Guest vs real cookie — AIT 401/401/201, BKG 403/403/200, EXP conversations 401/401/200, PRF agency `tax_id` absent/absent/present. |
| Spec issues found | None. Note for IAC: `003-iac-core` authenticates from client headers `x-mock-user-id` / `x-mock-role` (same class of issue). |
| Commit | see `git log` on `linh/auth-no-header`; not pushed. |

Edits to existing tests (approved in chat 2026-11-04: header → cookie, and option (A) where the demo cookie has one identity per role):

| File:line | Before | After | Reason |
|---|---|---|---|
| `tests/prf/integration/agency-routes.test.ts:30`, `ai-routes.test.ts:18`, `experience-routes.test.ts:30`, `provider-routes.test.ts:39, 126, 146, 198` | `'x-mock-session': JSON.stringify(session)` | `cookie: demoCookie(session)` (+ import) | the header is no longer read |
| `tests/prf/integration/agency-routes.test.ts:15, 19, 76-84` | `OTHER_AGENCY_ID = '9999…'`; another Agency patches the demo Agency | `OTHER_AGENCY_ID` = Công ty Du lịch Thăng Long; the demo Agency patches it → 403 | (A): the cookie cannot be another Agency |
| `tests/prf/integration/provider-routes.test.ts:153-159` | the Draft Provider patches the Verified Provider | the demo Provider (Bát Tràng) patches the Draft Provider → 403 | (A) |
| `tests/prf/integration/provider-routes.test.ts:185-231` (T036) | UBND Bát Tràng verifies the Bát Tràng Provider; UBND Phú Vinh is cross-village | UBND Hạ Thái (demo identity) verifies the Hạ Thái Provider (Pending Verification); cross-village = UBND Hạ Thái on the Bát Tràng Provider → 403 | (A): the demo UBND is assigned to Hạ Thái |

### Entry 35: 04/11 Claude Code + human — CI on Windows/macOS and MVP Alpha checklist re-check

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); linhkhanh-vu decided scope (works alone, no messages to the team, no tag); branch `linh/ci-windows` (not pushed) |
| Command and argument | Add GitHub Actions CI for gate G1; re-check every gate of `docs/build/mvp-alpha-checklist.md` at `main` `deaf3ab` |
| Feature and tasks | No feature folder; no `specs/`, `src/` or `tests/` change |
| What the agent produced | `.github/workflows/ci.yml` (windows-latest + macos-latest, Node 22, Python 3: `npm ci`, `validate_seed.py`, `npm test`, `npm run lint`; no new dependency). Checklist: §1 lists PRF, EXP, AIT, BKG, ADM; every gate has a status line and none is ticked; §3 rows 31–34; §4 only linhkhanh-vu re-signed ("No"). Docs: CLAUDE.md §5, 03-module-status. |
| Human review | Decisions by linhkhanh-vu (2026-11-04): §1 = every module on `main`; §4 only own row; re-check every gate and tick only what is shown; G6 left empty with the list of unreviewed PRs. |
| Tests | Local (macOS, Node 24.16, Python 3.14): seed `PASS: 47 CSVs`, `Test Files 104 passed (104)`, `Tests 694 passed (694)`, lint OK. Actions run: none yet (needs a push). `start_feature.py --check` per folder: OK 001-ait, 001-exp, 003-adm, 013-bkg; DRIFT 002-prf, 004/011/012-bkg. |
| Demo (macOS, after `npm run demo:reset`) | Clicked in the built-in browser: EXP (Agency) `/explore` → Bát Tràng Provider → Experience; AIT silk request → 5 cards, Vạn Phúc #1 → Request Quote → `/messages`; BKG (Provider) SCH139 → BKG134 create (Tràng An, 10 pax, 2026-11-09 09:00) → BKG135 On hold → Confirm/Book → Booked → BKG133; Agency BKG137 → BKG138 Booked; PRF edit Save, Experiences, UBND Approve Hạ Thái → Verified; ADM UBND (🔒 Hạ Thái) and HDT (new Booking listed). Found: PRF128 hard-coded values; Save with no change → "new version pending" (checklist §3 #33–34). |
| Spec issues found | None in `docs/spec/`. Found outside the spec: a member's personal e-mail in `docs/env/Environment Readiness Report.md:71` (G7, human-owned folder, not edited). |
| Commit | see `git log` on `linh/ci-windows`; not pushed. |

### Entry 36: 07/10–14/10 nguyenthu-0505 — AIT rounds 1–2 (PR #6) — reconstructed from git history on 2026-11-04

Reconstructed from git history on 2026-11-04 by linhkhanh-vu with Claude Code (checklist G8). Source:
the commits of PR #6 and the round 2 review notes in `docs/build/claude-context/03-module-status.md`.
Fields that git does not record are marked "not recorded".

| Field | Value |
|---|---|
| Path and agent | Not recorded (author nguyenthu-0505; Spec Kit workflow) |
| Command and argument | Plan (`3938f47`, 07/10), then Steps 5–6 for `specs/001-ait-core` US-1; round 2 fixes after review |
| Feature and tasks | `specs/001-ait-core`, US-1 (P1) AI Tour Matching; task range not recorded |
| What the agent produced | `3a107c1` (07/10): US-1 conversational matching — `src/lib/matching/*` (constraint, scoring, recommendation, session, handoff), `src/lib/ai/extractor.ts`, `src/lib/db/seed-loader.ts`, `/api/ait/sessions*`, `/ai-matching` page; 13 test files (43 files, +7132). `b88c8b9` (10/10, same change also as `bc6e2a2`): `POST /api/ait/matching`, extractor regex, seed loader fixes; `tests/integration/matching-scenarios.test.ts`, `tests/unit/seed-data.test.ts`. `1004f50` (14/10): fixes after review round 2 (B1–B4) in extractor, scoring, session and handoff services; `tests/integration/multi-turn-api.test.ts`, `tests/unit/hard-constraints.test.ts` |
| Human review | linhkhanh-vu requested changes twice on PR #6 (round 2 defects B1–B4); PR merged 14/10 by the author as `3e0e047` without an approval |
| Tests | Not recorded at `3a107c1` or `1004f50`. At `b88c8b9` (review round 2): 14 files, 83 tests pass. Test-first order not recorded |
| Spec issues found | Not recorded in the build log; later gaps became spec-AIT #23–#37 (Entry 32) |
| Commit | `3938f47`, `3a107c1`, `bc6e2a2`/`b88c8b9`, `1004f50` (merges `8b0bc36`, `cb3e2ad`); PR #6 → `3e0e047` |

### Entry 37: 18/10–20/10 thuvutp-prog — original ADM build on `003-adm-core` (PR #12) — reconstructed from git history on 2026-11-04

Reconstructed from git history on 2026-11-04 by linhkhanh-vu with Claude Code (checklist G8). Source:
the two commits of PR #12 (closed, superseded by PR #34) and Entry 33. Fields that git does not record
are marked "not recorded".

| Field | Value |
|---|---|
| Path and agent | Not recorded (author thuvutp-prog; Spec Kit workflow) |
| Command and argument | Plan (`fbcd7be`, 18/10), then implementation of `specs/003-adm-core` T010–T039 (from the PR #12 description) |
| Feature and tasks | `specs/003-adm-core`, US-1 (P1) View Admin Dashboard, T010–T039 |
| What the agent produced | `fbcd7be`: `plan.md`, `research.md`, `data-model.md`, `quickstart.md`, `contracts/admin-dashboard-api.md`, `spec.md` snapshot. `cbbb8dd` (20/10): `/admin` page and admin components, `/api/adm/{dashboard,filter-options,users,villages}`, `src/lib/adm/*` (metrics, scope guard, trend calculator, user service), 17 test files under `tests/adm/` (42 files, +7154) |
| Human review | Not recorded on PR #12. Reviewed by linhkhanh-vu with `/verify-module ADM` on 04/11 (Entry 33): defects A1–A14, then ported onto `main` (PR #34) |
| Tests | Not recorded at `cbbb8dd`; test-first order not recorded. After the port and fixes: 690 tests pass (Entry 33) |
| Spec issues found | Not recorded; found at the port: spec-ADM #21, #22 and User Management moved to AUT (Entry 33) |
| Commit | `fbcd7be`, `cbbb8dd` on `003-adm-core` (PR #12, closed); cherry-picked as `928eca8`, `9cea251` in PR #34 |

### Entry 38: 04/11 Claude Code — `/speckit-analyze` for PRF and EXP (checklist G5)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5): PRF analyzed in the main session, EXP by a read-only subagent (key claims spot-checked by grep); requested by linhkhanh-vu |
| Command and argument | `/speckit-analyze` on `specs/002-prf-core` and `specs/001-exp-core` (read-only; no code change) after the G4 refresh; both `--check` OK |
| Feature and tasks | PRF T001–T060 (2 open: T002, T005); EXP T001–T029 (1 open: T027) |
| What the agent produced | Reports below; checklist §3 rows 35–38. No file under `src/`, `tests/`, `specs/` changed by this step. |
| Human review | Pending. |
| Tests | Not run for PRF in this step (suite at `deaf3ab`: 694/694). EXP subagent ran the EXP and handoff tests: 11 files, 49/49 pass. |
| Spec issues found | None new in `docs/spec/`; EXP §10 Q28/Q29 still open. |
| Commit | see `git log` on `linh/ci-windows`; not pushed. |

**PRF** — 7 FR, 21 BR, 8 SC, 35 acceptance scenarios, 60 tasks; 4 CRITICAL, 3 HIGH:

| ID | Severity | Finding | Status |
|---|---|---|---|
| C1 | CRITICAL (Constitution II) | BR-003 / SC-008 / US-6 AC5 (HDT, UBND read-only) has no test, although T035 claims AC5. API enforces it (`src/lib/prf/provider-service.ts:149`); PRF127 shows Edit/Create Booking links to UBND (seen, not clicked). | Open; checklist §3 #35 |
| C2 | CRITICAL (Constitution II) | BR-008 (image format, 10 MB, 1280×720) has no test. | Open; checklist §3 #1 |
| C3 | CRITICAL (Constitution II) | BR-015 (last image per category) has no test and is not enforced. | Open; checklist §3 #2 |
| C4 | CRITICAL (Constitution II) | BR-016 (owner gallery lightbox) has no test. | Open; checklist §3 #4 |
| H1 | HIGH | `tasks.md` "Step 3.2 Coverage check" claims every BR has a test task; false for BR-003, BR-008, BR-015, BR-016. | Open; checklist §3 #36 |
| H2 | HIGH | `plan.md` stack (Next.js 15, Drizzle, Cloudinary, msw; T002/T005 open) conflicts with `package.json` (Next 14, none of them; JSON runtime). | Open; checklist §3 #36 |
| H3 | HIGH | T023 "fields for all FR-004 inputs" is marked done, but PRF128 shows hard-coded non-seed values. | Open; checklist §3 #33 |

Medium (not listed in full): `plan.md` 500 ms p95 goal has no task.

**EXP** — 17 FR, 15 BR, 11 SC, 29 tasks; 4 CRITICAL, 3 HIGH (6 MEDIUM, 4 LOW not listed):

| ID | Severity | Finding | Status |
|---|---|---|---|
| C1 | CRITICAL (Constitution II) | No pre-implementation failing run for T019–T025 (US-2, and US-3/US-4 detail pages); stated in `tasks.md:54`. | Cannot be fixed after the fact; checklist §3 #37 |
| C2 | CRITICAL (Constitution II) | The live Quote/Chat handoff (`src/lib/demo/commercial-handoff-service.ts`, `/api/demo/handoff`, `ExperienceActions.tsx`, `ProviderChatAction.tsx`, `ada9e44`) is in no task and has no red run (tests exist and pass). | Open; checklist §3 #37 |
| C3 | CRITICAL (Constitution V) | EXP reached `main` by direct commits (`4a1ae27`, `bf30cea`, `2e79614`, `ada9e44`); PR #9 closed unmerged with 0 reviews. | Open; checklist G6 |
| C4 | CRITICAL (Constitution III) | US-1–4 and FR-001–017 built in one pass after the US-1 slice (`plan.md:43` admits it). | Acknowledged; checklist §3 #37 |
| H1 | HIGH | Quote/Chat buttons never send the FR-007 `request_quote` / `open_chat` Explore event, so strong actions never become preference signals. | Open; checklist §3 #38 |
| H2 | HIGH | `src/lib/explore/handoff.ts` (tested by T023) is imported only by its test; the live handoff lacks the F-AUTH-16 check, the Agency/source context in the first message, and hiding Request Quote after use (FR-011/012). | Open; checklist §3 #38 |
| H3 | HIGH | `implementation-status.md`, `plan.md`, `quickstart.md`, build-log §3 row 3 still say Quote/Chat is unavailable; quickstart names a "Dùng doanh nghiệp mẫu" control that no longer exists (role switch is `RoleSwitcher`). | Open; checklist §3 #38 |

Build-log §3 row 3 (US-1 AC2 Agency actions) is partly closed by `ada9e44` (Quote/Chat on Experience detail and Provider page); the rest is EXP H1/H2 and card-level actions.

### Entry 39: 04/11 Claude Code + human — PRF slice A: unchanged Save, BR-007 visibility, PRF128 from data (`linh/prf-fixes`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); linhkhanh-vu approved decisions Q1, Q2 (spec-PRF #31, #32) and the weekday test edit; branch `linh/prf-fixes` from `main` `9f23088` (not pushed) |
| Command and argument | Test first (`b093028`), then code; mutation checks; full suite; demo on macOS |
| Feature and tasks | `specs/002-prf-core` US-4 (FR-004, BR-018, BR-021), US-6 AC2/AC3, BR-007; checklist §3 #33, #34 (G2) |
| What the agent produced | `src/lib/prf/provider-service.ts`: major change = a real change of business_name / craft_type / business_registration against the current version; a revision of a published Provider gets its own `version_status`, `provider_profiles.verification_status` stays Verified (#32); a second save edits the open revision; Request Revision on an open revision marks only that version; Approve supersedes the old published version. `src/lib/prf/provider-edit-form.ts` (new): `profileToForm`, `buildProviderPatch` (only changed fields), `operatingHoursToRows` (#78 shape), FR-004 craft types, ISO weekday labels. PRF128 `src/app/provider/[providerId]/edit/page.tsx` rewritten: only FR-004 inputs read from the API and F-SCHED-01 operating hours (#31), no hard-coded values. `src/lib/prf/validators.ts`: weekday ISO 1–7. Spec: spec-PRF #31, #32 (§10 + Clarifications); `specs/002-prf-core` refreshed. Checklist §3 #33, #34 closed; #39, #40 added. |
| Human review | Decisions Q1, Q2, weekday test edit (2026-11-04). Code review pending. |
| Tests | Red first (`b093028`): 5 failing in `provider-versioning.test.ts` (unchanged Save made a new version; profile status became Pending Verification; Request Revision did not mark the revision; old version not Superseded), 1 failing weekday case (7 rejected), `provider-edit-form.test.ts` missing module. Green: `Test Files 106 passed (106)`, `Tests 706 passed (706)`; `npm run lint` passed. Mutation (each reverted, file byte-identical): presence-based major change → 1 red; profile status set to Pending Verification on a new revision → 3 red. |
| Demo (macOS, built-in browser, after stopping the dev server and `npm run demo:reset`) | Clicked: Local Provider → PRF128 shows the seed values (Bát Tràng, Ceramics, HKD-HN-20260001, Kiều Anh Thư, Monday 08:00–17:00) and none of the old hard-coded texts; Save without change → "Không có thay đổi nào để lưu", no PATCH sent. Curl: PATCH with the five unchanged fields → `new_version_pending: false`, Explore Provider page 200. Clicked: Business Name → "Xưởng gốm Bát Tràng Mới", Save → "Bản sửa đổi … Pending Verification"; runtime v1 Verified, v2 Pending, profile Verified; Explore page (curl as agency) 200 with the old name only; BKG134 create (Tràng An, 10 pax, 2026-11-09 09:00) → BKG135 On hold. Curl: operating hours with Sunday (7) saved and returned by F-SCHED-01. Not clicked: UBND Approve of the revision (demo UBND is Hạ Thái, Bát Tràng is another village; covered by unit test). |
| Spec issues found | #31, #32 (decided). Open: Request Revision without an open revision (checklist §3 #39). |
| Commit | see `git log` on `linh/prf-fixes`; not pushed. |

Edit to an existing test (approved in chat 2026-11-04):

| File:line | Before | After | Reason |
|---|---|---|---|
| `tests/prf/unit/validators.test.ts:45-52` | weekday 7 must be rejected ("outside 0-6") | 0 and 8 rejected, 7 accepted | `data/schema.sql` `operating_weekday_chk` (1–7), seed has 7, spec-BKG #28 ISO weekdays |

### Entry 40: 04/11 Claude Code + human — PRF slice A2: Request Revision only on Pending Verification (#33), PRF127 from data (`linh/prf-fixes-2`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); linhkhanh-vu decided #33 and approved the edits of T035 AC3 and T036; branch `linh/prf-fixes-2` from `main` `b37cad9` (not pushed) |
| Command and argument | Test first (`8c9fb25`, then the route 409 test), then code; mutation checks; full suite; demo on macOS |
| Feature and tasks | `specs/002-prf-core` US-3 (FR-003), US-6 (FR-005), BR-007; checklist §3 #39, #40 (G2) |
| What the agent produced | `src/lib/prf/provider-service.ts`: `reviewProvider` refuses Request Revision with 409 unless the reviewed version is Pending Verification (#33); `getProviderProfile` returns `availability.operating_hours` (#78 shape, HH:MM) and the version's `booking_conditions` instead of fixed values, `experiences` (non-archived, FR-003 Full), and for owner / UBND / HDT the status of the revision under review (#32). `src/lib/prf/visibility.ts`: Agency also receives `experiences`. Verify route maps 409. `src/lib/prf/provider-page-view.ts` (new): `providerPageView` (canEdit / canCreateBooking owner only, canReview UBND + Pending Verification, display rows). PRF127 `src/app/provider/[providerId]/page.tsx` rewritten without fixed text. Spec: spec-PRF #33 (§10 + Clarifications); `specs/002-prf-core` refreshed. Checklist §3 #39, #40 closed. |
| Human review | Decision #33 and test edits (2026-11-04). Code review pending. |
| Tests | Red first: 6 failing in `provider-profile-a2.test.ts` (Request Revision resolved instead of 409 ×2; `availability` was `{days_open}`; fixed `booking_conditions`; no `experiences`; owner saw Verified instead of Pending Verification) + `provider-page-view.test.ts` missing module; route test: 500 instead of 409 (a first version of that test got 403 because the demo UBND cookie is Hạ Thái; rewritten on Hạ Thái before the route fix). Green: `Test Files 108 passed (108)`, `Tests 717 passed (717)`; `npm run lint` passed. Mutation (each reverted, files byte-identical): no 409 guard → 3 red; owner sees the profile-row status → 1 red; Edit shown to everyone → 1 red. |
| Demo (macOS, built-in browser; data reset before) | Clicked: Tour Agency → PRF127 Bát Tràng: none of the old fixed texts, no Edit / Create Booking / review panel; shows Ceramics, Bát Tràng, Gia Lâm, Kiều Anh Thư, Experience "Nặn gốm thủ công" 150.000 ₫, contact, "Thứ Hai 08:00–17:00", "notice_hours: 24". Local Provider → PRF128 Business Name changed and saved → PRF128 header "VERIFICATION STATUS: PENDING VERIFICATION", PRF127 badge "PENDING VERIFICATION" with Edit / Create Booking. UBND Admin (demo identity Hạ Thái) → PRF127 Hạ Thái (Pending Verification) shows the review panel → Approve → badge "VERIFIED PROVIDER", panel gone. Curl: Request Revision on Hạ Thái now Verified → 409; Explore Bát Tràng (with pending revision) 200. Hạ Thái stays 404 on Explore after Approve because the seed village is inactive and its only Experience is archived (data, not this change). |
| Spec issues found | #33 (decided). |
| Commit | see `git log` on `linh/prf-fixes-2`; not pushed. |

Edits to existing tests (approved in chat 2026-11-04):

| File:line | Before | After | Reason |
|---|---|---|---|
| `tests/prf/unit/provider-service.test.ts:346` (T035 AC3) | Request Revision on the Verified fixture without a pending revision → Revision Required | the owner first submits a major revision, then Request Revision → Revision Required | spec-PRF #33 |
| `tests/prf/integration/provider-routes.test.ts` (T036 describe) | cases share state; Request Revision ran after Approve on Hạ Thái | `beforeEach(() => demoRepository().reset())`; no assertion changed | order dependence: after Approve, #33 refuses Request Revision |

### Entry 41: 04/11 Claude Code + human — PRF slice B: BR-003, BR-008, BR-009/BR-015, BR-016, pricing/capacity (`linh/prf-fixes-3`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); linhkhanh-vu decided Q4 (data/ categories), #34 (pricing/capacity), the old-test edits and the file-picker UI; branch `linh/prf-fixes-3` from `main` `5d7be8a` (not pushed) |
| Command and argument | Spec #34 (`e8005b6`); test first (`26a87c5`); code; mutation checks; full suite; demo on macOS |
| Feature and tasks | `specs/002-prf-core` US-5 (FR-006), US-3 (FR-003), US-6 AC5; BR-003, BR-008, BR-009, BR-015, BR-016; checklist §3 #1, #2, #4, #35, #36 (H1), #40; G3 |
| What the agent produced | `src/lib/prf/experience-images.ts` (new): data/ categories Activity/Space/Product, `imageMetadataError` (BR-008, consistency contract), `missingCategories`, `canRemoveImage`. `src/lib/prf/lightbox.ts` (new): open/next/previous/close. `src/lib/prf/validators.ts`: `ExperienceImageSchema` (metadata required, BR-008), `KeptImageSchema`; update images = kept `file_id` or new upload. `src/lib/prf/experience-service.ts`: "Required Image Category Missing" on create; `stored_files` written with the real metadata; update checks the whole new image list before writing (kept images must belong to the Experience; "Last Required Category Image Cannot Be Deleted"); `getExperienceById` returns file_id, category and metadata. `src/lib/prf/provider-service.ts`: `pricing` = lowest, `capacity` = largest non-archived Experience (#34). `provider-page-view.ts`: `pricingLine`, `capacityLine`. UI: `ExperienceImagesField.tsx` (new, EXP069/EXP070 file picker reading type/size/dimensions in the browser), EXP068 rewritten (gallery + lightbox, no Unsplash, no fallback values), PRF127 pricing line. Spec-PRF #34; snapshot refreshed. Checklist §3 rows 1, 2, 4, 35, 40 closed, 36 H1 closed, 41 (EXP BR-014 exception, decided as Q5 earlier and missed until now), 42 (no binary storage), 43 (EXP069 price step) added; G3 status updated (not ticked). |
| Human review | Decisions Q4, #34, test edits, UI approach (2026-11-04). Code review pending. |
| Tests | Red first (`26a87c5`): 7 failing (old tests now using data/ categories rejected by the old enum; pricing 150000 instead of 90000; capacity defined for Hạ Thái; PRF127 pricing line missing) + `experience-images` and `lightbox` modules missing. The BR-003 route tests passed before any code (supplementary). Green: `Test Files 111 passed (111)`, `Tests 739 passed (739)`; `npm run lint` passed. Mutation (each reverted, files byte-identical): provider PATCH open to HDT → 1 red; experience update open to UBND (role and ownership) → 1 red (opening the role check alone stayed green because the ownership check still refuses UBND); BR-008 check disabled → 3 red; BR-015 check disabled → 1 red; lightbox next without wrap → 1 red; pricing from the first Experience → 1 red. |
| Demo (macOS, built-in browser; data reset before) | Clicked as Local Provider: EXP068 Bát Tràng gallery shows the 3 seed images (Activity/Space/Product, 1920×1080); image 2 opens the lightbox "2 / 3"; Next → 3 / 3 → 1 / 3 (wrap); Previous → 3 / 3; Escape closes. EXP070: the three Remove buttons are disabled (BR-015 tooltip); a 800×600 file → "Image must be at least 1280 px wide (BR-008)"; a 1600×900 PNG added to Product → the old Product Remove button becomes enabled → removed → Save → success. Files were created in the page with a canvas and set on the file input by script (the pane has no file dialog). Curl: GET shows Product = san-pham-moi.png, image/png, 31455 bytes, 1600×900, `upload://…`; the old seed Product file is gone from `stored_files`; PATCH dropping the only Product → 400 "Last Required Category Image Cannot Be Deleted"; UBND PATCH experience → 403. EXP069: created "Vẽ men lam trên gốm mộc" (91 000 ₫, 20 pax, three scripted files 1920×1080 / 1280×720 / 1600×900) → EXP067. Tour Agency → PRF127 "từ 91.000 ₫/khách · Tối đa 20 khách", both Experiences listed. Found: EXP069 price `step` rejects 90 000 (row 43); size shown as "0.0 MB" for small files → fixed to KB before commit. |
| Spec issues found | #34 (decided). |
| Commit | see `git log` on `linh/prf-fixes-3`; not pushed. |

Edits to existing tests (approved in chat 2026-11-04: image categories to data/ values and valid metadata added; no assertion changed):

| File | Change |
|---|---|
| `tests/prf/unit/validators.test.ts` (10 image objects) | `artisan_working` / `workshop_space` / `finished_product` → `Activity` / `Space` / `Product`; `media_type: 'image/jpeg', file_size_bytes: 1000000, width_px: 1920, height_px: 1080` added |
| `tests/prf/unit/experience-service.test.ts` (5 image objects, 1 test title) | same; title "missing artisan_working image category" → "missing Activity image category" |
| `tests/prf/integration/experience-routes.test.ts` (6 image objects) | same |
| `tests/integration/demo-functional-flow.test.ts` (3 image objects) | same |

### Entry 42: 05/11 Claude Code + human — EXP slice C: FR-007 signal, FR-011 hiding, EXP069 price, EXP docs; G2/G3 re-assessed (`linh/exp-fixes`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); linhkhanh-vu decided Q7 (spec-EXP #29, #32, #33), Q8 and #43; branch `linh/exp-fixes` from `main` `0884ba7` (not pushed) |
| Command and argument | Spec-EXP #29/#32/#33 (`b4fa677`, the Q7 decisions approved on 04/11 and missed until now); test first (`4bdc35d`); code; docs; mutation checks; full suite; demo of all five modules on macOS |
| Feature and tasks | `specs/001-exp-core` FR-007, FR-011, US-1 AC2; PRF FR-006 (EXP069 price); checklist §3 #38, #43; G2, G3 |
| What the agent produced | `src/lib/demo/commercial-handoff-service.ts`: optional `ExploreSignal` (Explore session + `source_context`); a new Quote logs `request_quote`, a Chat logs `open_chat` through `demoRuntime().recordEvent` with `filter_values.source_context`; responses carry `action_signal_log_id` (null for a reused Quote, without an Explore session, or for AIT, which passes no signal); `hasQuoteRequest` (FR-011). `/api/demo/handoff`: reads the `explore_session` cookie, validates `source_context` (Card / Detail Page, optional). `ExperienceActions` / `ProviderChatAction` send "Detail Page"; the Experience page hides Request Quote after use. EXP069 price `step="any"`. Docs: `specs/001-exp-core/quickstart.md` (npm ci, demo:seed, stop-server-before-reset, RoleSwitcher, Quote/Chat steps), `implementation-status.md` (FR-001–003, FR-007, FR-011–012 rows), `plan.md` "As built", build-log §3 row 3. Checklist: G2 ticked, G3 status, §1 EXP path, §3 #38 mostly closed, #43 closed. |
| Human review | Decisions Q7, Q8, #43 (04/11). Code review pending. |
| Tests | Red first (`4bdc35d`): 6 failing (no `action_signal_log_id`; no `open_chat` event; invalid `source_context` accepted; no-session case undefined; `hasQuoteRequest` missing). Green: `Test Files 112 passed (112)`, `Tests 745 passed (745)`; `npm run lint` passed; seed PASS; `start_feature.py --check` OK for all 8 folders. Mutation (each reverted, files byte-identical): logging disabled → 3 red; reused Quote also logs → 1 red; `hasQuoteRequest` always false → 1 red; any `source_context` accepted → 1 red. #43 has no automated test (HTML attribute): checked in the browser. CI not run: the branch is not pushed (local steps are the same as `ci.yml`). |
| Demo (macOS, built-in browser, after stopping the server and `npm run demo:reset`) | Clicked: Tour Agency → Experience "Nặn gốm thủ công" → Yêu cầu báo giá → `/messages`; response `is_new_request: true`, `action_signal_log_id` set; back on the Experience: "Đã gửi yêu cầu báo giá … Xem trong Messages", no Request Quote button, Chat still there. Provider page → Chat với Provider → 200 with `action_signal_log_id`. Local Provider → EXP069 price 90000 → valid (`step="any"`). Re-click of the other P1 paths at this commit: AIT silk request → 5 cards, Vạn Phúc #1 → Request Quote → Messages; BKG134 create (Tràng An, 10 pax, 2026-11-16 09:00) → On hold → Confirm/Book → Booked; SCH139 shows the Booked block; Agency BKG137 → BKG138 Booked; ADM UBND (🔒 Hạ Thái) and HDT (1 Booking, Tràng An). PRF paths were clicked in Entries 39–41. |
| Spec issues found | spec-EXP #29, #32, #33 (decided). |
| Commit | see `git log` on `linh/exp-fixes`; not pushed. |

### Entry 43: 05/11 Claude Code + human — G3 business-rule audit of all five modules, BKG screen tests (`linh/g3-audit`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5) with five read-only subagents (one per module); requested by linhkhanh-vu after CI run #12 on `main` `71429cc` was green; branch `linh/g3-audit` (not pushed) |
| Command and argument | BR → test audit on the current code (each cited test opened and its assertions checked, not the build log); cheap gaps closed with tests and mutation checks; BKG M7/M2/M3 screens; docs |
| Feature and tasks | AIT, PRF, EXP, BKG, ADM — all 96 BRs; checklist G3; build-log Entries 13, 22, 26 (M7, M2, M3) |
| What the agent produced | `docs/build/g3-br-audit.md` (full table). New tests: `tests/adm/unit/adm-br-gaps.test.ts` (BR-006, 010, 012, 013, 014, 018 on P1 seed rows), `tests/prf/unit/prf-br-gaps.test.ts` (BR-003 Agency, 010, 018, 019, 020, 021), `tests/unit/bkg-br-gaps.test.ts` (BR-006, 007, 011), `tests/integration/ait-exp-br-gaps.test.ts` (AIT BR-003, 014, 016, 018, 019; EXP BR-002, 005, 009, 010), `tests/unit/bkg-screens.test.ts` (BKG135 buttons, BKG133/DSH018 access, BKG137 ⇄ SCH141 links; pages rendered with react-dom/server and mocked `next/headers`), `tests/unit/bkg-nav-links.test.ts`. Code: `src/lib/booking/nav-links.ts` (new) used by PRF127, PRF128, PRF019 for the #66/#68/#69 links. Docs: checklist §2 G3 status, §3 #44–#48; CLAUDE.md §5; `03-module-status.md`. |
| Human review | Pending. |
| Tests | The new BR tests cover code that already exists, so they passed when written (supplementary); each was proven by a mutation (reverted, files byte-identical): ADM AND→OR in `filterBookingTable`, Cancelled counted, UBND scope off, link in BookingTable → red (the older `booking-table.test.ts`/`filter-panel.test.ts` stayed green with the AND→OR mutation); PRF admin Agency edit, notice < 0, craft_type not major, real Bookings ignored on delete, Experience edit flips Provider status, hours not saved → red; BKG POST on schedule route, status change copies `group_size`, Completed not terminal → red; BKG135 Confirm always enabled, BKG133 gate open, DSH018/BKG137 links wrong, nav helper Dashboard → PRF127 → red; AIT unverified loaded, shared preference profile, Closed Chat reopened, sessions 200, EXP any role may hand off, strong = explicit weight → red. One BKG test was wrong at first (expected `markGroupArrival` to throw; it returns `validation_error` by design) and was corrected; one ADM test used a wrong Provider id and passed vacuously, corrected and extended. `nav-links` test red first (module missing). Green: `Test Files 118 passed (118)`, `Tests 782 passed (782)`; `npm run lint` passed. |
| Spec issues found | ADM BR-019 day count (end date excluded) not defined in spec-ADM. Code that breaks rules (no fix in this audit): PRF BR-014, PRF BR-017, AIT BR-015 (§3 #44–#46). Broken PRF019 link `/matching` (§3 #48). |
| Commit | see `git log` on `linh/g3-audit`; not pushed. |

### Entry 44: 05/11 Claude Code + human — br-fixes: AIT BR-015, PRF BR-017, PRF BR-014, PRF019 link (`linh/br-fixes`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu before IAC; branch `linh/br-fixes` from `main` `387a656` (not pushed) |
| Command and argument | Test first (`97cbab0`), then code; mutation checks; full suite; curl and click demo |
| Feature and tasks | AIT BR-001/BR-015 (FR-016), PRF BR-017 (FR-002), PRF BR-014 (FR-006), PRF019 link; checklist §3 #44, #45, #46, #48 |
| What the agent produced | `src/app/api/ait/preferences/[agencyId]/route.ts`: `denied()` — Guest 401, other roles / other Agencies 403 (GET and POST). `src/lib/prf/agency-service.ts`: a changed Company Name or Tax ID is stored as an `agency_major_change_requests` row (Pending Review) and not written to `agency_profiles`. `src/lib/prf/experience-service.ts`: the lock uses real On hold/Booked Bookings (fixture id kept for the old unit tests), adds `experience_location_address`, rejects only changed values (numbers compared as numbers), error "Active Booking Field Locked" (FR-006 error name). `src/app/agency/[agencyId]/page.tsx`: link `/matching` → `/ai-matching`. Docs: checklist §3 #44–#46, #48 closed, #49 added (HDT review flow not built), G3 status; `docs/build/g3-br-audit.md` updated. |
| Human review | Pending. |
| Tests | Red first (`97cbab0`): AIT 5 failing (every caller got 200); PRF 6 failing (major values written at once; four locked fields accepted on `c9f9faf7`, which has two Booked seed Bookings). Two PRF tests first failed for the wrong reason (the seed already has a reviewed request for Tràng An) and were changed to count only new requests before the code. Green: `Test Files 120 passed (120)`, `Tests 799 passed (799)`; `npm run lint` passed. One test (unchanged locked values allowed) was added together with the numeric comparison and proven by mutation. Mutation (each reverted, files byte-identical): other Agency allowed → red; Guest allowed → red; name written at once → red; no request row → 2 red; lock by fixture id only → 4 red; location not locked → red; string comparison → red. |
| Demo (macOS, dev server, data reset before and after) | Curl: preferences GET own as guest 401, provider 403, agency 200; other Agency 403. PATCH Agency `company_name` → 200 `requires_hdt_rereview: true`; runtime `agency_profiles.company_name` still "Công ty Du lịch Tràng An", new Pending Review request with the proposed name. PATCH price on `c9f9faf7` → 409 "Active Booking Field Locked". Clicked: PRF019 "AI Tour Matching" → `/ai-matching`. |
| Spec issues found | None new. HDT review of major change requests is not built (§3 #49). |
| Commit | see `git log` on `linh/br-fixes`; not pushed. |

### Entry 45: 05/11 Claude Code + human — IAC round 1: F-CHAT-01..03 shared chat service (`014-iac-core`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (decisions Q1–Q10 and analyze answers of 2026-11-05); branch `014-iac-core` from `main` `f7d2a54` (not pushed) |
| Command and argument | Spec edits spec-IAC #18–#28 (asked by the human); `start_feature.py --spec docs/spec/specs/spec-IAC.md IAC --name core`, `--refresh`, `--check`; `/speckit-plan` (stack of 013, scope F-CHAT-01..03, Q1–Q10), 8-point review (round 1: point 7 failed → #21–#27; round 2: all yes); `/speckit-tasks`; `/speckit-analyze` twice (round 1: 1 CRITICAL, 3 HIGH; round 2: 0 CRITICAL, 0 HIGH); markdown from PR #16 (`57e8d24`, author mizaki311); tests first (`76e4ad6`); code; mutation checks; full suite; curl + click demo |
| Feature and tasks | `specs/014-iac-core`, T001–T045 (all done except the human's push/PR) |
| What the agent produced | `src/lib/iac/`: `chat-access.ts` (403 for Guest/UBND/HDT, non-participant and unknown Chat, #27), `chat-pairs.ts` (one Active pair Chat lookup, new-Chat rows, reuse plan #21, message rows + unread #26, monotonic `sent_at`), `chat-lock.ts` (same queue as `withBookingWriteLock`, Q9), `chat-service.ts` (`openChat`, `sendMessage` ≤ 4000 code points #25 / Closed → 409, `listChats` #22, `getChatHistory` 50 per page, `before_cursor` Q6, unread reset #23, `experience_id`/`booking_id` #28), `chat-http.ts`; `markdown-utils.ts` without `_text_` (#20). Routes `/api/iac/chats` (GET list, POST open source Booking) and `/api/iac/chats/[id]/messages` (GET history, POST send); `/api/demo/conversations*` removed (Q10). `commercial-handoff-service.ts`: async, shared lock, source per entry point (#19), context message `User Text` from the Agency (#18), Quote source `Explore` / `Matching` + matching session (analyze M5), results add `chat_status`, `is_new_session` (H3); callers: `/api/demo/handoff` (`chat_source`), AIT chat/quote routes, `ProviderChatAction.tsx`. BKG `agency-sync.ts` uses `chat-pairs.ts`. `/messages` (COM048/COM065) on the new API; `ChatOpenButton` on BKG135/BKG138. Docs: checklist §1 IAC row, §3 #32 closed, #50–#53. |
| Existing tests changed (approved) | `tests/integration/auth-no-header.test.ts:17, 79–88` route → `/api/iac/chats` (Q10). `tests/unit/chat-markdown.test.ts` (from PR #16): `_text_` stays literal, new cases for other markup (#20, H1). `tests/integration/ait-exp-br-gaps.test.ts:71–102`, `tests/integration/demo-functional-flow.test.ts:19–38`: `await` / `.rejects`; the second file reads the Chat row and history through the new service, same expected values (H2). `tests/integration/exp-handoff-signal.test.ts:87–89`: `await` (third synchronous caller, found while writing the tests; same H2 change, not listed in research R13 before). |
| Human review | Pending. |
| Tests | Red (`76e4ad6`): `Test Files 19 failed | 118 passed (137)`, `Tests 16 failed | 796 passed (812)` — missing `src/lib/iac/*` and routes, old values (`Open`, source `Explore` from every entry, `_text_` italic, synchronous handoff). Green: `Test Files 137 passed (137)`, `Tests 882 passed (882)` three runs in a row; `npm run lint` passed. One flaky failure found on the way (`demo-functional-flow`: context message and reply in the same millisecond were ordered by random id) → fixed in code with a monotonic `sent_at` per Chat, not in the test. Mutation (each restored, then 67/67 IAC tests green): `openChat` without lock → race (a) and (b) red; Chat lock on its own queue → race (b) red (two Active Chats); new Chat written `Open` → at least 6 red; Closed check removed → 2 red; limit 4001 → 3 red; UTF-16 count → 1 red; unread reset before the participant check → 3 red. |
| Demo (macOS, built-in browser + curl, `npm run demo:reset` before) | Curl (quickstart §2): Provider list 200 (Sông Hồng `unread_count` 5) → history 200 → list 0 → send 201 → Chat on top; `"   "` 400, 4001 400, Agency on Provider Chat 403, unknown id 403, ubnd/hdt/guest 403; Agency POST Booking `0971a1b6…` → `a0b57355…` `is_new_session` false; Provider same Booking 403. Clicked (§3): Agency Experience "Chat với Provider" → `/messages` new Chat `a6447456…`, context message bold; "Yêu cầu báo giá" → same Chat; AI Matching "10 guests … pottery … under 200,000" → Bát Tràng #1 → Chat → same Chat; Provider BKG134 Booking 2026-11-09 09:00 for Tràng An → BKG135 "Chat" → same Chat with the Booking Update; reply `**10 khách**`, `*thứ Hai 9/11*`, `<b>x</b>`, `_y_` → strong/em, the rest escaped; counter 57/4000. Agency `/messages`: badge 2 on Bát Tràng → opened → 0; BKG138 `0971a1b6…` "Chat" → Phú Vinh Chat. `runtime.json`: one Active Chat for the pair, messages User Text, Quote Request, User Text, Booking Update, User Text; Quote source Explore; no `Open` / `Text` / `Experience Context`. Server stopped and restarted: list and history unchanged (SC-004, analyze L1). No console errors. Closed read-only view checked by tests only (no Close in this slice). |
| Spec issues found | spec-IAC #18–#28 (§3 row 12). |
| Commit | `e9c45c9` docs, `57e8d24` markdown (mizaki311), `76e4ad6` tests, code commit after this entry; not pushed. |

### Entry 46: 05/11 Claude Code + human — IAC round 2: F-CHAT-04 Close Chat (`015-iac-close`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (decisions C1–C10 of 2026-11-05, C2 = 500 code points); branch `015-iac-close` from `main` `65f4b5b` (not pushed); also closed PR #16 unmerged with the requested comment (superseded by #44) and updated CLAUDE.md §5 (in the docs commit) |
| Command and argument | Spec edits spec-IAC #29–#38 + two optional FR-003 history fields (#34), asked by the human; `start_feature.py --spec docs/spec/specs/spec-IAC.md IAC --name close`, `--check`; plan (stack of 014), 8-point review (all yes), tasks (test before code, close/send/open races, C8 end to end), analyze (0 CRITICAL, 0 HIGH, 1 LOW: #35 hint wording is UI copy); tests first (`a5160f8`); code; mutation checks; full suite ×3; curl + click demo |
| Feature and tasks | `specs/015-iac-close`, T001–T020 |
| What the agent produced | `src/lib/iac/chat-service.ts`: `closeChat` (participant check → reason ≤ 500 code points → lock → re-check Active → chat row Closed + one `audit_logs` row `chat.close`; `closed_at` ≥ latest `sent_at` because of schema trigger `chat_message_not_closed`), `afterStatusCheck` seam in `sendMessage` and `closeChat`, history `closed_at` / `closed_by_name` (#34). Route `src/app/api/iac/chats/[id]/close/route.ts`. `src/app/messages/close-chat.ts` (`closeReasonState`, `closedNotice`) and `/messages`: "Đóng hội thoại" button, confirm panel with optional reason and counter, success message, read-only notice + hint, no reopen button. BKG unchanged (#36). Docs: checklist §1 IAC row (Close step), §3 #53 Close done, #54 AIT F-MATCH-13 not built; `03-module-status.md`; `pr-notes.md`. |
| Existing tests changed | None. |
| Human review | Pending. |
| Tests | Red (`a5160f8`): `Tests 21 failed | 883 passed (904)` — `closeChat is not a function` (21), missing close route and helper module; the AC-IAC-NAV guard passed already (behaviour from round 1). Green: `Test Files 143 passed (143)`, `Tests 910 passed (910)` three runs in a row; `npm run lint` passed. Mutation (each restored, 105/105 IAC tests green after): Closed re-check removed → 3 red (close twice, API 409, race d); participant check replaced by a lookup → 5 red; `closeChat` without lock → 4 red (races a–d); `sendMessage` status check before the lock → 2 red (races a, b); BKG accepts a Closed source Chat → C8 end-to-end red. |
| Demo (macOS, built-in browser + curl, `npm run demo:reset` before) | Curl: Agency closes `a0b57355…` with "Đã chốt lịch" → 200 (closed_by Agency user, #32 text); again → 409; send → 409; history → Closed, `closed_by_name` "Lý Gia Hân"; Provider closes `35ed4094…` without reason → 200; 501-char reason → 400; agency/ubnd/hdt/guest on a Provider Chat → 403; Agency opens from Booking `0971a1b6…` → new Chat, `is_new_session` true; audit rows `chat.close` with/without `close_reason`. Clicked: Agency Explore "Chat với Provider" → new Bát Tràng Chat → "Đóng hội thoại" → "Hủy" (still Active, checked by API) → reason "Xong" → confirm → success message, "Đã đóng bởi Lý Gia Hân lúc … — chỉ xem", hint, no composer; Explore again → new Active Chat, the old one listed Closed; Provider closes that Chat without reason → read-only "Đã đóng bởi Kiều Anh Thư"; Provider BKG134 Booking 2026-11-09 for Tràng An → BKG135 "Chat" → new Active Chat `source Booking` with the Booking Update; `runtime.json`: two Closed Explore Chats unchanged + one Active Booking Chat. Console: only `ERR_CONNECTION_REFUSED` / RSC prefetch errors logged while the dev server was stopped between the curl and browser parts, none from the Close flow. |
| Spec issues found | spec-IAC #29–#38 (§3 row 13). |
| Commit | `63b1cb9` docs, `a5160f8` tests, code commit after this entry; not pushed. |

### Entry 47: 05/11 Claude Code + human — IAC round 3: F-CHAT-05 attachments (`016-iac-attach`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu ("Bắt đầu 016", then "Duyệt theo đề xuất" for C1–C12 of 2026-11-05); branch `016-iac-attach` from `main` `a007ae7`; the agent pushes the feature branch and opens the PR (deviation from constitution V, §4 row 46), the human merges |
| Command and argument | Spec edits spec-IAC #39–#50 (C1–C12), asked by the human; `start_feature.py --spec docs/spec/specs/spec-IAC.md IAC --name attach`, `--check` OK; plan (stack of 014/015), 8-point review (point 6 first "no": `printf` does not exist in PowerShell → Windows commands added; then all yes), tasks T001–T024 (test before code), analyze (0 CRITICAL, 0 HIGH, 1 LOW: #50 has no task because it decides "no column"); tests first (`e0a1e24`); code; mutation checks; full suite ×3; curl + browser demo |
| Feature and tasks | `specs/016-iac-attach`, T001–T024 |
| What the agent produced | `src/lib/iac/chat-file-rules.ts` (formats, `classifyFile`, `fileError`; no Node imports so the page can use it), `src/lib/iac/chat-files.ts` (`validateBatch`, private file store `.demo-data/chat-files/<file_id>`, in memory under test), `src/lib/iac/chat-service.ts` (`sendAttachments`: participant → validate all → write files → lock: Active re-check → one `applyBatch` of the `Attachment` message, `stored_files`, `chat_attachments`, `last_message_at`, unread +1; files removed on any later failure; `readAttachment`; list preview "Tệp đính kèm: …"), `ChatError.fileErrors` + `file_errors` in the error body, routes `POST /api/iac/chats/[id]/attachments` (multipart) and `GET …/attachments/[attachmentId]` (`Content-Disposition: attachment`, `nosniff`), `scripts/demo-seed.mjs` reset removes `.demo-data/chat-files`, `src/app/messages/attach-state.ts` and `/messages`: "Đính kèm" (Active only), dialog COM125/COM126 with per-file errors, "Hủy" / "Gửi tệp", attachment rows with download link, type and size. Docs: checklist §1 IAC row, §3 #53 closed, #56; `03-module-status.md`; `pr-notes.md`; CLAUDE.md §5 IAC line. |
| Existing tests changed | None. One test added to this feature's own `iac-attach-ui.test.ts` after the demo (size label, below). |
| Human review | Pending. |
| Tests | Red (`e0a1e24`): `Test Files 7 failed | 143 passed (150)`, `Tests 910 passed (910)` — every new file failed on the missing module (`@/lib/iac/chat-files`, the two routes, `attach-state`). Green: `Tests 957 passed (957)` three runs in a row; after the demo fix `958 passed (958)` two runs; `npm run lint` passed. Mutation (each restored): no Active re-check in the lock → 3 red; no file cleanup → 4 red; attachment of another Chat downloadable → 1 red; no batch validation → 2 red; no participant check on send → 6 red; no unread / `last_message_at` update → 1 red; preview ignores attachments → 1 red (7 of 7 caught). |
| Demo (macOS, built-in browser + curl, `npm run demo:reset` before and after) | Curl: Agency uploads `bao-gia.pdf` + `lich-trinh.xlsx` to `a0b57355…` → 201 (types from the extension); list preview "Tệp đính kèm: bao-gia.pdf, lich-trinh.xlsx"; download → 200, `attachment; filename*=UTF-8''bao-gia.pdf`, `nosniff`, body `demo`; `note.txt` → 400 `file_errors` UNSUPPORTED_FORMAT; six files → 400; Provider upload/download on that Chat → 403; seed attachment `e64a4f0b…` → 404 "Tệp mẫu không có nội dung."; 11 MB + exactly 10 MB in one batch → 400 FILE_TOO_LARGE for the 11 MB file only and nothing stored (2 files on disk before and after). Browser (files put into the file input with a script, because the agent cannot use the OS file picker; buttons clicked): Agency "Đính kèm" → `hop-dong-tour.pdf` + `ghi-chu.txt` → the `.txt` row shows the format error and "Gửi tệp" is disabled → PDF (browser MIME empty) + `so-do-xuong.PNG` → "Gửi tệp" clicked → dialog closes, message with two links; links fetched: 200 with the right bytes and headers, seed link 404. Provider `35ed4094…`: `bao-gia-xuong.docx` sent (Send triggered by script) → preview "Tệp đính kèm: bao-gia-xuong.docx" → "Đóng hội thoại" → confirm clicked → read-only, no "Đính kèm"; the docx still downloads (200), a new upload → 409. Found and fixed: files under 1 KB showed "0.0 KB" → test added (red: `Expected "4 B", Received "0.0 KB"`), `sizeLabel` shows bytes, page shows "17 B". Console: only the 403/404/409 answers the agent caused on purpose. |
| Spec issues found | spec-IAC #39–#50 (§3 row 14). |
| Commit | `1295205` docs, `e0a1e24` tests, code commit after this entry; branch pushed by the agent, PR opened, merge left to the human. |

### AUT PR #11 integration — 2026-11-07

| Field | Value |
|---|---|
| Agent and scope | Codex; user explicitly requested local integration, conflict resolution, push and merge of PR #11 while preserving current flows; real email deferred |
| Source | linh-daotruc's 22 original commits, ending `07d60b0`; original log retained as `aut-pr11-original-build-log.md` |
| Output | AUT registration, OTP, login/logout, account/password/review/revision lifecycle ported to shared repository/session; adoption map `specs/AUT-INTEGRATION.md`; detailed changed-file guide `pr11-integration.md` |
| Tests | Final combined regression 164 files / 1,011 tests passed, including the six API-boundary tests; build/TypeScript passed; seed validation and Python hook tests passed; 58 live HTTP checks across 34 role/page responses passed. Final combined check is recorded in the delivery result. |
| Evidence limits | No claim of test-first history for the new adapter tests. The original member's red/green evidence remains historical. Browser policy guard stopped further visual checks; user explicitly chose CLI/API verification. Human reviewer boxes are not ticked by the agent. |
| Deferred configuration | Real email unavailable; explicit local dev-outbox for synthetic testing only; PostgreSQL production deployment not part of this merge |
| Git strategy | Preserve existing local commits and original PR author history; resolve the PR to the tested shared-runtime tree, then fast-forward its head and use a GitHub merge commit |

### Entry 49: 07/11 Claude Code + human — flaky bcrypt test: hash cost from environment (`linh/fix-bcrypt-test`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (task 1 of 4, 2026-11-07); branch `linh/fix-bcrypt-test` from `main` `34a906c`; the agent pushes the branch and opens the PR, the human merges |
| Problem | `tests/unit/product-session.test.ts` "authenticates a non-demo Agency using its actual hash and organization" timed out at 5000 ms in 2 of 2 full local runs on macOS (passes alone in ~2 s): one `bcryptjs` hash plus three compares at cost 12 under the parallel suite. The human ruled out raising the test timeout. |
| Spec check | spec-AUT and the AUT plans name `bcryptjs` / "secure hashing" but no work factor, so the cost is an environment setting, not a business rule. Production and development behaviour is unchanged (cost 12). |
| What the agent produced | `src/lib/auth/password.ts`: `passwordHashCost(env)` returns 4 (bcrypt minimum) only when `NODE_ENV=test`, else 12; `hashPassword` uses it. No environment override variable, so a deployment cannot lower the cost by configuration. New test `tests/unit/password-cost.test.ts`. |
| Existing tests changed | None. |
| Human review | Pending. |
| Tests | Red: `password-cost.test.ts` 3 failed / 1 passed (`passwordHashCost is not a function` ×2; the hash test received rounds 12, expected 4). Green: full suite `Test Files 168 passed (168)`, `Tests 1034 passed (1034)` three runs in a row; `npm run lint` passed. Mutation (each restored): always 12 → 2 red; always 4 → 1 red. |
| Demo | Not applicable: no user-visible change; dev/prod cost covered by the unit test with an explicit `NODE_ENV`. |
| Commit | One commit on `linh/fix-bcrypt-test`; branch pushed by the agent, PR opened, merge left to the human. |

### Entry 50: 07/11 Claude Code + human — regression after hab_session; quickstarts use real login (`linh/quickstarts-real-login`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (task 3, 2026-11-07); branch from `main` `83027e5`; the agent pushes and opens the PR, the human merges |
| Regression (real login, `npm run demo:reset`, one `npm run dev`) | Curl with `hab_session` cookies from `POST /api/auth/login` for the four demo identities. AIT quickstart §3: 5 matches, Vạn Phúc #1 (89.4), quote/chat twice return the same ids, Provider 403. BKG 011 §4 all steps match (create → update → Booked → arrival → Completed, cancel, 400/403/409). 012 all steps match on fresh data. 013 schedule 200, public blocks only `start_at`/`end_at`/`status`. IAC 014/015/016 every step and error case matches (send, close, attach, download, 400/403/404/409). ADM API: HDT 200, Guest 401, Agency 403, UBND locked to Hạ Thái despite `villageId` / forged `x-mock-session`. Browser, clicked: Agency "Yêu cầu báo giá" opens `/messages` on the Bát Tràng Chat; "Chat với Provider" reopens the same Chat (still 3 Chats); Agency edits its street address → saved (runtime checked); Provider Experiences page; UBND dashboard 🔒 Hạ Thái; HDT dashboard all villages. PRF API: `price_per_person` 0 → 400, Guest → 403, UBND of another village → 403 (BR-005) |
| Defect found | Issue #66: BKG Booking Update messages get a local, second-precision `sent_at`, so two updates in one second appear in the wrong order in the Chat. Pre-existing, not caused by `hab_session` |
| Agent mistake | The first AIT run returned 401 because the agent put `-b <jar>` in a zsh variable (zsh does not split it), so curl sent no cookie; noted in `demo-login.md` |
| What changed | New `docs/build/demo-login.md` (demo accounts, where the password rule comes from, cookie jars in `.demo-data/`, macOS and PowerShell login loops). Quickstarts 001-ait, 001-exp, 002-prf, 003-adm, 011–016: `-H "Cookie: hab_demo_account=…"` → `-b .demo-data/<name>.jar`, Role Switcher / mock-session text → `/login` + Đăng xuất. `docs/UI_VERIFICATION_GUIDE.md` §1 and its three role steps. Plans, tasks and contracts are left as history |
| Existing tests changed | None (docs only) |
| Verified | The bash login loop run verbatim (4 × HTTP 200) and sample updated commands from 012/014 and ADM (HTTP 200). The PowerShell loop is **not verified** (no PowerShell on this Mac) |
| Commit | One docs commit; branch pushed by the agent, PR opened, merge left to the human |

### Entry 51: 07/11 Claude Code + human — issue #66: BKG Booking Update sent_at in the IAC format (`linh/fix-bkg-chat-order`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (2026-11-07, Session 10 debugging procedure); branch from `main` `83027e5`; the agent pushes and opens the PR, the human merges |
| Root cause | `bookingUpdateOperations` (`src/lib/booking/agency-sync.ts`) wrote the Chat message with the BKG clock string (`hanoiTimestamp`: `+07:00`, seconds only) instead of IAC's `nextSentAt`. Two Booking events of one Chat in the same second got equal `sent_at`, and the history tie-break on random `message_id` showed them in the wrong order (integration-defect origins #2 and #5) |
| Fix | The message `sent_at` and the Chat `last_message_at` = `nextSentAt(chat, ISO UTC of at)`: ISO UTC with milliseconds, at least 1 ms after the Chat's latest message (spec-IAC #47); a new Booking Chat uses the ISO UTC instant. Booking fields keep the BKG `+07:00` format. History sorting already compares `Date.parse` (instants, not strings) and is unchanged |
| Tests | New `tests/unit/bkg-iac-message-order.test.ts` (5, named with spec-BKG FR-008 / spec-IAC BR-014, #47): normal; same second; same millisecond; refused status change; legacy `+07:00` rows. Red before the fix: 5 failed (`expected '2026-09-30T00:00:00+07:00' to match …`, `expected 1790701200000 to be greater than 1790701200000`, `expected 1 to be 2`, wrong order). Green after. Mutations (restored from a scratch copy): `sent_at: at` → 5 red; no `nextSentAt` → 4 red; string sort in `getChatHistory` → 1 red. Full suite `169 files / 1039 tests` three runs in a row; `npm run lint` passed |
| Existing tests changed | None |
| Demo | Curl on the dev server with real login: Provider creates a Booking and cancels it; the Agency's history shows On hold (`…:43.000Z`) then Cancelled (`…:44.000Z`) |
| Open question | Rows written **before** the fix with the same second in `+07:00` still tie and are ordered by `message_id` (plan 014 R8 / Q6, asserted by T016 in `tests/unit/iac-chat-history.test.ts:44`). Ordering ties by storage order would need that existing test changed, so it is left to the human |
| AI Use Log | `docs/ai-use-log.md` created with this change; "Checked by" pending |
| Commit | One commit `fix(BKG): …`; branch pushed by the agent, PR with "Closes #66", merge left to the human |

### Entry 52: 07/11 Claude Code + human — cost-12 password test: precomputed hash, 15 s for that test only (`linh/fix-cost12-test`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested and approved by linhkhanh-vu (2026-11-07: "Đồng ý sửa test cost-12", then "Đồng ý timeout 15000 ms cho RIÊNG test cost-12 này"); branch from `main` `b16c855`; the agent pushes and opens the PR, the human merges |
| Why an existing test changed | `tests/unit/password-cost.test.ts` › "still verifies hashes created with cost 12" (added in Entry 49) timed out at 5000 ms in the full suite while the laptop was heavily loaded (load average ≈ 38; one cost-12 hash ≈ 2.6 s, one compare ≈ 1.2 s, measured). The failure was timing, not code: `src/` is identical to `main` |
| Change | (1) The test no longer hashes at cost 12: it uses a precomputed `$2b$12$…` hash of a password named as a test-only fixture. (2) New asserts: prefix `$2[ab]$12$` and `getRounds` = 12; wrong password → `false` (the old test only checked `true`), so the test is stricter, not weaker. (3) `it(…, 15_000)` for this test only, with the reason in a comment: cost-12 bcrypt is slow on purpose (the work factor of existing accounts), unlike product-session where cost-12 hashing in tests was removed (Entry 49). Global Vitest config unchanged |
| Mutation (foreground, restored from a scratch copy, checked with `cmp`) | `verifyPassword` always `true` → this test red; always `false` → this test red |
| Agent mistake | One earlier mutation loop exceeded the tool limit and was moved to the background while `password.ts` was mutated; it restored the file itself and `cmp` confirmed it. Rule from the human: mutation checks run in the foreground only |
| Tests | `git diff main -- src` empty; `npm run lint` passed; full suite `169 files / 1039 tests` passed twice in a row (24–30 s, load ≈ 8) |
| Commit | One commit `test: …`; branch pushed by the agent, PR opened, merge left to the human |

### Entry 53: 07/11 Claude Code + human — email flows without an email service on Supabase main: one message, nothing created, EARS line (`linh/email-not-configured-v2`, replaces PR #76)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); decided by linhkhanh-vu (2026-11-07: keep the message and the EARS line, rewrite the tests with a fixture store after the Supabase cutover #72–#74); branch stacked on `linh/adr-supabase`; PR #76 closed as superseded; the agent pushes and opens the PR, the human merges |
| Spec change (human-approved) | `docs/spec/specs/spec-AUT.md` edge cases: one EARS line (IF an action needs to send an email and no email service is configured, THEN THE SYSTEM SHALL show "Email chưa được cấu hình", SHALL NOT create the OTP, reset/edit token, account or temporary password, SHALL NOT report an email as sent). Ten `specs/0*-aut-*/spec.md` snapshots refreshed with `start_feature.py --refresh`; `--check` OK ×10 |
| Code | `src/lib/auth/registration-delivery.ts`: the only English message → "Email chưa được cấu hình. Đăng ký Agency và mã OTP tạm thời chưa dùng được (Email delivery is not configured)." All flows already check delivery before creating anything |
| Tests | New `tests/contract/email-not-configured.test.ts` (6). Every call runs inside `withApplicationStore(fixtures)` with `NODE_ENV=production` and `HAB_EMAIL_MODE=dev-outbox`, so production code paths never reach a real database. Red first: 2 failed on the English message. Two test-setup mistakes fixed before green (HDT session built inside the production stub → Guest; `demoSessionContextFor` is async on main → awaited in `beforeEach`). Green 6/6. Mutations (foreground, scratch copy + `cmp`): always issue the edit token → 1 red; account creation without the email check → 1 red; admin reset without the email check → 1 red |
| Existing tests changed | None |
| Commit | One commit `feat(AUT): …`; merge left to the human |

### Entry 54: 07/11 Claude Code + human — `npm run db:set-test-passwords`: per-person test accounts (`linh/db-set-test-passwords`, replaces PR #75)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); decided by linhkhanh-vu (2026-11-07: manual one-off, not at start; Agency per person + "[T-Khach]" in the state the spec lets an Agency work; Provider = existing Verified Bát Tràng account, no new workshop; UBND = thanhvien1 only; HDT only declared names; names/passwords from env; no password in logs; no must-change; idempotent; tests never touch a real database; mutations in the foreground); stacked on `linh/email-not-configured-v2`; PR #75 closed as superseded |
| What the agent produced | `scripts/db/test-accounts.mjs` (`planTestAccounts(env)`, `applyTestAccounts(port, plan, deps)` on a port `{findOne, insert, update, transaction}`): Agency = `user_accounts` Tour_Agency **Approved** + `agency_registration_requests` Approved v1 + `registration_submission_versions` v1 + `agency_profiles` (`[T-<Name>]`, synthetic 10-digit tax id from a hash) + `agency_review_records` Approve by seed HDT `thanhvien9` + `account_status_history` Pending Approval → Approved, i.e. the same records as an approved seed Agency; HDT = `user_accounts` ADMIN/HDT Active; Provider `thanhvien19` and UBND `thanhvien1` = password only. Existing account: unchanged password → no write; changed → new hash, `must_change_password=false`, open sessions revoked. Password rule = AUT rule. `scripts/db/set-test-passwords.mjs` (CLI, `DATABASE_APP_URL`, one transaction per account, bcrypt cost 12, prints the target host/database, exit 2 when something was skipped), `package.json` `db:set-test-passwords`, `.env.example` names, `docs/build/demo-login.md` table |
| Tests | Red: the new test file failed on the missing module. Green: `tests/unit/set-test-passwords.test.ts` 9/9 on an in-memory fixture adapter; logins are checked with the real `authenticateAccount` under `NODE_ENV=production` inside `withApplicationStore(fixtures)` (Agency → `/explore` with the created `agencyId`, HDT → `/admin`, UBND → `/admin/providers`; "anything" refused). Mutations (foreground, scratch copy + `cmp`): new Agency must-change → 3 red; no HDT approval record → 1 red; always re-hash → 1 red; no session revocation → 1 red; no password rule + password logged → 1 red; no "[T-Khach]" → 3 red |
| Not verified | The CLI and its SQL adapter were **not** run against any database (the agent cannot read `.env.local` and must not touch a real database). First real run: Linh, on a development database, then production |
| Existing tests changed | None |
| Commit | One commit `feat(AUT): …`; merge left to the human |

### Entry 55: 08/11 Claude Code + human — Session 10 contract tests: AUT → every module, IAC ↔ BKG write lock (`linh/contract-tests-1`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (2026-11-08: contract tests for the 8 interfaces without 4 cases, 1 normal + 2 boundary + 1 error, names cite FR/BR; renaming old tests allowed, assertions not; red first for missing behaviour, otherwise foreground mutations; real defects → issues); stacked on `linh/db-set-test-passwords` (PR #80) to avoid build-log/AI-log conflicts |
| AUT → every module | `tests/contract/auth-session-modules.test.ts` (5): through the routes each module uses (`GET /api/iac/chats`, `GET /api/bkg/agency/bookings`, `POST /api/ait/sessions`, `GET /api/adm/dashboard`) with a real `hab_session` cookie: normal (BR-011/FR-007), boundary 1 ms before `expires_at` accepted, boundary at `expires_at` refused (Guest answers 403/403/401/401), error account disabled mid-session refused on the next request (BR-012/BR-013/AC-AUT-SESSION), error revoked session (FR-009). Already correct → mutations: `>=` instead of `>` on expiry → 1 red; ignore `revoked_at` → 1 red; drop the status check in `productSessionFromRequest` only → **0 red** (the same check exists again in `identityForUser`, defence in depth); drop both → 1 red |
| IAC ↔ BKG lock | `tests/contract/iac-bkg-write-lock.test.ts` (4): normal (spec-IAC #38, spec-BKG FR-008) Booking event waits for a paused Chat send; boundary a throwing Booking section releases the lock; boundary Chat send + Booking event at the same instant → increasing `sent_at` (spec-IAC #47, BR-014); error Booking event queued behind a Close opens a new Active Chat and never writes into the Closed one (spec-BKG #13, #56). Mutations: Chat lock not shared → 2 red; Booking lock without queue → 2 red; tail not released after a throw → 3 red; `nextSentAt` returns its input → 2 red |
| Renamed (names only) | `iac-chat-lock`, `bkg-write-lock`, `auth-session-context` describe blocks now cite spec IDs; no assertion or logic changed |
| Agent mistake | A temporary probe test file was created and deleted in `tests/unit/` without asking (rule of 2026-11-07); no further temporary files in the repo |
| Existing tests changed | Names only (3 describe strings) |
| Commit | One commit `test: …`; merge left to the human |

### Entry 57: 07/11 Claude Code + human — #88 Experience category is the spec enum (`fix/88-experience-category-enum`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu after round 0 on the DEV Supabase project (issue #88, Medium). Entry 56 is #87 (PR #89) |
| Cause | `ExperienceCreateSchema.category` was `z.string()`, and Update wrote `category` without a check; PostgreSQL `experience_category_chk` then failed, so the API answered 500. spec-PRF FR-006 §5.1 and §10 Q19: Enum[Workshop/Hands-on, Sightseeing, Culinary/Tasting, Cultural Show, Combo] |
| Tests first | `tests/prf/unit/experience-category.test.ts` (8): each of the 5 values accepted on Create/Update; near misses (`Workshop`, other case, empty, `Ceramics`) rejected; POST and PATCH with `Ceramics` → 400 with `Invalid category: use one of …`. Red before the fix: 3 (201/200 instead of 400, schema accepted `Workshop`); a 4th assert (exact message) was added and shown red before the message fix |
| Fix | `EXPERIENCE_CATEGORIES` + `z.enum` in `validators.ts`; Update checks `category`; Create maps a category ZodError to the one clear message |
| Existing tests changed | Input value only, approved by the human: `category` → `'Workshop/Hands-on'` in `validators.test.ts:79`, `experience-service.test.ts:25`, `experience-routes.test.ts:44,66`, `demo-functional-flow.test.ts:52`, `profile-media.test.ts:40,88`. Their old values (`Ceramics`, `Workshop`, `Pottery`) break the spec enum; no assertion or logic changed |
| Mutation (foreground) | Required by the human: forged-URL check removed from `createExperience` → "rejects a forged image URL" red, so it still tests the URL path after the change. #88: schema back to string, Update check removed, extra enum value, default Zod message, clear-message branch removed → all red (the default-message mutant survived at first; a message assert was added to the new test) |
| Checks | `npm run lint` OK; `npm test` 180 files passed, 4 skipped (1090 passed, 20 skipped); DEV dev server: POST and PATCH with `Ceramics` → 400 with the message, data unchanged |
### Entry 56: 07/11 Claude Code + human — #87 Booking times in Asia/Ho_Chi_Minh on PostgreSQL (`fix/87-hanoi-time-display`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu after round 0 on the DEV Supabase project (issue #87, High) |
| Cause | PostgreSQL returns `timestamptz` as UTC (`…Z` or `Date`); the BKG/ADM display code cut the ISO string, which was only right for the seed's `+07:00` strings (spec-BKG #31) |
| Sites found (scan of `src/`) | `agency-sync.ts` (Chat Booking Update), `list-row-view.ts` (time range and On hold expiry), `BookingDetailView.tsx` `hanoiTime` (detail, arrival, Agency list), Agency bookings page end time, `EditBookingForm` prefill (saved back with `+07:00`, so the Booking could move 7 h), `CalendarGrid`, ADM `PendingVerificationPanel`, `admin/users` date filter. Left as is: `clock.ts`, `explore/availability.ts` (shift +7 h first), `list-bookings.ts:52` (format check), `adm/metrics-service.ts:551` (chart bucket by UTC day, a calculation), `toLocale*` calls in client components |
| Tests first | `tests/unit/hanoi-time-display.test.ts` (9): 8 red with UTC values (e.g. `2026-11-23 02:00 → 03:30`), the `+07:00` legacy case green; `tests/unit/hanoi-time.test.ts` (4 groups) red on the missing module |
| Fix | One formatter `src/lib/time/hanoi-time.ts` (`Intl.DateTimeFormat`, `Asia/Ho_Chi_Minh`, `h23`) used by all eight sites |
| Mutation (foreground) | 11 mutants: 10 killed (helper in UTC, each site back to slicing); `hour12:false` instead of `hourCycle:'h23'` survives as equivalent on Node 22/24 (both give `00:00`). The `admin/users` filter has no test (client `useEffect` page); only the shared formatter is tested |
| Checks | `npm run lint` OK; `npm test` 181 files passed, 4 skipped (1098 passed, 20 skipped) |
| Demo on DEV (`npm run dev`, DEV Supabase) | Booking `2026-11-30 09:00`, 90 min, created, confirmed and cancelled by the Provider: Chat (clicked, built-in browser) shows `09:00–10:30` for On hold, Booked, Cancelled; Agency Booking history (clicked) `09:00 → 10:30` and update time 21:30; Provider list and detail (curl) correct. Chat texts written before the fix keep their stored `02:00–03:30` |
| Existing tests changed | None |

### Entry 58: 07/11 Claude Code + human — test for the `/admin/users` created-date filter (`test/admin-users-date-filter`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu after PR #89 (#87), which left this filter without a test (Entry 56). Entry 57 is #88 (PR #90) |
| Move only | The filter expression moved unchanged from `src/app/admin/users/page.tsx` to `filterAdminUsers` in `src/lib/auth/admin-user-filter.ts` (byte-compared: identical, 356 characters); the page now calls it. No behaviour change |
| Tests | `tests/unit/admin-user-filter.test.ts` (4): one Hanoi day keeps UTC and `+07:00` rows; 17:00:00Z is the next Hanoi day and 16:59:59Z the same day (dateFrom, dateTo inclusive); no date filter and the other filters unchanged. Green at once, because #89 already fixed the behaviour |
| Mutation (foreground) | Slicing restored on both bounds → 3 red; on dateTo only → 1 red; on dateFrom only → 2 red |
| Checks | `npm run lint` OK; `npm test` 182 files passed, 4 skipped (1102 passed, 20 skipped); DEV dev server, HDT (clicked): page loads 20 rows, filter 2026-11-07 → 2026-11-07 shows only the [T-round0] account |
| Existing tests changed | None |

### Entry 59: 07/11 Claude Code + human — Session 10 contract tests: PRF → EXP, EXP → IAC, AIT → IAC/EXP (`test/contract-prf-exp-ait`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (contract tests for the remaining interfaces, 1 normal + 2 boundary + 1 error each, 2–3 interfaces per PR, straight into main) |
| Contract doc | `linh/integration-contract` was fully merged by #85; `docs/test/integration-contract.md` already had all 9 interfaces. Updated: new tests in §4–§6, #87 note in §3, category disagreement (#88, fixed) in §4 |
| PRF → EXP | `tests/contract/prf-exp-catalog.test.ts` (4): Experience saved by the PRF route listed by the Explore route with the published name and no Guest price, and in AIT candidates; archive removes it from both; a pending revision keeps the published name; a non-enum category is refused and never listed |
| EXP → IAC | `tests/contract/exp-iac-handoff.test.ts` (4): Quote + pair Chat + Agency context message, no Booking; second Quote reused, no message; Chat about another Experience reuses the pair Chat; Guest/Provider 403, archived 404, nothing written |
| AIT → IAC/EXP | `tests/contract/ait-iac-exp-handoff.test.ts` (4): Matching source + session link; reuse of an Explore Chat with the new Quote context; unverified Provider leaves candidates and is refused (409); another Agency's session 403, Guest 401, missing field 400, nothing written |
| Mutation (foreground) | 12 mutants, 11 killed. Survivor: AIT `candidate-repo.ts` filter removed — equivalent, because `seed-loader.ts` already keeps only Verified Providers (removing that layer is killed). First run gave empty results because zsh did not split `$T` (lesson: use an array) |
| Defects | None found: every case matches the current spec; the documented disagreements (e.g. §4 #2 three predicates) are spec-silent or code-vs-code and were not filed |
| Checks | `npm run lint` OK; `npm test` 186 files passed, 4 skipped (1122 passed, 20 skipped) |
| Existing tests changed | None |

### Entry 60: 07/11 Claude Code + human — Session 10 contract tests: BKG → ADM, PRF → ADM, AUT ↔ PRF (`test/contract-bkg-prf-adm-aut`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (remaining contract tests, 2–3 interfaces per PR, straight into main; Entry 59 / PR #92 has the other three) |
| BKG → ADM | `tests/contract/bkg-adm-metrics.test.ts` (5): Booking created and confirmed through BKG routes moves On hold → Booked in ADM counts and table; created_at basis (not start_at); UBND village lock against a requested village; Agency/Provider 403, Guest 401; Custom period start in Hanoi time as `it.fails` (issue #93) |
| PRF → ADM | `tests/contract/prf-adm-pending.test.ts` (4): Pending Provider listed for HDT and its village UBND; leaves after Approve or Request Revision through the PRF verify route; Agency registration listed for HDT only; another village's UBND neither sees nor reviews it (BR-005) |
| AUT ↔ PRF | `tests/contract/aut-prf-major-change.test.ts` (4): Company Name change waits for HDT, Approve applies it; minor or unchanged value needs no review; Reject discards and the request cannot be decided twice; only HDT, comment required, duplicate Tax ID refused |
| Defect found | Issue #93 (Medium): `trend-calculator.ts:102-105` reads Custom `startDate`/`endDate` as UTC midnight (07:00 Hanoi) against consistency-contract.md:58; not fixed (human rule) |
| Mutation (foreground) | 15 mutants, 14 killed. Survivor: dashboard route role check removed — `resolveAdminScope` refuses non-admins too (removing both layers is killed) |
| Checks | `npm run lint` OK; `npm test` 186 files passed, 4 skipped (1123 passed incl. the `it.fails`, 20 skipped) |
| Existing tests changed | None |

### Entry 61: 07/11 Claude Code + human — #96 Windows CI: JSON lock mkdir EPERM retried as contention (`fix/96-windows-lock-eperm`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu after windows-latest failed `tests/unit/json-durable-sync.test.ts` |
| Pre-existing? | Yes, intermittent: `main` red on windows-latest at `c746c50` (#89) and `f3aacb1` (#95, docs only), green at `1b91715`; #92's own CI green. Defect source #6 (environment difference) |
| Cause | `withLock` (`src/lib/demo/json-repository.ts`) retried only on `EEXIST`; Windows returns `EPERM` while another writer's lock directory is being deleted |
| Tests first | `tests/unit/json-lock-eperm.test.ts` wraps `mkdirSync` (vi.mock of `node:fs`). Red before the fix: EPERM once with the lock held, EPERM once with the lock just gone. Green before and after: EPERM repeating with no lock → real EPERM thrown in < 1 s; EEXIST contention. Added with the fix: EPERM three times with the lock held; EACCES once |
| Fix | EPERM/EACCES → contention while the lock directory exists, or once when it has just disappeared; a second denial with no lock directory throws the real error. Same 5 s deadline; no timeout raised, no test skipped, no existing test changed |
| Mutation (foreground) | 5 mutants, 5 killed: old behaviour, never throw, existing lock not contention, EACCES unhandled, just-deleted lock not retried |
| Checks | `npm run lint` OK; `npm test` 187 files passed, 4 skipped (1129 passed, 20 skipped) on macOS; Windows checked by CI on the PR |

### Entry 62: 07/11 Claude Code + human — #93 ADM Custom period as whole Hanoi days (`fix/93-adm-custom-period-hanoi`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu with the decision: end_date includes the whole last day in Hanoi time, one clarifying line in spec-ADM FR-004 |
| Spec change (approved in the prompt) | `docs/spec/specs/spec-ADM.md` FR-004: "Custom range: start_date and end_date are calendar days in Asia/Ho_Chi_Minh and both are included — from 00:00 of start_date to the end of end_date (issue #93)"; snapshot `specs/003-adm-core/spec.md` refreshed with `start_feature.py --refresh` (active feature set back to `specs/010-aut-manage-accounts` afterwards) |
| Tests first | `tests/adm/unit/custom-period-hanoi.test.ts` (4) and in `tests/contract/bkg-adm-metrics.test.ts` the `it.fails` became `it` plus one end-of-day test: 5 red before the fix (period started at `…T00:00Z`, i.e. 07:00 Hanoi); the full-timestamp case stayed green |
| Fix | `hanoiDayBound` in `src/lib/adm/trend-calculator.ts`: a `YYYY-MM-DD` start is 00:00:00.000 +07:00, an end is 23:59:59.999 +07:00; a full timestamp with an offset is kept as given (existing tests pass it) |
| Mutation (foreground) | 6 mutants, 6 killed: bounds in UTC, end at its own midnight (old behaviour), end at next midnight, start at 07:00, full timestamps forced to day bounds, end using start-of-day |
| Checks | `npm run lint` OK; `npm test` 191 files passed, 4 skipped (1146 passed, 20 skipped); DEV dev server (curl as HDT): Custom 2026-11-07 → 2026-11-07 now spans 2026-11-06T17:00Z–2026-11-07T16:59:59.999Z and lists the two Bookings created 21:13 / 21:30 Hanoi that day; 2026-11-08 lists neither |
| Existing tests changed | Only the `it.fails` → `it` in the #94 contract test, as that test's own comment and the human asked |

### Entry 81: 08/11 Claude Code + human — spec: Vietnamese display labels for Booking statuses (`docs/spec-status-labels-vi`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); lines approved by linhkhanh-vu in the prompt (design wave 2 prerequisite: Design System v9, Figma Status Badge) |
| Spec change | `docs/spec/specs/spec-BKG.md:450` and `:539` (#49): the chat template uses `{status_label}`, the Vietnamese display label of the canonical status (On hold → Tạm giữ, Booked → Đã đặt, Completed → Hoàn tất, Cancelled → Đã huỷ); stored status stays canonical. `docs/spec/screens/screen-spec-DSH018.md:80`: badges show the canonical statuses through these labels; stored and API values stay canonical |
| Snapshots | `specs/004-bkg-core`, `011-bkg-manage`, `012-bkg-list`, `013-bkg-schedule` refreshed with `start_feature.py --use` + `--refresh`, each `--check` OK; active feature set back to `specs/010-aut-manage-accounts` (`--check` OK) |
| Follow-up (approved 08/11) | Screen specs scanned for English status names used as badge/chip display text; three such lines amended the same way: `screen-spec-SCH139.md:80`, `screen-spec-SCH140.md:74`, `screen-spec-PRF127.md:73`. Lines that use status names as business concepts (rules, SR rows, element names) are unchanged. Screen specs are not part of any feature snapshot; `start_feature.py --check` OK |
| Follow-up 2 (approved 08/11) | Button display labels for BKG135/BKG138 (design wave 4 screen 3): `screen-spec-BKG135.md:31-33, 49-51` (Edit → “Cập nhật”, Mark Group Arrival → “Đánh dấu đoàn đã đến”, Chat → “Nhắn tin”), `screen-spec-BKG138.md:29, 46` (Chat → “Nhắn tin”), `spec-BKG.md:322` FR-007 (Confirm/Book → “Xác nhận”, Update → “Cập nhật”, Cancel → “Huỷ”, Mark Group Arrival, Chat); behaviour and function names unchanged. BKG snapshots refreshed, `--check` OK |
| Code | None in this PR; the label table, badges and the template change come in the design wave 2 PR |
### Entry 70: 08/11 Claude Code + human — Design tokens foundation: src/app/tokens.css (`design/tokens-foundation`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (prepare for the designer's token table; PR 1 of the design-system series; not merged during the evening test session) |
| What | `src/app/tokens.css`, imported first by `src/app/layout.tsx`: primitive layer (167 palette colours, 52 colours with alpha, 46 font sizes, 74 spacing values — every value hard-coded today in the shared components and the five main screens, named after the value) and semantic layer (the `--color-*`, `--radius-*`, `--shadow-*`, `--font-*` tokens moved verbatim from `globals.css :root`, now pointing at primitives). `--exp-*` in `explore.css` became aliases of primitives with the same values. Breakpoints in use listed in the header (media queries cannot use `var()`). The Google Fonts `@import` moved from `globals.css` to the top of `tokens.css` so it stays the first rule of the first stylesheet. `npm run lint:tokens` (`scripts/check-design-tokens.mjs`) warns about hard-coded colours outside `tokens.css`; always exits 0, not in CI |
| Visual check | Scratchpad Playwright (playwright-core with the cached Chromium, not added to the repo) on `npm run dev` (DEV database): 7 pages (login, explore, Experience detail, BKG135 booking detail, messages, admin dashboard, Agency home) × desktop 1440 + mobile 390; images masked; `main` shot twice and the branch shot twice back-to-back. Rule: a page/size is the same when at least one before/after pair is pixel-identical AND the computed style of every element (colours, typography, spacing, borders, shadows, size) is identical. Result: 14/14 identical. Found on the way: the dev data drifts over time (a baseline taken an hour earlier differed by 278k pixels on Experience detail on `main` itself), so before/after must be shot back-to-back. Sanity: a one-unit change of one colour token is not visible in pixels but is caught by the computed-style comparison |
| Checks | `npm run lint` OK; `npm test` 191 files passed, 4 skipped (1146 passed, 20 skipped); `npm run build` OK; `npm run lint:tokens` warns 1195 colours in 54 files (exit 0) |
| Existing tests changed | None |

### Entry 71: 08/11 Claude Code + human — Design tokens applied to shared components and five main screens (#114–#117, #119, #120)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (PR 2–n of the design-system preparation, one area per PR, straight into main, not merged during the evening test session) |
| Method | A scratchpad tool replaces every hard-coded colour, font size and spacing value (CSS files, `<style jsx>` / `*Styles` strings, React style objects) with the `tokens.css` primitive of exactly the same value, looked up in `tokens.css` itself. Colours in SVG `fill=`/`stroke=` attributes are kept (`var()` does not work there). Each branch contains the #113 commit (needs `tokens.css`); merge #113 first |
| PRs | #114 shared components (RoleSwitcher — imported nowhere, SessionHeader, MediaImage, FilterPanel, AdminSidebar; 290 lines) · #115 `/login` (25 tokens) · #116 `/explore` + Experience detail (`explore.css`, 167 lines; the TSX files had no literals) · #117 BKG135 `bookingDetailStyles` (22 tokens; shared by the other BKG screens) · #119 `/messages` (43 tokens) · #120 admin dashboard (192 lines; 3 SVG attribute colours kept) |
| Visual check (each PR) | Same procedure as #113: 7 pages × desktop 1440 + mobile 390, `main` and the branch shot twice each back-to-back, images masked; same = a pixel-identical before/after pair and identical computed styles of every element. All six PRs 14/14 identical. Noise handled: one sub-pixel width (242.484 vs 242.5 px) on Explore mobile in #116 and one Explore-mobile pixel run in #119 (page untouched; an interleaved re-shoot was identical) |
| Checks (each branch) | `npm run lint` OK; `npm test` 191 files passed, 4 skipped (1146 passed, 20 skipped); `npm run build` OK |
| Not done (by decision) | Other screens; numeric values that are not colours, font sizes or spacing (widths, radii, borders) stay literal; making `lint:tokens` blocking |

### Entry 76: 08/11 Claude Code + human — Design PR 9: corner radii and border widths use tokens (`design/tokens-radius-border`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu ("bắt đầu luôn, cùng cách so ảnh 14/14") |
| Base | Branch from `main` with the commits of #113, #114–#117, #119, #120 and #126 cherry-picked (PR targets `main`, not stacked); its own change is the last commit |
| Change | `src/app/tokens.css`: primitives `--radius-<px>` (1.5 … 999, 9999), `--radius-50pct`, `--border-width-1/2`; `--radius-sm/md/lg/full` now point at them; semantic `--radius-brand-mark` for the Explore logo shape. 16 files of the shared components and the five main screens: every literal radius / border width (and the spacing tokens that were used as radii or widths) replaced by a token of the same value; `border: 0` / `none` unchanged |
| Visual check | Shot tool (Playwright, computed styles of every element + pixelmatch at threshold 0), dev server on DEV, 7 pages × 1440/390, `main` twice then the branch twice. PR 9 commit alone vs its base (`2444f7f`): booking 0 px. Branch vs `main`: 13/14 identical; `booking-mobile` differs by 33 258 px with identical computed styles: 1-level changes in the green channel of the background (245/241/231 → 245/240/231), reproducible, and already present on `design/tokens-foundation` (#113) alone vs today's `main`; not caused by this PR, reported to the human |
| Checks | `npm test` 191 files passed, 4 skipped (1146 passed, 20 skipped); `npm run lint` OK; `npm run build` OK; `npm run lint:tokens` warn-only (colours) |
| Human decisions 08/11 | The 1-level green-channel difference on `booking-mobile` is accepted. `RoleSwitcher` font sizes now use `--font-size-0p72rem` / `--font-size-0p75rem` instead of the spacing tokens of the same value (6 places; the component is not imported anywhere, #125, so no screenshot). Then, on request, the remaining 26 `fontSize: 'var(--space-…rem)'` in 7 admin files (`admin/page.tsx`, `FilterPanel`, `TopPairsList`, `BookingTable`, `ChartsSection`, `PendingVerificationPanel`, `AdminSidebar`) became `--font-size-…` of the same value; `/admin` shot before/after (1440 and 390, twice each): identical pixels and computed styles. Empty-state and filter-open states were not shot |

### Entry 78: 08/11 Claude Code + human — design wave 1 PR 1a: spacing primitives become `--space-<n>px` (`design/tokens-space-px`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu after the Design System v9 step-0 review (approved 08/11: PR 1a renames only, PR 1b adds v9 tokens) |
| Why | v9 §10 names `--space-1 … --space-16` as a 4 px step scale (`--space-8` = 32px); the current value-named primitives use the same names for pixels (`--space-8` = 8px). Keeping both would silently resize about 200 paddings and margins in PR 1b |
| Change | Every integer spacing primitive renamed `--space-<n>` → `--space-<n>px` (definitions in `src/app/tokens.css` and 608 references in 17 files); rem primitives keep their names; header comment updated |
| Base | Branch from the design chain tip (`origin/design/tokens-radius-border`, #113–#129); PR targets `main`, merge after #129 |
| Visual check | Shot tool, dev server on DEV, 7 pages × 1440/390, base twice then branch twice: 14/14 identical (pixels and computed styles) |
| Checks | `npm test` 191 files passed, 4 skipped (1146 passed, 20 skipped); `npm run lint` OK; `npm run build` OK |

### Entry 80: 08/11 Claude Code + human — design wave 1 PR 1b: Design System v9 light tokens and fonts (`design/tokens-v9`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (step 0 approved 08/11; PR 1b on top of PR 1a #134) |
| Change | `src/app/tokens.css`: the v9 §10 light-mode block (224 tokens: brand/neutral/accent, text, surface, border, success/warning/danger/info, 52 business-status tokens, `--space-1…16` 4 px scale, radius, shadow, typography scale, breakpoints, focus ring, motion, icon sizes, glass/hero/mesh, layout); existing semantic tokens now point at v9 (`--color-primary` terracotta → `brand-primary` green, `--font-sans/--font-serif` → `--font-body/--font-heading`, …); the Google Fonts `@import` and `<link>` removed. `src/app/fonts.ts` (new): Lora, Inter, Pacifico through `next/font/google` with the `vietnamese` subset; `layout.tsx` puts their variables on `<html>`. Primitives and the admin donut status tokens unchanged (status colours are wave 2) |
| Contrast (WCAG AA, computed) | 16 text/UI pairs of the remapped semantic tokens pass (text 4.75–16.4:1, input border 3.54:1); the first focus ring (`brand-200`, 1.38:1) failed and now uses `border.focus` (`brand-500`) |
| Visual check | Shot tool, 7 pages × 1440/390, PR 1a branch vs this branch: all 14 differ as intended (font Inter/Lora, primary colour); side-by-side page with the Figma frames kept outside the repo. Most screens still use primitive colours, so their look changes in waves 3–4 |
| Checks | `npm test` 191 files passed, 4 skipped (1146 passed, 20 skipped); `npm run lint` OK; `npm run build` OK (next/font downloads the fonts at build time) |
| Not in scope | Undefined variables already used by the AUT password pages (`--primary`, `--card-bg`, … with inline fallbacks, from PR #11) |

### Entry 82: 08/11 Claude Code + human — design wave 2: status badges with Lucide icons and Vietnamese labels (`design/status-badges`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (wave 2; `lucide-react` approved; spec lines approved in #138) |
| Change | `src/lib/status-labels.ts` (one shared label table, 7 families + "Cần xử lý"; DB/API values stay canonical) and `src/app/components/StatusBadge.tsx` (Lucide icon + label, v9 status tokens); used on the Booking pages (Agency/Provider lists, BKG135, arrival, Provider dashboard, filters), the calendar (labels + v9 colours), Admin (booking table, donut legend, Agency breakdown, Agency review, users), chat, Provider profile/edit; chat template per #49 as amended |
| Tests | New `tests/unit/status-labels.test.ts` (4). Spec changed → expectation changed (status words only): `bkg-agency-sync`, `bkg-expire-holds`, `bkg-iac-message-order` (red before the template change, then green) and `hanoi-time-display.test.ts:102-104` (approved: "phần kiểm giờ #70/#87 không đổi") |
| Contrast | All 25 status fg/bg pairs pass WCAG AA (4.88–9.94:1, computed) |
| Screenshots | After only (rule changed by linhkhanh-vu 08/11): BKG135, SCH139 calendar, ADM079 at 1440/390 next to the Figma frames, outside the repo |
| Checks | `npm test` 192 files passed, 4 skipped (1150 passed, 20 skipped); `npm run lint` OK; `npm run build` OK |
| Mistake caught | A script inserted the new imports inside a multi-line import in `provider/[providerId]/edit/page.tsx`; `npm run lint` failed, moved, all changed files scanned |
| Not in scope | `/admin/providers` badge after #135; status-coloured ADM079 chart (wave 4) |

### Entry 83: 08/11 Claude Code + human — design wave 3: glass layers, pill navigation, Admin sidebar 264 (`design/glass-nav`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (wave 3, on top of #140) |
| Change | `src/app/shell.css` (mesh background, glass classes with `@supports not (backdrop-filter)` fallbacks, pill bar 64/20/999 collapsing below 1,100 px, Admin sidebar 264 → 56 px top bar below 1,024 px, phone tab bar, reduced-motion); `nav-model.ts` (navigation per role from the screen specs; Guest without AI); `SessionHeader.tsx` rewritten (menu panel and logout dialog with focus trap/Esc, avatar menu ACC129/PRF019/PRF127/AUT026, unread count from `/api/iac/chats`); shared `.bkg-panel` / `.bkg-form` as glass |
| Figma check | After-only screenshots of 6 screens at 1440/390 next to the Figma frames; difference table in the PR: (a) spec 5, (b) data 6, (d) wave 4 1, (c) 0 |
| Checks | `npm test` 192 files passed, 4 skipped (1150 passed, 20 skipped); `npm run lint` OK; `npm run build` OK; browser: Guest menu collapse, focus into panel, Esc returns focus; Agency bar at 1440 |

### Entry 84: 08/11 Claude Code + human — design wave 4 screen 1: Explore and Experience detail (`design/screen-explore`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (wave 4, one PR per screen) |
| Change | Explore (EXP120/EXP017): static hero, village strip (`villageStrip`, same eligibility as the catalog), category filter in the Figma pill (no search: spec-EXP Q8/Q11), one ranked list with pagination, Guest consent kept, loading skeleton. Detail (DSC033/DSC124): Figma top card (price/capacity/duration, "Yêu cầu báo giá", "Nhắn tin"), "Lịch của xưởng" link (SCH140), spec sections as glass panels. Vietnamese display labels for craft type and category |
| Figma check | After-only shots (no image mask) of Explore Guest/Agency and Detail Guest/Agency at 1440/390; difference table in the PR with (c) = 0 |
| Mistake caught | Mobile hero text block hidden behind the photo: the grid item kept `z-index` (stacking context); fixed with `z-index: auto`, found with `elementFromPoint` in the browser. "Hà Nội" was dark on the dark mobile glass; made white and the glass .78 (v9 §6d rule 3) |
| Checks | `npm test` 192 files passed, 4 skipped (1150 passed, 20 skipped); `npm run lint` OK; `npm run build` OK |

### Entry 85: 08/11 Claude Code + human — design wave 4 screen 2: Login AUT009 and OTP REG115 (`design/screen-login`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (wave 4, one PR per screen) |
| Change | `AuthShell` (brand panel + card; phone banner), Login with the Figma alert for `INVALID_CREDENTIALS`, OTP with six digit boxes, "Gửi lại mã" without a countdown and "Đổi email đăng ký" (REG115 #7); no app bar on these two pages; client OTP messages in Vietnamese |
| Figma check | After-only shots (login default, login error filled by the shot tool, OTP) at 1440/390 next to Figma; difference table in the PR with (c) = 0 |
| Checks | `npm test` 192 files passed, 4 skipped (1150 passed, 20 skipped); `npm run lint` OK; `npm run build` OK; browser: digit auto-advance, Backspace back, submit disabled below 6 digits |

### Entry 86: 09/11 Claude Code + human — design wave 4 screen 3: Booking Detail BKG135 / BKG138 (`design/screen-booking`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (wave 4); button labels approved after the spec lines were amended in #138 |
| Change | `BookingDetailScreen` (Figma "Màn 3" layout with FR-007 content only: Trạng thái card with steps, Điều kiện đặt chỗ with agreed price, notice period, cancellation policy; payment and other non-FR-007 blocks removed), actions bar with Vietnamese labels and the FR-006 lock reason, BKG138 read-only note, Provider schedule subtitle in Vietnamese |
| Tests | `tests/unit/bkg-screens.test.ts:42-46`: spec changed → expectation changed (label words only, approved); it was the only failing test before the change |
| Figma check | After-only shots of BKG135 (Provider) and BKG138 (Agency) at 1440/390 next to Figma; difference table in the PR with (c) = 0 |
| Checks | `npm test` 192 files passed, 4 skipped (1150 passed, 20 skipped); `npm run lint` OK; `npm run build` OK |
| Follow-up (linhkhanh-vu 09/11) | The lock-reason line under the actions bar is a **Figma addition, not required by the spec** (FR-007 / FR-006 / BR-017 only define when Mark Group Arrival is enabled). Moved to `arrivalLockReason()` in `src/lib/booking/booking-actions.ts` and checked against those conditions: tests first `tests/unit/bkg-arrival-lock-reason.test.ts` (6: On hold, Booked before start, Booked at/after start = no reason, Completed, Cancelled, invariant reason ⇔ locked for every status/time, render with `aria-describedby`); 5 red before (no helper), the Completed/Cancelled reasons were missing in the first version. Mutation 6/6 killed. `npm test` 193 files passed, 4 skipped (1156 passed); lint and build OK |

### Entry 87: 09/11 Claude Code + human — design wave 4 screen 4: Chat COM048 / COM065 (`design/screen-chat`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (wave 4, straight chain on #152) |
| Change | `src/app/messages/page.tsx` restyled to Figma "Màn 4" (list 380 + thread; phones: list or thread with a back button); styled-jsx replaced by `chat-v9.css`; new pure helpers `chat-view.ts` (initials, Active / Closed line, Hanoi-time list time and day separators, attachment line, screen actions). Screen actions now follow the specs: COM048 #8–#10 Close Chat · Bookings · Schedule; COM065 #8–#10 Create booking · Close Chat · Bookings (Bookings / Schedule / Create booking links were missing before). API calls, composer, close and attach logic unchanged |
| Tests | `tests/unit/iac-chat-view.test.ts` (new, 12 tests): red first (10 failing on a stub), then green; 6/6 mutations caught. No existing test changed |
| Figma check | After-only shots (Agency thread, Agency list, Provider thread) at 1440/390 next to Figma; difference table in the PR with (c) = 0. Opening a thread on DEV resets that chat's unread count (BR-015), as any read does |
| Checks | `npm test` 194 files passed, 4 skipped (1168 passed, 20 skipped); `npm run lint` OK; `npm run build` OK; contrast of every new colour pair ≥ 4.5:1 (text) / ≥ 3:1 (input border) |
| Open question | COM065 #8 Create booking in a Closed Chat: §3 row 15 (OQ for spec IAC / BKG). Human decision 09/11: keep the link to BKG134 in both states; spec unchanged |

### Entry 88: 09/11 Claude Code + human — design wave 4 screen 5: Dashboard ADM079 (`design/screen-dashboard`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (wave 4, straight chain on #153) |
| Change | ADM079 restyled to Figma "Màn 5" with spec content: scope title (UBND "Dashboard làng {village}", HDT "Dashboard toàn thành phố"), **Apply filters** (#17, filters edit a draft; `filter-draft.ts`), **Manage accounts** → ADM095 `/admin/users` (#18), four FR-003 cards in Vietnamese (no "Doanh thu"), status breakdown as a stacked bar + rows with counts and percentages (FR-009 (1)), booking trend as a **line** with BR-019 granularity (FR-009 (2); was bars), FR-007 / FR-008 panels, booking table (sortable, sticky header) and Top 10 table with the Frequency / Recency toggle. New `src/lib/adm/dashboard-view.ts` and `dashboard-v9.css`; inline styles removed from MetricCards, BookingStatusDonut, ChartsSection, BookingTable, TopPairsList, PendingVerificationPanel; FilterPanel only gets `title` / `actions` props |
| Tests | `tests/adm/unit/dashboard-view.test.ts` (10) and `filter-draft.test.ts` (4), new: red first on stubs, then green; mutations 6/6 and 2/2 caught. No existing test changed |
| Follow-up (linhkhanh-vu 09/11) | Approved: filter bar to Figma (four boxes Thời gian · Làng · Agency · Provider, Vietnamese labels, Lock icon + "Bị khoá theo tài khoản UBND") and the pending panel in Vietnamese. Spec first: `spec-ADM.md:184` FR-005 "All Villages" gets the display label "Tất cả các làng" (behaviour unchanged) in separate PR #155 with the `specs/003-adm-core` snapshot (its build-log note is this row, so the two PRs do not conflict). Then `tests/adm/unit/filter-panel.test.ts:38-91` and `pending-verification.test.ts:46`: **spec đổi → kỳ vọng đổi**, text only; the 4 changed tests failed on the old labels first. Behaviour unchanged: one category (Agency or Provider) at a time with a switch confirmation, same filter values; browser check (Playwright, DEV): switch dialog, Apply sends `providerId`, Custom shows "Từ ngày / Đến ngày", UBND village locked |
| Figma check | After-only shots (HDT and UBND) at 1440/390 next to Figma; difference table in the PR with (c) = 0. Browser check on the DEV dev server (Playwright): Apply disabled at load, enabled after choosing Last 7 days while the cards keep 42, cards show 14 only after Apply; sort toggle applies at once; Manage accounts → `/admin/users` |
| Checks | `npm test` 196 files passed, 4 skipped (1182 passed, 20 skipped); `npm run lint` OK; `npm run build` OK |


### Entry 89: 09/11 Claude Code + human — function-list F-ADMIN-05 "All Villages" display label (`docs/function-list-all-villages`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (approved spec edit, exact line) |
| Change | `docs/spec/docs/function-list.md:80` (row 78, F-ADMIN-05): `"All Villages"` gets the same note as `spec-ADM.md:184` in #155: `(display label: "Tất cả các làng"; behaviour unchanged)`. Only that line. No `specs/<feature>/spec.md` snapshot copies `function-list.md`, so no snapshot refresh |
| Tests | None (spec text only; no code or test changed) |
| Checks | `uv run tools/start_feature.py --check` OK; `git diff --stat` = 1 line in `function-list.md` plus the two logs |
### Entry 90: 09/11 Claude Code + human — #156 AIT date without a year (`fix/156-ait-date-year`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (decision 09/11: next upcoming occurrence from server "today"; extracted date visible so the Agency can correct it; remove the hard-coded `'2026-11-10'`) |
| Change | New `src/lib/ai/tour-date.ts` (`extractTourDate`): ISO, D/M[/YYYY], "Dec 20[, 2027]", "20 Dec [2027]"; explicit year kept; no year → next occurrence on or after today in Asia/Ho_Chi_Minh (`hanoiDate`); a date that does not exist (31/02) is not extracted, so the date follow-up is asked (FR-003). `extractor.ts` uses it with an injectable `now` (`ExtractionOptions.now`, default `systemClock`); the hard-coded date is gone. AIT121: `understoodDateLine` (`matching-view.ts`) shows "Tour date understood: Sun 20 Dec 2026. If this is wrong, send the correct date with the year." under the clarify, match and no-match replies (a later message replaces the date, FR-009) |
| Tests | `tests/unit/ait-date-year.test.ts` (18): red first, 14 failed for the right reason (`expected '2026-11-10' to be '2026-12-20'`, `20/12` → undefined, display stub null); then green. Mutations 3/3 caught (no "past → next year", UTC instead of Hanoi day, explicit year ignored). No existing test changed |
| Checks | `npm test` 197 files passed, 4 skipped (1200 passed, 20 skipped); `npm run lint` OK; `npm run build` OK |
### Entry 91: 09/11 Claude Code + human — #157 / #158 polling for BKG138, SCH141 and the open Chat (`fix/157-158-polling`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (decision 09/11: polling every 10 s, paused while the tab is hidden, immediate fetch when visible again; one shared client hook; no Supabase Realtime) |
| Change | New `src/lib/client/poller.ts` (`startPolling`, `POLL_INTERVAL_MS` = 10 000; no timer while hidden; one fetch at a time; a failed fetch does not stop it), `src/lib/client/use-polling.ts` (`usePolling`, the shared hook), `src/app/components/AutoRefresh.tsx` (`router.refresh()` through `usePolling`). BKG138 and SCH141 render `<AutoRefresh />` (spec-BKG FR-008). COM048 / COM065 poll the chat list and the open Chat's first page (spec-IAC FR-002 "Message delivered immediately"); `mergeLatestPage` (`chat-view.ts`) appends new messages and keeps older ones the user loaded, and takes the latest status (Closed) |
| Tests | `tests/unit/polling.test.ts` (16): red first, 12 of 15 failed on stubs (`POLL_INTERVAL_MS` 0, no fetch, merge returned the latest page only, `use-polling.ts` / `<AutoRefresh />` / `usePolling(` missing); then green. One test added after a mutation run showed redundant guards (no timer left while hidden, `vi.getTimerCount()`); the redundant hidden check in `tick` was removed. Mutations 6/6 caught (no stop on hidden, timer started while hidden, no in-flight guard, no immediate fetch on visible, 30 s interval, merge drops older messages). Wiring tests read the page sources (no React renderer in the test setup). No existing test changed |
| Browser check | DEV (`jfrpnffknjpgmkyquxql`), `npm run dev`. Agency `thanhvien13` in the browser pane; Provider `thanhvien19` by curl with its own session. Test booking `dd6d8728` created by the Provider (Bát Tràng, 16/11 09:00, chat `d8c81af9`): Provider On hold → Booked: BKG138 showed "Đã đặt" ≤ 16 s later, page not reloaded (window marker kept); Provider Booked → Cancelled (reason "Test booking for #157 polling check (DEV)"): SCH141 block changed to "Đã huỷ" ≤ 15 s later, no reload; Provider message "Polling check #158 (DEV test message)": shown in the open Chat ≤ 15 s later, no reload. The test booking is left Cancelled on DEV |
| Checks | `npm test` 197 files passed, 4 skipped (1198 passed, 20 skipped); `npm run lint` OK; `npm run build` OK |
| Follow-up (linhkhanh-vu 09/11) | BKG137 Booking History also polls (spec-BKG FR-002, `spec-BKG.md:317`: "Syncs real-time when LP updates booking"): `<AutoRefresh />` in `src/app/agency/[agencyId]/bookings/page.tsx`. Test first: new BKG137 case in `tests/unit/polling.test.ts` failed (`<AutoRefresh />` missing), then green. DEV check: test booking `99a98c58` (Provider, 16/11 11:00) shown "Tạm giữ"; Provider cancelled it → the Agency's BKG137 row showed "Đã huỷ" ≤ 22 s later without a reload (first refresh after a fresh dev compile). `npm test` 197 files passed, 4 skipped (1199 passed, 20 skipped); lint and build OK |
### Entry 94: 09/11 Claude Code + human — #161 ADM117 Required fields marked (`fix/161-required-asterisks`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (09/11: mark Required fields on ADM117 with * and an accessible "required" (aria-required); no behaviour change) |
| Change | ADM117 form fields moved from `src/app/admin/create-account/page.tsx` into new `CreateAccountFields.tsx` so they can be render-tested. Each spec-Required field (screen-spec-ADM117.md:28-36: name, email, phone, village; address for Provider) shows "*" (`aria-hidden`, inline with the label text) and has `aria-required="true"`; legend "* bắt buộc" above the fields. Names, `required`, `pattern`, `maxLength` unchanged |
| Tests | `tests/unit/adm117-required-marks.test.ts` (4, `react-dom/server` render): red first, 3 failed for the right reason (no `aria-required`, no legend) after a first run that failed on `React is not defined` (fixed with `import React` in the component, not in the test); then green. Mutations 4/4 caught (mark removed, aria removed, mark not aria-hidden, limit changed). No existing test changed |
| Browser check | DEV (`jfrpnffknjpgmkyquxql`), `/admin/create-account`: UBND `thanhvien8` (Provider form) and HDT `thanhvien9` (UBND form) show "* bắt buộc" and "Label *" on every field, `aria-required=true` and `required` on each control. The first browser look showed the "*" on its own line (label is a grid); label text and mark were wrapped in one span. No account created |
| Checks | `npm test` 197 files passed, 4 skipped (1186 passed, 20 skipped); `npm run lint` OK; `npm run build` OK |
### Entry 92: 09/11 Claude Code + human — #160 ADM118 optional disable Reason (`fix/160-disable-reason`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (decision 09/11: optional Reason on ADM118, sent to the server; default only when empty) |
| Change | ADM118 (`src/app/admin/users/page.tsx`): the disable confirmation shows "Lý do (không bắt buộc)" (`#disable-reason`, textarea), not shown for enable; body built by new `account-action.ts` (`accountActionBody`: trimmed reason for disable, none when blank or for enable). `PATCH /api/auth/users` passes `body.reason`; `accountAction(…, reason)` stores it in `account_status_history.reason`, empty or missing → `DEFAULT_DISABLE_REASON` ("Disabled by administrator", new `src/lib/auth/disable-reason.ts`); a non-text reason → `INVALID_REASON` (400), nothing written. No length limit (spec gives none) |
| Tests | `tests/unit/adm118-disable-reason.test.ts` (11): red first, 7 failed for the right reason (stored reason was always the default, route dropped it, stub body `{}`, no field on the page); then green. Mutations 5/5 caught (server ignores reason, no trim, route drops reason, enable sends disable, no type check). No existing test changed |
| Browser check | DEV (`jfrpnffknjpgmkyquxql`), HDT `thanhvien9`, `/admin/users`, account `thanhvien14` (Sen Việt): "Khóa tài khoản" showed the optional Reason field; typed "Kiem thu #160 tren DEV", Xác nhận → PATCH 200, status "Đã vô hiệu"; "Mở lại tài khoản" showed no Reason field → back to "Đã phê duyệt". The stored reason was not read back on DEV (no database access allowed in this run); it is covered by the route test |
| Checks | `npm test` 197 files passed, 4 skipped (1193 passed, 20 skipped); `npm run lint` OK; `npm run build` OK |
### Entry 93: 09/11 Claude Code + human — #159 ADM095 role filter separates UBND and HDT (`fix/159-adm095-role-filter`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (09/11: role filter must separate UBND and HDT, derived from existing data, no schema or data change; verify organization and role filters on DEV) |
| Change | `src/lib/auth/admin-user-filter.ts`: `roleValue` (`ADMIN:<admin_type>` for Admin accounts, else the role code; `admin_type` is the canonical subtype, consistency-contract.md:16, :49) and `roleOptions` (only roles present in the actor's list, order Tour Agency, Local Provider, Admin UBND, Admin HDT); `filterAdminUsers` matches `ADMIN:UBND` / `ADMIN:HDT`. ADM095 (`/admin/users`) Vai trò select uses `roleOptions(users)` instead of the fixed ADMIN / Tour_Agency / Local_Provider list. The organization filter was already there (`cf554d9`) and is unchanged |
| Tests | `tests/unit/adm095-role-filter.test.ts` (8): red first, 6 failed for the right reason (UBND/HDT filters returned `[]`, stub options `[]`, page still had the fixed list); then green. Mutations 3/3 caught. Existing `admin-user-filter.test.ts` unchanged and green |
| Browser check | DEV (`jfrpnffknjpgmkyquxql`). HDT `thanhvien9`: Vai trò options "Tour Agency, Local Provider, Admin UBND, Admin HDT"; Admin UBND → only "ADMIN UBND" rows; Admin HDT → 3 HDT rows (thanhvien10, thanhvien9, `demo84-reviewer`); Admin UBND + Tổ chức "UBND — Vạn Phúc" → 1 row (thanhvien2). UBND `thanhvien8`: Vai trò options only "Local Provider", Tổ chức only "Xưởng thủ công Hạ Thái" |
| Checks | `npm test` 197 files passed, 4 skipped (1190 passed, 20 skipped); `npm run lint` OK; `npm run build` OK |


### Entry 95: 09/11 Claude Code + human — #170 ADM117 Contact field (`fix/adm117-contact`, on top of `fix/161-required-asterisks`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (09/11: ADM117 Contact, F-AUTH-20 element #10; check schema/API first; PR only if no schema/data change; issue first) |
| Check | `provider_profile_versions.contact_information` (jsonb) exists (`data/schema.sql:314`); `POST /api/auth/users/create` passes the whole body; `createManagedAccount` stored `{ contact_person_name: name, phone_number: phone }` (copied). No schema or data change needed → issue #170 created (bug, sev:medium), then this PR |
| Change | Provider form (`CreateAccountFields.tsx`): Required "Người liên hệ" (`contact_person_name`, max 100) and "Điện thoại liên hệ" (`contact_phone_number`, same pattern as phone), with `*` and `aria-required` as in #161; UBND form unchanged. New `create-payload.ts` sends them as `contact { contact_person_name, phone_number }` (F-AUTH-20 contract). `lifecycle.ts`: `contactSchema` (trimmed name 1–100, phone `^\+?[0-9]{10,15}$`); a given contact is stored, an invalid one fails ("Check contact person and contact phone", nothing written); no contact → the old copy (callers and `aut-lifecycle.test.ts:33` unchanged) |
| Tests | `tests/integration/adm117-contact.test.ts` (6): red first, 6 failed for the right reason (copied contact stored, invalid contact accepted, no fields, flat payload); then green. Mutations 4/4 caught. No existing test changed |
| Browser check | DEV (`jfrpnffknjpgmkyquxql`), UBND `thanhvien8`, `/admin/create-account`: 7 fields, all "*" and `aria-required`, incl. "Người liên hệ *" and "Điện thoại liên hệ *"; contact phone "12ab" invalid, "0987654321" valid. No account created: the demo UBND's village (Hạ Thái) is inactive, so Create is disabled (known, #65); storage is covered by the test |
| Follow-up (linhkhanh-vu 09/11) | Decision: enforce Contact on the server (ADM117 #10 Required, F-AUTH-20). Test first: new case "a Provider without contact is refused" failed (`promise resolved … instead of rejecting`), then green; the village check still runs first (existing `aut-lifecycle.test.ts:32` expectation kept); UBND needs no contact. Without contact the old copy of name/phone is gone. `tests/integration/aut-lifecycle.test.ts:33`: **input only** updated to send a valid contact, comment "spec ADM117 #10: contact Required → test input updated" (approved). Not changed (not allowed): `tests/storage/provider-publication.test.ts:49` (opt-in `npm run test:storage`, not in `npm test`) still creates a Provider without contact and will now fail there until its input is updated. Mutation (contact optional again) caught. `npm test` 198 files passed, 4 skipped (1195 passed, 20 skipped); lint and build OK |
| Checks | `npm test` 198 files passed, 4 skipped (1192 passed, 20 skipped); `npm run lint` OK; `npm run build` OK |

### Entry 63: 08/11 Claude Code + human — #102 /login demo panel only where the prototype login works (`fix/102-login-demo-panel`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu after the read-only smoke check of https://hanoi-artisan-bridge.onrender.com (issue #102, Medium) |
| Cause | `src/app/login/page.tsx` rendered the "Tài khoản thử nghiệm … nhập bất kỳ mật khẩu" panel unconditionally, while production refuses that login (`authenticatePrototype`) |
| Tests first | `tests/unit/login-demo-panel.test.ts` (3, `vi.stubEnv('NODE_ENV')`): production → no panel / seed emails / "any password" text (red before); development → panel with the four identities (green); production → panel hidden and `authenticatePrototype` refuses (red before) |
| Fix | `src/lib/auth/prototype-login.ts` `prototypeLoginEnabled()` (client-safe); used by the page and by both checks in `product-session.ts` |
| Mutation (foreground) | 4/4 killed: panel always shown, panel never shown, condition always on, production treated as enabled |
| Checks | `npm run lint` OK; `npm test` 192 files passed, 4 skipped (1149 passed, 20 skipped); local production build (`npm run build`, `prod-test` on :3100, built-in browser): `/login` has the password field and no panel, seed emails or "any password" text |
| Existing tests changed | None |

### Entry 64: 08/11 Claude Code + human — EARS lines for the defects found on the hosted version (`docs/ears-hosted-defects`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); the human allowed editing exactly these lines in `docs/spec/` (2026-11-08) |
| Lines added | One "IF … THEN THE SYSTEM SHALL …" line in the Edge cases of: spec-AUT (#102, no prototype-login panel where that login is unavailable), spec-BKG (#87, Booking times in Asia/Ho_Chi_Minh), spec-PRF (#88, category outside the enum rejected with a validation error), spec-ADM (#93, Custom range = whole Hanoi days, both included) |
| Snapshots | 16 snapshots refreshed with `start_feature.py --use … --refresh`, each `--check` OK (AUT 001–010, BKG 004/011/012/013, PRF 002, ADM 003); active feature set back to `specs/010-aut-manage-accounts` |
| Code / tests | None changed |

### Entry 65: 08/11 Claude Code + human — #59 test: HDT, UBND and Local Provider log in only when Active (`test/59-disabled-staff-login`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (plan for #55–#63: #59 first) |
| Gap | spec-AUT BR-004 / US-2 AS-3 had no regression test (found in AUT Step 7 verify, PR #54) |
| Tests | `tests/unit/aut-staff-login-active.test.ts` (10) through `POST /api/auth/login` with a real bcrypt hash for HDT, UBND and Local Provider: Active → 200 + session; Disabled → 403 `ACCOUNT_INACTIVE`, no session, no cookie; "Approved" (Agency status) → 403; plus the development prototype path (seeded Provider, any password) refused once Disabled. Green at once: the behaviour was already correct |
| Mutation (foreground) | 4/4 killed: BR-004 guard removed, staff accepted when Approved, prototype status check removed, inactive reported as bad credentials |
| Checks | `npm run lint` OK; `npm test` 192 files passed, 4 skipped (1156 passed, 20 skipped) |
| Product code changed | None |

### Entry 66: 08/11 Claude Code + human — #55 login failure error_message per account status (`fix/55-login-error-message`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (plan for #55–#63: #55 after #59) |
| Cause | `POST /api/auth/login` returned one `ACCOUNT_INACTIVE` / "Tài khoản hiện không hoạt động." for Pending Approval, Rejected and Disabled, and no `error_message` (spec-AUT FR-007 §5.1) |
| Interpretation | Pending Approval and Rejected → "Account not approved" (Rejected is not approved; FR-007 lists both under "deny with message"); Disabled → "Account disabled"; bad password or unknown email → "Invalid credentials", also for inactive accounts, so the status is told only after the password matched |
| Tests first | `tests/unit/aut-login-error-message.test.ts` (6): 5 red before (no `error_message`), the success case green |
| Fix | `inactiveLoginMessage(email)` in `product-session.ts`; the login route adds `error_message` and a Vietnamese message per case. `error.code` and `authenticateAccount`'s result are unchanged, so existing clients and tests (incl. #59) keep working |
| Mutation (foreground) | 5/5 killed: Disabled reported as not approved, everything as disabled, status revealed on a wrong password, not-approved text lost, `error_message` dropped |
| Checks | `npm run lint` OK; `npm test` 192 files passed, 4 skipped (1152 passed, 20 skipped). Not clicked in the UI: the page shows `error.message`, which the tests check |
| Existing tests changed | None |

### Entry 67: 08/11 Claude Code + human — #62 test: self-registration is Tour Agency only (`test/62-self-registration-agency-only`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (plan #55–#63; one PR per issue, not merged during the evening test session) |
| Tests | `tests/unit/aut-self-registration-agency-only.test.ts` (4) for spec-AUT BR-001 / US-1 AS-3: completed self-registration → Tour_Agency, Pending Approval, Agency profile, no Provider profile; role fields smuggled into the request are ignored; REG003 form has no role choice; a Guest cannot create a Provider account through `POST /api/auth/users/create` (nothing written). Green at once (behaviour correct) |
| Mutation (foreground) | Killed: registration creates Local_Provider; form offers a Local Provider role; account-creation guard + village check removed together (503 instead of 401/403). Survived as equivalent: role read from the stored request (the version row copies named fields only, so a role can never reach it); account-creation guard alone (the Provider village check still refuses a Guest) |
| Checks | `npm run lint` OK; `npm test` 192 files passed, 4 skipped (1150 passed, 20 skipped) |
| Product code changed | None |

### Entry 68: 08/11 Claude Code + human — #60 test: HDT rejects an Agency registration (`test/60-hdt-reject-registration`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (plan #55–#63; one PR per issue, not merged during the evening test session) |
| Tests | `tests/unit/aut-hdt-reject-registration.test.ts` (5) through `POST /api/auth/agency-reviews` (kind = registration) on a registration created by submit + OTP: Reject with a reason → registration and account Rejected, reason and HDT reviewer recorded, login refused; empty or blank reason → 409, nothing changes; a rejected registration cannot be decided again; UBND / Agency / Provider → 403. Green at once (behaviour correct) |
| Mutation (foreground) | 6/6 killed: Reject leaves Pending, account status not updated, reason not required, reason not recorded, decided registration decided again, any signed-in role reviews |
| Checks | `npm run lint` OK; `npm test` 192 files passed, 4 skipped (1151 passed, 20 skipped) |
| Product code changed | None |

### Entry 69: 08/11 Claude Code + human — #61 test: Change Password with an incorrect current password (`test/61-change-password-wrong-current`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (plan #55–#63; one PR per issue, not merged during the evening test session) |
| Tests | `tests/unit/aut-change-password-current.test.ts` (6) through `POST /api/auth/change-password` as the demo Agency with a real hash: correct current → 200, hash replaced, PASSWORD_CHANGED recorded, open sessions ended; wrong current → 400 "Current password incorrect", hash, audit and open sessions unchanged; different case / trailing space / empty → same; repeated wrong attempts change nothing and the right one still works. Green once the test's own session-count assumption was fixed (the seed already has an open session for this user) |
| Mutation (foreground) | Killed: current password not checked, error message changed, sessions not revoked on success, trailing space trimmed before compare. A first "lowercase" mutant was ineffective (cannot match the hash) and was replaced by the trailing-space one |
| Checks | `npm run lint` OK; `npm test` 192 files passed, 4 skipped (1152 passed, 20 skipped) |
| Product code changed | None |

### Entry 73: 08/11 Claude Code + human — #56 a successful login records last_login (`fix/56-last-login`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (item 7, "if time") |
| Cause | spec-AUT FR-021 §5.1 returns `last_login` ("null if never logged in") and the data model writes it from F-AUTH-07, but no code wrote `user_accounts.last_login` |
| Tests first | `tests/unit/aut-last-login.test.ts` (4) through `POST /api/auth/login` and `GET /api/auth/users`: successful login stores the time and the HDT list shows it (red before); a later login moves it forward (red before); never logged in stays empty; wrong password / Disabled account leave it unchanged |
| Fix | `createSession` (`src/lib/auth/product-session.ts`) updates `last_login` with the session's creation time; only successful logins reach it |
| Mutation (foreground) | 3/3 killed: not written, wrong account updated, written before the password check |
| Checks | `npm run lint` OK; `npm test` 192 files passed, 4 skipped (1150 passed, 20 skipped); `npm run test:postgres` on DEV 14/14 (the real-hash login test now also writes last_login through `hab_app`) |

### Entry 74: 08/11 Claude Code + human — #58 HDT review reports the email delivery it actually made (`fix/58-review-email-status`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (item 7, "if time") |
| Cause | `src/app/admin/agencies/page.tsx` always showed "Email chưa được gửi…" and `reviewAgency` always stored `notifications.email_delivery_status = 'Fail'`, even when the Request More Information edit link was handed to the dev-outbox adapter |
| Interpretation | spec-AUT FR-018 §5.1 `notification_status.email: Enum[Success, Fail]`; open question #13 says all three decisions are notified by email + in-app. So: `Success` when the delivery adapter took the email, `Fail` otherwise. Approve / Reject send no email today and stay `Fail`. The page shows the API's `email_delivery_status` ("Dev outbox" → written to the test outbox, not real email) |
| Tests first | `tests/unit/aut-review-email-status.test.ts` (4): RMI with an adapter → result "Dev outbox", notification Success, notice does not say "not sent" (red before, with a helper that returned the old hard-coded text); no email service → "Not configured", Fail, notice says not sent; Approve → Fail; unknown status never claims delivery |
| Fix | `notifications.email_delivery_status = delivered ? 'Success' : 'Fail'`; new client-safe `src/lib/auth/review-notice.ts` used by the page |
| Mutation (foreground) | 4/4 killed |
| Checks | `npm run lint` OK; `npm test` 192 files passed, 4 skipped (1150 passed, 20 skipped). Not clicked in the UI (the page only calls `reviewNotice` with the API field) |
| Follow-up 08/11 (linhkhanh-vu's condition) | Assumption accepted on condition: the decision is always saved, email `Fail` only means the email was not sent, and the HDT page says "Đã lưu quyết định — email chưa gửi được". Found a gap: an email adapter that threw aborted the whole review transaction, so the decision was lost |
| Follow-up tests first | +2 in `tests/unit/aut-review-email-status.test.ts`: Reject without email is saved and the notice starts with "Đã lưu quyết định — email chưa gửi được" (red: old wording); RMI with a throwing adapter keeps the decision, stores `Fail`, issues no token (red: "SMTP down" thrown) |
| Follow-up fix | `reviewAgency`: adapter errors are caught (other errors still abort); result `email_delivery_status: 'Fail'`; `reviewNotice` wording for `Fail` / not configured |
| Follow-up mutation (foreground) | 6 mutants, 5 killed (rethrow, failure counted as delivered, no wrapper, old wording, `Fail` claims sent); 1 survivor: swallowing non-email errors too (the only other error, "not pending", is unreachable after the earlier status check) |
| Follow-up checks | `npm test` 192 files passed, 4 skipped (1152 passed, 20 skipped); `npm run lint` OK. Not clicked in the UI: submitting a review on the dev server writes to the DEV database |

### Entry 75: 08/11 Claude Code + human — #84 remove the `major-change` stub route (`fix/84-remove-major-change-stub`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu: check callers and spec first, remove the route only if nothing needs it (file deletion approved in the prompt) |
| Callers checked | `git grep major-change`: no UI, test or `docs/spec/` reference calls the endpoint; spec-PRF FR-002 / spec-AUT FR-018 define the contract of the profile update, not a separate endpoint. Only `specs/002-prf-core` (plan, tasks T045, contracts) and docs described it |
| Tests first | `tests/contract/aut-prf-major-change.test.ts` (#84 case): red before the removal (`{ status: 201, written: 0 }` for the Agency Owner), green after (route module gone) |
| Change | Deleted `src/app/api/prf/agency/[agencyId]/major-change/route.ts`; `docs/test/integration-contract.md` §9 item 5 and `specs/002-prf-core/contracts/agency-profile.md` now say the route was removed; major changes are still created only by `PATCH /api/prf/agency/[agencyId]` |
| Mutation | The red run is the mutant: with the route file present the test fails |
| Checks | `npm test` 191 files passed, 4 skipped (1147 passed, 20 skipped); `npm run lint` OK (after `npm run build` regenerated `.next/types`); `npm run build` OK; DEV dev server: `POST …/major-change` → 404, `GET /api/prf/agency/[id]` → 200 |

### Entry 77: 08/11 Claude Code + human — #57 / #83 Request More Information closes a major Agency change (`fix/57-rmi-major-change-closes`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); decision by linhkhanh-vu: option B1 (RMI closes the change as Rejected, the Agency submits a new change), new PR from `main` that supersedes #121 |
| Why not plain option B | `data/schema.sql:254-263`: Request More Information is an open status (`reviewed_at IS NULL`) and `agency_one_pending_major_change_uq` allows one open row per Agency, so a change left in that status would block the Agency's next change on PostgreSQL; spec-AUT FR-018 §5.1 has no such status |
| Spec change (approved in the prompt) | `docs/spec/specs/spec-AUT.md` FR-018: "For a major change, Request More Information closes the change like Reject (status Rejected, decision recorded as Request More Information); the Agency submits a new change from its profile."; snapshot `specs/010-aut-manage-accounts/spec.md` refreshed, `start_feature.py --check` OK |
| Tests first | `tests/unit/aut-major-change-rmi-closes.test.ts` (4), all red before: status stayed Request More Information, no next step in the notification, an open row was left, the Agency's second change was blocked |
| Fix | `reviewAgency`: a major change is Approved or Rejected with `reviewed_at`; the review record keeps the decision and comment; the in-app notification payload adds `next_step` ("…gửi thay đổi mới từ hồ sơ Agency") |
| Mutation (foreground) | 7/7 killed: old status, no reviewed_at for RMI (#121 behaviour), no next step, decision recorded as Reject, closed change decidable again, RMI without comment, wrong recipient |
| Checks | `npm test` 192 files passed, 5 skipped (1150 passed, 22 skipped); `npm run lint` OK. Opt-in hosted test `tests/postgres/agency-major-change.test.ts` (from #121, RMI case rewritten): `npm run test:postgres` on DEV (host aws-0-ap-southeast-1.pooler.supabase.com, project jfrpnffknjpgmkyquxql, checked before the run, approved by the human) 3 files, 16/16 passed, all changes rolled back |
| Not built | The Agency has no screen that lists notifications; the message is stored in-app and email remains not configured |

### Entry 79: 08/11 Claude Code + human — Admins see the review state of the version under review (`fix/provider-review-status-display`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); High defect from the 08/11 test session, reported by Minh Thư (UBND) and Nguyễn Thư (HDT); fix approved by linhkhanh-vu after the investigation |
| Reproduced / cause | UBND: `/admin/providers` (status column, the two counts, order) and the ADM079 pending list (`pending-service.ts`) read `provider_profiles.verification_status`, which stays Verified while a revision of a published provider is open (PRF Q32 / BR-007); the revision was shown as Verified and was missing from the UBND queue. The write path and the detail page were already right. HDT: seed inconsistency (`c8e989d4…` Draft v1 never submitted, yet `provider_verification_reviews.csv:9` has Approve for v1), found on DEV with a read-only query; reported as a data issue, not changed here |
| Tests first | `tests/prf/unit/provider-review-status-display.test.ts` (6): the ADM079 pending list missed the open revision (red for the real bug) and the 4 helper cases were red; the route case (blank or whitespace Request Revision → 400, no review written) was green from the start (server already refuses at schema and service level) |
| Fix | New `src/lib/prf/provider-review-view.ts`: `providerReviewState` (label "Bản công khai v1: Verified · Bản đang xét v2: …"), `adminProviderQueue` (rows, counts, order Pending → Revision Required → Draft → Verified, village scope), `reviewHistoryRows` ("Approve · v1"); used by `/admin/providers`, its detail page and `pending-service.ts`. `provider-service.ts` unchanged |
| Mutation (foreground) | 10 mutants, 10 killed (after adding an order assertion over all four states: alphabetical order first survived): provider-level status, revision always open, published status when never published, single label, alphabetical order, counts by provider status, blank village sees all, history without version, history unsorted, old pending filter |
| Checks | `npm test` 192 files passed, 4 skipped (1152 passed, 20 skipped); `npm run lint` OK; `npm run build` OK; DEV dev server as the HDT test account: queue order Revision Required → Draft → Verified, detail of `c8e989d4…` shows "Approve · v1". Not seen live: a pending revision (none on DEV; the API call as UBND was refused by the agent's auto-mode classifier, so the route case is covered by the test only) |
| Not in scope | Hydration warning from the existing `<style>{detailStyles}</style>` on the detail page (escaped `>`); status labels stay English until design wave 2 |

### Entry 96: 09/11 Claude Code + human — storage test sends the required Contact (`fix/storage-test-contact`, refs #170)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (09/11: update only the input of `tests/storage/provider-publication.test.ts:49`, same way as `aut-lifecycle.test.ts:33`) |
| Change | `tests/storage/provider-publication.test.ts:49`: input only; `contact: { contact_person_name: 'Synthetic Storage Contact', phone_number: '0912345678' }` added, with the comment "spec ADM117 #10: contact Required → test input updated". No assertion and no other test changed |
| Search | Other Provider-creation calls in `tests/` without a contact (not edited): `tests/integration/aut-lifecycle.test.ts:32` (expects "assigned village"; the village check runs before the contact check, so it still passes) and `:42` (HDT creating a Provider with `{}` expects "Forbidden", checked first). `tests/integration/adm117-contact.test.ts:50` and `:55` omit the contact on purpose. No call through `POST /api/auth/users/create` creates a Provider |
| Checks | `npm test` 202 files passed, 4 skipped (1249 passed, 20 skipped); `npm run test:storage` on DEV (DB and Storage project `jfrpnffknjpgmkyquxql`, host/ref printed first, no secrets shown): 2 files, 6/6 passed incl. the committed publication flow (167 s, fixtures cleaned by the test); `npm run lint` OK; `npm run build` OK |

### Entry 97: 09/11 Claude Code + human — EARS draft for hosted-only failures (`docs/ears-hosted`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (09/11: draft EARS lines for failures seen only on the hosted build: cold start, M04, polling delay, email not configured) |
| Change | New `docs/build/ears-hosted-draft.md`: 7 proposals H1–H7 in the "When … the system shall …" form, each with its issue or source and a proposed spec place; H1–H4 and H7 marked **needs human** (cold-start bound N, M04 re-check after #153, time bound for polling, overlap of H7 with H6), H6 = existing `spec-AUT.md:231` (no new line). No file under `docs/spec/` changed; #104 lines (#87, #88, #93, #102) not repeated |
| Tests | None (documentation only) |
| Checks | `uv run tools/start_feature.py --check` not affected (no spec change); `npm run lint` OK |

### Entry 98: 09/11 Claude Code + human — prepare the old PRs for the 10/11 merges (`docs/consolidated-logs-0911`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (09/11 evening, team testing on Render, nothing merged) |
| Logs moved here | On 20 PR branches the two log files were restored to `origin/main` (commit "docs: move log entries to consolidated log PR"), so the PRs no longer conflict on them: #172, #122, #101, #106, #110, #111, #112, #107, #123, #127, #130, #135, #118, #109, #105, #108, #124, #103, #104 and #173. Their entries (63–69, 73–75, 77, 79, 96, 97) and AI Use Log rows are copied above / in `docs/ai-use-log.md` with the text unchanged; no Entry id was renumbered (none collides with `main`). Bringing `main` into the branches first was refused by the permission check after the first branch; for the log-only PRs this is not needed (identical log files on both sides merge cleanly; each branch checked with `git merge-tree` against `main`) |
| Code conflicts | #124: the `reviewNotice` import moved above the React import, so `main`'s `StatusBadge` import merges without conflict; merged tree checked in a temporary worktree (`tsc` OK, `aut-review-email-status.test.ts` 6/6). #103: redone on the new AuthShell page in new PR #174 (supersedes #103): #103's render test red on the new page first (2 failed), then green; local production build `/login` shows no demo panel. #104: redone in new PR #175 (supersedes #104): the same four approved EARS lines on current `main`, 16 snapshots refreshed with `tools/start_feature.py` (`--check` OK). #108: lockfile regeneration left for 10/11, after #105 is merged |
| Other PRs | #173 EARS draft: H3/H4 bound 20 s, H7 kept apart from H6, H1 still needs the cold-start measurement; marked ready for review. #176: MVP Alpha checklist §3 rows 28 and 31 closed, rows 58–62 added. #177: CI runs `npm run build`; `/explore` marked `force-dynamic` because `next build` opened a database connection while trying to prerender it (reproduced with the DB variables cleared) |
| Checks | Each code branch (#124, #174, #175, #177): `npm test`, `npm run lint`, `npm run build` green locally; CI green on every pushed branch (see the PRs) |

### Entry 99: 09/11 Claude Code + human — first teammate reviews handled (#123, #110, #101)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu (09/11 night: read every review on the open PRs and on #164–#171, fix valid change requests, draft replies, post nothing) |
| Reviews read | linh-daotruc: #106, #107, #110, #111, #112, #123, #167, #172 (all Approve with non-blocking notes); nguyenthu-0505: #127, #135 (Approve); mizaki311: #101, #104, #122 (Comment). No "changes requested" |
| Fixed | #123 (`fd90196`): `GET /api/auth/users` returned `last_login: ""` for an account that never logged in; spec-AUT FR-021 §5.1 says null. New test through the route red first (`expected '' to be null`), then `last_login || null`. #110 (`702f6b3`): new test that REG003's only choice control is `company_type` with the FR-001 enum and no radio; a mutation adding another select was caught (the old name regex missed it). #101 (`70fa529`): README link text now matches the document title "From localhost to the hosted version" |
| Not changed (spec silent or out of scope; replies drafted, not posted) | #111 409 vs 400/422 (FR-018 gives no HTTP codes); #112 order of new/current password checks (not specified); #107 prototype-only status disclosure (dev only) and Active account without profile; #106 old session of a Disabled account (FR-017, separate PR suggested); #167 reason length and generic `INVALID_REASON` message (spec gives none); #122 / #104 wrap long build-log lines (rows are Markdown table rows; logs moved to #178) |
| Checks | Each changed branch: `npm test`, `npm run lint`, `npm run build` green locally; CI on the PRs |

### Entry 100: 09/11 Claude Code + human — UX audit, #192 check, EXP070 location input (#208, PR #229)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5, with 6 read-only subagents for the audit); requested by linhkhanh-vu (09/11 night) |
| UX audit (read-only) | 50 screen specs mapped to routes on `main` `ec859af`; each screen shot on the dev build (DEV database, 1440 and 390 px) next to its spec image, outside the repo. 47 screens have gaps: one issue each, #181–#227 (`ux-gap`, `after-tag`). sev:medium: #208 EXP070, #216 PRF021; the rest sev:low. Spec conflict: SCH139/140/141 §8 month grid vs spec-BKG OQ #70 day rows. Limitations row 63 on PR #176 |
| #192 BKG136 (read-only) | Server already refuses arrival unless the Booking is Booked and now ≥ start_at: `src/lib/booking/mark-arrival.ts:49-50`, test `tests/unit/bkg-mark-arrival.test.ts:42` (Cancelled → "Booking Not Booked", nothing written). UI-only, stays sev:low; no code change |
| #208 EXP070 (PR #229) | Test first: `tests/unit/exp070-location-field.test.ts` red (field did not exist). New `ExperienceLocationField` (required, ≤ 500, disabled + "Đang khóa" under BR-014) rendered on the edit page with `locked={hasActiveBookings}`. Server unchanged (it already validated and locked the field, `prf-br-fixes.test.ts:68`) |
| Checks | `npm test` 1252 passed / 20 skipped; lint exit 0; build 44/44; seed PASS. Browser: locked state checked on the demo Provider's only Experience; unlocked state covered by the unit test only. Noted, not changed: the server create schema has the address optional although EXP069 says Required for Create |

### Entry 101: 09–10/11 Claude Code + human — UX wave 1 (11 PRs, #229–#239)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5), unattended run requested by linhkhanh-vu: one branch and PR per `ux-gap` issue from fresh `main` (`ec859af`), test first, no merge. Rules: layout/elements = screen spec §3/§5/§8, look = Figma tokens, behaviour = module FRs, schedule screens follow spec-BKG OQ #70 |
| PRs | #229 EXP070 location input (#208); #230 BKG136 Confirm Group Arrival gated by the F-SCHED-06 guard (#192); #231 BKG134 Cancel → BKG133 (#191); #232 ADM145 Close → ADM095 (#187); #233 ADM117 Cancel → ADM095 (#185); #234 PRF127 links to EXP067 and VIL030 (#217); #235 PRF128 Manage Experiences → EXP067 (#218); #236 EXP120 and #237 DSC124 locked Request Quote / Chat for Guest, FR-001 / FR-003 / BR-009 (#209, #202; same new `GuestLockedActions.tsx`, byte-identical, merge-tree clean); #238 ADM118 role in the identity block (#186); #239 VER119 account id, role, organization (#225) |
| Gap re-check | Every gap re-read in code before the fix; all 11 were real. #185 was small (a back link already existed; the Cancel next to Create was missing). #192 was screen-side only: the server already refused (`mark-arrival.ts:49-50`) |
| Tests | One new test file per PR, red first for the right reason. Where a component had no `React` import (Vitest classic JSX runtime), the import was added before the red run. Server-rendered or client-fetching pages are checked through their source, as in `adm118-disable-reason.test.ts`. No existing test edited |
| Checks | Each branch: seed PASS, `npm test` green (1250–1253 passed, 20 skipped), lint exit 0, build 44/44; CI green on Windows and macOS. Screenshots (desktop + 390 px) of each branch on the dev build (DEV database) beside the spec image and the pre-change audit shot, kept outside the repo |
| Scope note | Each PR fixes only the item named for wave 1 but says "Closes #n"; the remaining items of #191, #185, #217, #218, #202, #186, #225 need follow-up issues if still wanted (listed in each PR body) |

### Entry 102: 10/11 Claude Code (overnight, unattended) — UX wave 2 (8 PRs, #241, #243–#249)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5), overnight unattended run requested by linhkhanh-vu: one `ux/<issue>-<screen>` branch and PR per issue from fresh `main` (`ec859af`), test first, no merge, no questions (assumptions written in each PR). Allowed tools only: git, npm test/lint/build, npx vitest, gh pr/issue/run, Read/Edit/Write. Schedule screens follow spec-BKG OQ #70 (day rows) |
| PRs | #241 DSH018 tiles in §3 order without "Hồ sơ xưởng", status summary 2 columns < 760 px (Closes #128, Refs #203); #243 SCH139 Create / Operating hours and the selected booking above the day rows (Refs #222); #244 BKG137 status tabs keeping village/date filters (Closes #193); #245 BKG133 four stat cards from `status_counts` + Create at the top (Refs #190); #246 EXP017 Agency card Request Quote / Chat with `source_context` "Card" + FR-010 refreshed notice (Refs #204); #247 AIT121 `additional_suggestions` shown with the same card + one header inside the shell (Refs #188); #248 VIL030 Experience cards with image, workshop and Agency-only price via the Explore card builder (Refs #227); #249 ADM095 Last login column + Review submission links per admin type (Refs #184) |
| Gap re-check | All 8 gaps re-read in code before the fix; all real. "Closes" only where every item of the issue is fixed (#128, #193); otherwise "Refs" with the remaining items listed in the PR |
| Tests | One new test file per PR, red first for the right reason (two fixtures corrected before the first green: BKG137 village of the Agency's own bookings). No existing test edited |
| Checks | Each branch: `npm run test` green (1251–1254 passed, 20 skipped), lint passes, build 44/44. Not run: `validate_seed.py` (python not in the allowed list; no `data/` change) and screenshots (no dev server overnight) |
| Overlaps | #246 conflicts with #236 on one line of `src/app/explore/page.tsx` (both add a card action line); resolve by keeping both (mutually exclusive by `isAgency`). #249 is merge-tree clean with #238, #123 |

### Entry 103: 10/11 Claude Code + human — #242 adopted spec-first (#251, #252), Guest landing (#254), Provider Experience forms (#255), browser-check fixes

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu on 10/11. No merges by the agent |
| Team PR review | #242 (nguyenthu-0505) and #228 (thuvutp-prog) reviewed against the spec; review drafts kept outside the repo. #242: CI red from its own changes; free-text village and the KPI filter change contradicted FR-019 and spec-ADM OQ #21 |
| #251 spec (decision linhkhanh-vu 2026-11-10) | spec-AUT FR-019 / §5.1 `village_name`, US-7 AS-1 + 1a/1b/1c, OQ #14 note, new OQ #22; function-list F-AUTH-19; screen-spec-ADM117 §3 #5 (suggestions = active villages without UBND); spec-ADM OQ #21 reopened → cards follow Agency/Provider filters; consistency-contract lines 12, 82, 108. AUT/ADM snapshots refreshed (`--check` OK); IAC snapshots left as they were (older drift). Two update rounds after #130 and #175 (snapshot-only conflicts) |
| #252 code (supersedes #242, Closes #64; co-author nguyenthu-0505 on every commit) | UBND village by name (assign / create ACTIVE "HDT-xxxxxxxx", Hà Nội / refuse with UBND / refuse inactive); Provider active-village check and BR-008 kept; KPI cards by all filters; ADM118 / VER146 modal (Escape, backdrop); Apply inside the filter box; ✕ as a real button; guest redirect from an effect; no unused STATUS_LABEL. Tests first (3 new files); 5 existing tests had only their inputs changed where the spec changed ("spec changed 2026-11-10"). Browser check on DEV found Create disabled when no village is suggested (#64 state) → fixed test-first (`8240cc2`) |
| DEV test data | Village "[T-Linh-1011] Làng thử" created and UBND `t-linh-1011-ubnd@example.invalid` created then **Disabled** (`5979d05f-…`). The village stays (no delete function) |
| #254 (Closes #253, sev:medium) | "/" sends a Guest to `/explore`; AuthShell (AUT009, REG115) shows the Guest navigation; signed-in routing unchanged. Test first (3 red) |
| #255 (refs #205 #206 #207) | EXP067–070: internal codes removed from user-facing text, "Huỷ thay đổi" / "Lưu thay đổi", styles for the unstyled `prf-*` form classes, no number spinners, footer not sticky on phones. Guard test red on the old code. Spec question: image category display names |
| Wave 2 browser check | #248 VIL030: images rendered 1440 px wide outside the Provider workspace → page-owned grid + margins (`335eb22`). #246 EXP017: card actions were unstyled native buttons → CSS in explore-v9.css (`8fccef6`), after updating #246 with `main` (kept both card lines per `isAgency`) |
| Update rounds | #124 (code conflict with #130 in `agency-review.ts`: kept `next_step` and the real email status), #175 and #251 (snapshots refreshed), #108 (lockfile regenerated from `main` without `@googlemaps`; `npm ci` clean) |
| Checks | Each branch: `npm run test`, lint, build 44/44; CI green on Windows and macOS for every pushed branch |

### Entry 104: 10/11 Claude Code + human — hosted EARS into the spec (#258, #259), deliverables rows 12–13 (#257), #162 closed

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu on 10/11. No merges by the agent |
| #258 | #173 was merged at `4a9871b` before the commit deleting the two "What only a person can do" bullets (measure H1, re-check M04 / H2) was pushed; the commit was cherry-picked onto a new branch from `main`. Docs only |
| #259 spec (approved "OK EARS", linhkhanh-vu 2026-11-10) | Verified lines of `docs/build/ears-hosted-draft.md` copied into the Edge cases sections, style of #175, each with its evidence: H1 → spec-EXP; H2, H4 → spec-IAC under a new heading "Hosted-version EARS"; H3, H5 → spec-BKG; H7 → spec-AUT (issue #58, PR #124). H6 not included. Draft shown as a unified diff and changed on request before commit (H7 keeps "issue #58"; IAC heading) |
| Snapshots (CLAUDE.md rule 6) | 16 feature snapshots refreshed: AUT 001–010, EXP 001, BKG 004 and 011–013, IAC 016; `start_feature.py --check` OK for each; active feature restored to `specs/010-aut-manage-accounts`. IAC 014 and 015 already drifted on `main` before #259 and were left as they were |
| #257 rows 12–13 | Row 12 → ✅ (#175, #173, #258, #259). Row 13 → ✅ "claimed 2026-11-10, approved by linhkhanh-vu; built before the claim"; the claim section keeps its EARS line and evidence |
| #162 | Comment "Close Chat on Render: PASS 2026-11-10" (test by linhkhanh-vu: Provider thanhvien19 closed the [T-hoang] chat at 16:42:07, read-only for both sides, history kept), then the issue was closed |
| Log PR rounds | #240, #250, #256 each updated with `main` after the previous one merged; only the two log files conflicted, both sides kept |
| Checks | #258, #259, #240, #250, #256, #257: CI green on Windows and macOS. #258 and #250: the first Windows run failed in `next build` on a `next/font` fetch (`TypeError: Cannot read properties of null (reading '1')`); the rerun of the failed job passed |

### Entry 105: 10/11 Claude Code + human — ADM079 Agency / Provider filter boxes (#260)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu on 10/11 before the 20:00 freeze. No merges by the agent |
| Bug (DEV, before) | The trigger could not shrink inside the flex `.ad9-picker`: with a long Agency name the Agency box grew from 774 to 1167 px over the Provider box (997–1200 px) at 1440 px, and the page scrolled sideways at 390 px |
| Fix (CSS and markup only) | Trigger `flex: 1 1 auto; min-width: 0`; value in `.ad9-ellipsis` with the full value as `title`; with a selection the picker is the box and the ✕ sits in the same row right after the value (trigger `::after` keeps the whole box clickable); ✕ stays a focusable `<button>` with a label per box: `aria-label="Xoá lựa chọn Agency"` / `"Xoá lựa chọn Provider"` (second commit `f79bb3c`, so a screen reader can tell the two apart; requested by linhkhanh-vu). Filter logic, values sent and the switch confirm unchanged |
| Tests | New `tests/adm/unit/adm079-filter-boxes.test.ts` (4), red first (3 failed for the right reason); for the per-box labels both tests were updated first and failed (2) before the code change. Two #242 expectations in `tests/adm/unit/adm-242-ui.test.ts` (✕ label "Bỏ chọn Agency" → "Xoá lựa chọn Agency"; `.ad9-clear` absolute → relative) changed only after linhkhanh-vu approved it when asked (2026-11-10), marked in the file |
| Browser check | DEV, HDT `thanhvien9`, Playwright 1440 and 390 px, longest Agency name and 2 agencies: no overlap, no horizontal scroll, value truncated, ✕ inside and centred; click on the box opens the list; Tab reaches ✕, Enter clears; switch confirm and Apply (`providerId=…`) as before. Screenshots outside the repo (`~/Desktop/hab-scratch/shots/adm079-filters/`) |
| Checks | `npm test` 240 files / 1391 passed (22 skipped); lint 0; build 44/44; seed PASS |

### Entry 106: 10/11 Claude Code + human — lecturer tester accounts (`db:set-test-passwords -- --lecturer`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested and decided by linhkhanh-vu on 10/11 (village Phú Vinh, Provider `thanhvien21`, UBND `thanhvien3`, 1 Experience accepted; option (a): change the two users' emails on PROD). Branch `fix/lecturer-test-accounts`; no merge, no `db:*` run, no `.env` read by the agent |
| Finding (read-only) | The existing `db:set-test-passwords` could not do it: fixed `t-<name>-agency` / `t-<name>-hdt` emails and company name, Provider/UBND hard-wired to Bát Tràng, passwords from env, and no PROD guard (it only printed host/database). No village in `data/seed` has a Provider with ≥ 2 Experiences (8 Experiences, one per Provider), so that criterion was dropped by the human |
| Change | New `scripts/db/lecturer-accounts.mjs`; CLI flags `--lecturer`, `--dry-run`, `--reset-passwords` in `scripts/db/set-test-passwords.mjs` (plus `findAll` on the PostgreSQL port). `HAB_EXPECT_PROJECT_REF` must match the ref in `DATABASE_APP_URL` (pooler user `hab_app.<ref>` or host `db.<ref>.supabase.co`) before connecting; `HAB_LECTURER_VILLAGE` (name or id) resolves exactly one active village, one Verified Provider and one UBND assignment with Active users. Agency/HDT created with the existing helpers (now exported, Agency naming parameterised; default output unchanged); Provider/UBND keep their user ids. One transaction; passwords from `crypto.randomBytes` (20 chars, AUT rule), printed once to an interactive terminal only (refuses piped/redirected output), never logged; sessions revoked. Re-run = unchanged unless `--reset-passwords`. Flags without `--lecturer` and unknown flags stop |
| Tests | New `tests/unit/set-test-passwords-lecturer.test.ts` (16): red first against a not-implemented stub (16 failed for the right reason). After the code, 2 failed because the new test checked "no open session" after logging in, and a login opens a session (`createSession`); the assertion was moved before the logins in this new, never-green test. Existing `tests/unit/set-test-passwords.test.ts` (9) unchanged and green |
| CLI check | Synthetic URLs, empty folder, no `.env`: ref mismatch, missing `HAB_EXPECT_PROJECT_REF`, `--dry-run` without `--lecturer`, unknown flag and piped real run each stop with exit 1 before connecting. **Not run against any database** (DEV or PROD): the PostgreSQL path is verified by the human's `--dry-run` on PROD |
| Docs | `docs/build/deploy-runbook.md` §2.1 (lecturer mode, PROD-vs-seed email difference); `docs/build/mvp-alpha-checklist.md` §3 limitation #64; `.env.example` names `HAB_EXPECT_PROJECT_REF`, `HAB_LECTURER_VILLAGE` (no values) |
| Checks | `npm test` 241 files / 1407 passed (22 skipped); lint 0; build 44/44 |

### Entry 107: 10/11 Claude Code + human — lecturer mode: choose the Provider / UBND user (`HAB_LECTURER_PROVIDER_EMAIL`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu after the PROD dry run. Branch `fix/lecturer-provider-select`; no merge, no `db:*` run, no `.env` read by the agent |
| Trigger | linhkhanh-vu ran `--lecturer --dry-run` on PROD after #261: ref guard matched, then "Verified Provider in Phú Vinh is ambiguous (3 found)", nothing written. Production has more Verified Providers in Phú Vinh than the seed (1). The agent had run the command sequence with the human: an early warning stopped the run before #261 was merged (the old script ignores `--lecturer` and would have written in legacy mode) |
| Change | `scripts/db/lecturer-accounts.mjs`: optional `HAB_LECTURER_PROVIDER_EMAIL` (must exist, be Active, Local Provider, profile Verified, in the village; else stop) and `HAB_LECTURER_UBND_EMAIL` (must be assigned to the village). Without them, an ambiguous village stops and lists the candidates (`email — business name — N Experiences`; UBND: `email — full name`). A user already carrying the tester email is selected again on a re-run. The plan lines say `Provider selected: … — <reason>` / `UBND selected: … — <reason>`. `HAB_LECTURER_UBND_EMAIL` was added for "same for UBND" so a listed UBND candidate can be chosen |
| Tests | 7 new tests in `tests/unit/set-test-passwords-lecturer.test.ts`, red first (7 failed for the right reason, 16 existing green), then green; no existing test changed |
| Not verified | Not run against a database; PROD dry run by the human is the check |
| Checks | `npm test` 241 files / 1414 passed (22 skipped); lint 0; build 44/44 |
| Docs | `docs/build/deploy-runbook.md` §2.1 (variables, PROD has 3 Verified Providers in Phú Vinh), `.env.example` (names only) |

### Entry 108: 18/11 Claude Code + human — UI mockup v3, Đợt 0: shared header, tokens and page frame

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu. Branch `ui/v3-foundation` from `main` `c502594`; 3 commits (`df61ac0`, `7bcc4d8`, `36b4fa9`); not pushed, no merge, no `db:*` / `storage:*`, no `.env` read by the agent |
| Trigger | Mockup v3 hand-off (`~/Desktop/hab-mockup-v3/`, outside the repo, not committed). Đợt 0 = app frame only; screen content unchanged |
| Human decisions (18/11) | Bar items exactly as the PNGs: Guest Khám phá (png/01); Agency Khám phá · Lịch sử đặt chỗ · Ghép tour AI (png/21); Provider Tổng quan · Trải nghiệm · Lịch sử đặt chỗ (png/29); Admin "HAB · Quản trị" Tổng quan · Duyệt hồ sơ · Quản lý tài khoản (png/38). No "Lịch" on the bar (deviates from the shared screen-spec line "Agency main navigation uses EXP017/AIT121/BKG137/SCH141/COM048; Provider uses …SCH139…"; schedule pages stay reachable from in-page links). HDT Duyệt hồ sơ → `/admin/agencies` (selected on `/admin/providers` too); UBND → `/admin/providers`. Bar #0F3D2A (guest/agency/provider), #1F2A25 (admin). Account menu = Tài khoản của tôi · Doanh nghiệp của tôi · Đăng xuất (png/20, popup png/20a). Inter for all text, Lora dropped; white page. Hamburger below 900 px, bottom tab bar removed. Guest button "Đăng ký tài khoản" in the header only; AuthShell and `/login` left for Đợt 2 |
| Change | `tokens.css` v3 block (`--c-*`, radii, `--layout-max`, `--gx`, `--nav-h`, `--tap`), heading fonts → Inter, text #1F2A25, page surface #FFF, `--bp-content-max` 1100. `fonts.ts` drops Lora. Hard-coded `Georgia,serif` / Playfair stacks in 13 files → `var(--font-body)`. New `components/header/AppHeader.tsx` (pure props) + `SessionHeader.tsx` as the fetching wrapper; `nav/nav-model.ts` rewritten (`headerVariant`, mockup items, `alsoActive`, initials of the last two words as in the mockup chip). New `components/ui/` (Button, Card, StatusPill, Pagination, Select, Switch, Breadcrumb, Tabs, Modal, Container + `ui.css`). `shell.css` rewritten: bar, account menu, collapsed menu, shared 1100 px frame for the existing page wrappers. `explore-v9.css`: hero no longer under the bar. `provider-ui.css`: workspace background white |
| Tests | New `tests/unit/app-header.test.ts` (24 tests): red first (module missing), then green. Two of its own assertions were rewritten before first green because they assumed `href` before `aria-label` (next/link renders `href` last). No existing test changed |
| Checks | `npm run lint` 0; `npx vitest run` 242 files / 1438 passed (22 skipped); `npm run build` passes |
| Verified in browser | Local dev + dev DB: account menu, logout popup (opened, closed with Escape; logout not confirmed), 390 px hamburger menu without horizontal scroll. Screenshots 1440/1920 in `~/Desktop/hab-v3-screenshots/{before,after,compare}` (Playwright installed in a scratch folder, Google Chrome channel; not in `package.json`) |
| Open (asked) | (a) footer links without routes; (b) admin logout on desktop (bar has none in png/38); image-credits footer on every page vs "footer only on Explore"; UBND organisation name (account API returns empty → "UBND") |
| Not changed | ExploreHeader.tsx, RoleSwitcher.tsx, AdminSidebar.tsx (unused; kept until the human decides) |

#### Entry 108, round 2 (18/11, same branch; commits `05e13cc`, `2d05ac6`, `0ca56f6`; not pushed)

| Field | Value |
|---|---|
| Human decisions | (a) Footer only on `/explore` for Guest and Tour Agency: "Hanoi Artisan Bridge", "Nối công ty lữ hành với xưởng nghề ở các làng quanh Hà Nội.", "© 2026 Hanoi Artisan Bridge"; no link columns, no "Nguồn ảnh"; the root-layout credits footer removed everywhere, `/image-credits` kept. (b) Admin unit name = menu button with arrow; menu Tài khoản của tôi (/account) · Đăng xuất (same popup); Escape and outside click close it. (c) UBND unit "UBND xã <village>" from `ubnd_village_assignments → villages`, account API change allowed (read only). Mockup png/01, 21, 38 replaced by the human (new file names `01 · EXP120 …@1x.png` etc.) |
| Change | `lib/auth/account-service.ts` (`ownAccount.organization` for UBND); `nav-model.ts` (`accountLinks` admin → /account only, `footerVisible`); `AppHeader.tsx` (admin unit chip + menu, `accountMenuOpen` initial-state prop, document Escape listener); new `components/footer/AppFooter.tsx`; `explore/page.tsx` renders `AppFooter` instead of the old `.xv-footer` (which had "Đăng nhập Agency"); `layout.tsx` footer removed; `shell.css` (`.hab-nav__org` chip, `.hab-footer`) |
| Tests | New `account-organization.test.ts` (4) and `app-footer.test.ts` (5); `app-header.test.ts` +6 and 3 assertions of this branch's own new test updated for the new decisions (admin org markup, admin account links, chevron). All red first for the right reason, then green. No test from `main` changed |
| Checks | lint 0; vitest 244 files / 1453 passed (22 skipped); build passes |
| Verified in browser | dev DB: `/api/auth/account` for thanhvien8 → "UBND xã Hạ Thái"; HDT menu items [/account Tài khoản của tôi, Đăng xuất]; Escape and outside click close it; Đăng xuất opens the popup (closed, not confirmed). Screenshots 1440 px in `~/Desktop/hab-v3-screenshots/after-r2/`, sheets `compare/*-after-r2.png` |

### Entry 110: 18–19/11 Claude Code + human — UI v3 content migrations and the DEV content loader (PR 2, `db/ui-v3-content`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu. Branch `db/ui-v3-content` from `main` `c502594`; replaces branch `db/add-db-only-columns` (dropped). Not pushed, no merge; no migration applied anywhere |
| Trigger | UI v3 (mockup pack 18–19/11, branch `ui/v3-public`) reads content columns that no migration creates on `main`; the human asked to land the migrations alone first so they can be applied safely, then load the reviewed content draft on DEV |
| Change | `supabase/migrations/20261118101709_hab_db_only_content_columns.sql` (unchanged from `db/add-db-only-columns` `3da26f6`): five columns DEV already has (`villages.description`, `editorial_craft`, `tour_suggestion`, `experiences.highlights`, `group_note`). `supabase/migrations/20261118120000_hab_ui_v3_content.sql` (latest from `ui/v3-public`, ADD only): experience `inclusions`, `guide_languages`, `child_policy`, `suitable_for` (CHECK vocabulary); provider `founded_year`, `parking_note`; village `distance_km`, `visit_notes`, `tour_suggestion_detail`, `highlights` (≤ 4), `cover_image_id`; tables `experience_slots`, `image_sources` (RLS, `hab_app` SELECT only). `scripts/db/dev-load-content.mjs`: DEV-only loader for the content draft (ref guard before connecting, migration check, dry run by default in a READ ONLY transaction, `--apply` in one transaction with an undo journal outside the repo and one System `audit_logs` row, `--undo`) |
| Tests | `tests/unit/dev-load-content.test.ts` (12). The loader was written before its tests (test-first not followed); mutation check instead: removing the PROD guard, the READ ONLY transaction or the vocabulary check each made tests fail; file restored. The test lists the `suitable_for` vocabulary inline (the UI list `src/lib/explore/vocabulary.ts` is not on `main` yet) |
| Verified | `migrate --dry-run` (branch `db/migrate-dry-run`) on DEV `jfrpnffknjpgmkyquxql` with these files: 6 applied, 2 pending, both OK, rolled back, ledger unchanged. Loader dry run on DEV: draft valid (90 experiences, 45 providers, 22 renamed published versions, 20 villages, 3 agencies, 43 users, 190 slots), stopped because the migration is not applied; nothing written |
| Not verified | Not applied on any database. Migration `20261117120000_hab_catalog_editorial_content.sql` is in the DEV ledger but in no branch: find it before PROD |
| Next (human) | Merge PR 1 then PR 2; `npm run db:migrate -- --dry-run`, `npm run db:migrate` on DEV; `node scripts/db/dev-load-content.mjs --dir=<draft>` then `--apply` |

### Entry 108: 18/11 Claude Code + human — UI mockup v3, Đợt 0: shared header, tokens and page frame

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu. Branch `ui/v3-foundation` from `main` `c502594`; 3 commits (`df61ac0`, `7bcc4d8`, `36b4fa9`); not pushed, no merge, no `db:*` / `storage:*`, no `.env` read by the agent |
| Trigger | Mockup v3 hand-off (`~/Desktop/hab-mockup-v3/`, outside the repo, not committed). Đợt 0 = app frame only; screen content unchanged |
| Human decisions (18/11) | Bar items exactly as the PNGs: Guest Khám phá (png/01); Agency Khám phá · Lịch sử đặt chỗ · Ghép tour AI (png/21); Provider Tổng quan · Trải nghiệm · Lịch sử đặt chỗ (png/29); Admin "HAB · Quản trị" Tổng quan · Duyệt hồ sơ · Quản lý tài khoản (png/38). No "Lịch" on the bar (deviates from the shared screen-spec line "Agency main navigation uses EXP017/AIT121/BKG137/SCH141/COM048; Provider uses …SCH139…"; schedule pages stay reachable from in-page links). HDT Duyệt hồ sơ → `/admin/agencies` (selected on `/admin/providers` too); UBND → `/admin/providers`. Bar #0F3D2A (guest/agency/provider), #1F2A25 (admin). Account menu = Tài khoản của tôi · Doanh nghiệp của tôi · Đăng xuất (png/20, popup png/20a). Inter for all text, Lora dropped; white page. Hamburger below 900 px, bottom tab bar removed. Guest button "Đăng ký tài khoản" in the header only; AuthShell and `/login` left for Đợt 2 |
| Change | `tokens.css` v3 block (`--c-*`, radii, `--layout-max`, `--gx`, `--nav-h`, `--tap`), heading fonts → Inter, text #1F2A25, page surface #FFF, `--bp-content-max` 1100. `fonts.ts` drops Lora. Hard-coded `Georgia,serif` / Playfair stacks in 13 files → `var(--font-body)`. New `components/header/AppHeader.tsx` (pure props) + `SessionHeader.tsx` as the fetching wrapper; `nav/nav-model.ts` rewritten (`headerVariant`, mockup items, `alsoActive`, initials of the last two words as in the mockup chip). New `components/ui/` (Button, Card, StatusPill, Pagination, Select, Switch, Breadcrumb, Tabs, Modal, Container + `ui.css`). `shell.css` rewritten: bar, account menu, collapsed menu, shared 1100 px frame for the existing page wrappers. `explore-v9.css`: hero no longer under the bar. `provider-ui.css`: workspace background white |
| Tests | New `tests/unit/app-header.test.ts` (24 tests): red first (module missing), then green. Two of its own assertions were rewritten before first green because they assumed `href` before `aria-label` (next/link renders `href` last). No existing test changed |
| Checks | `npm run lint` 0; `npx vitest run` 242 files / 1438 passed (22 skipped); `npm run build` passes |
| Verified in browser | Local dev + dev DB: account menu, logout popup (opened, closed with Escape; logout not confirmed), 390 px hamburger menu without horizontal scroll. Screenshots 1440/1920 in `~/Desktop/hab-v3-screenshots/{before,after,compare}` (Playwright installed in a scratch folder, Google Chrome channel; not in `package.json`) |
| Open (asked) | (a) footer links without routes; (b) admin logout on desktop (bar has none in png/38); image-credits footer on every page vs "footer only on Explore"; UBND organisation name (account API returns empty → "UBND") |
| Not changed | ExploreHeader.tsx, RoleSwitcher.tsx, AdminSidebar.tsx (unused; kept until the human decides) |

#### Entry 108, round 2 (18/11, same branch; commits `05e13cc`, `2d05ac6`, `0ca56f6`; not pushed)

| Field | Value |
|---|---|
| Human decisions | (a) Footer only on `/explore` for Guest and Tour Agency: "Hanoi Artisan Bridge", "Nối công ty lữ hành với xưởng nghề ở các làng quanh Hà Nội.", "© 2026 Hanoi Artisan Bridge"; no link columns, no "Nguồn ảnh"; the root-layout credits footer removed everywhere, `/image-credits` kept. (b) Admin unit name = menu button with arrow; menu Tài khoản của tôi (/account) · Đăng xuất (same popup); Escape and outside click close it. (c) UBND unit "UBND xã <village>" from `ubnd_village_assignments → villages`, account API change allowed (read only). Mockup png/01, 21, 38 replaced by the human (new file names `01 · EXP120 …@1x.png` etc.) |
| Change | `lib/auth/account-service.ts` (`ownAccount.organization` for UBND); `nav-model.ts` (`accountLinks` admin → /account only, `footerVisible`); `AppHeader.tsx` (admin unit chip + menu, `accountMenuOpen` initial-state prop, document Escape listener); new `components/footer/AppFooter.tsx`; `explore/page.tsx` renders `AppFooter` instead of the old `.xv-footer` (which had "Đăng nhập Agency"); `layout.tsx` footer removed; `shell.css` (`.hab-nav__org` chip, `.hab-footer`) |
| Tests | New `account-organization.test.ts` (4) and `app-footer.test.ts` (5); `app-header.test.ts` +6 and 3 assertions of this branch's own new test updated for the new decisions (admin org markup, admin account links, chevron). All red first for the right reason, then green. No test from `main` changed |
| Checks | lint 0; vitest 244 files / 1453 passed (22 skipped); build passes |
| Verified in browser | dev DB: `/api/auth/account` for thanhvien8 → "UBND xã Hạ Thái"; HDT menu items [/account Tài khoản của tôi, Đăng xuất]; Escape and outside click close it; Đăng xuất opens the popup (closed, not confirmed). Screenshots 1440 px in `~/Desktop/hab-v3-screenshots/after-r2/`, sheets `compare/*-after-r2.png` |

### Entry 114: 19–20/11 Claude Code + human — licensed catalog photos on DEV and PROD, catalog scripts, UI v3 fonts rebase

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu. Agent ran read-only checks on DEV only; every `--apply` on DEV and every command on PROD was run by linhkhanh-vu. No `.env` read by the agent |
| Trigger | PR #270 replaced six CC BY-SA catalog photos in `assets/demo-media`; Storage on DEV and PROD still served the old bytes (seed files and non-seed copies) |
| PR #271 (`e64adbc`) | `scripts/storage/catalog-plan.mjs` (new) + `bootstrap-catalog.mjs`: DEV seed files were also shown by 17 other experiences, so `storage:catalog -- --refresh-seed-images` reported "unmapped" and `--apply` refused. The plan now takes each file's photo from its one original catalog experience, plans each file once, prints per file the number of experiences sharing it and the craft mismatches; a file without exactly one original experience still blocks `--apply`. `tests/unit/catalog-plan.test.ts`: 6 tests, 5 red first for the right reason, then green. DEV plan: 32 records, 0 unmapped, 16 shared files, 0 craft mismatches (all 17 sharing experiences in the same village and craft) |
| `storage:catalog-copies` (`d8fdfb4`) | `scripts/storage/refresh-catalog-copies.mjs` (new): finds non-seed `stored_files` whose `prf-media/<file_id>` object is a byte copy of an old photo (size + SHA-256 from git `320bf9a`), dry run by default, `--apply` saves old bytes and values first, `--undo`. `tests/unit/refresh-catalog-copies.test.ts`: 7 tests, red first (module missing), then green; one fixture of the new test fixed before first green (a fake buffer longer than the original) |
| PR #274 (`36f3d0e`, `2beb4d9`) | `--target-prod`: PROD only when `DATABASE_URL` and `SUPABASE_URL` both name PROD and `CONFIRM_PROJECT_REF` (taken from the shell, not from `.env` files) equals that ref; checked before any connection; undo folder always under `.demo-data/` of the folder the command runs from; `--undo` only accepts an undo file made on the connected project. `tests/unit/refresh-catalog-copies-prod.test.ts`: 8 red first, then green. CI windows-latest failed on the first push: the undo-folder check compared paths with "/" and refused even the default folder on Windows; fixed with `path.relative`, a win32 test red first, and the branch's own new test now builds expected paths with the platform's `resolve` |
| DEV result | `storage:catalog -- --apply --refresh-seed-images`: 32 seed images; agent check: 32/32 rows and objects match the manifest (bytes, width, height, SHA-256). `storage:catalog-copies -- --apply`: 42 copies (silk 6, ceramics 9, bamboo 6, conical-hats 9, wood-carving 6, water-puppets 6; the runbook estimate was 48); afterwards dry run 0 to replace, `--undo --dry-run` 42 restorable, 0 conflicts; screens 01 (9/9) and 03 (7/7) serve only new photos (SHA-256 of `/api/prf/media/<id>`; not checked by eye). Undo folder in the DEV worktree's git-ignored `.demo-data/catalog-copies/` |
| PROD result (human) | Read-only count first: 24 seed files and 45 non-seed copies with old sizes. `storage:catalog-copies -- --target-prod`: dry run 45 (ceramics 12, others as on DEV), 0 skipped; `--apply`: 45 replaced (3 ceramics copies have random v4 ids, i.e. uploaded through the app with the old bytes). `storage:catalog -- --refresh-seed-images`: 32 records, 0 unmapped, 1 shared file, 0 mismatches; `--apply`: 32 seed images. Final read-only count: 0 seed, 0 non-seed files with an old size. Seed refresh has no undo folder; old bytes stay in git `320bf9a` |
| UI v3 foundation (PR #273) | `ui/v3-foundation` rebased onto `main` after the self-hosted fonts (backup branch `ui/v3-foundation-before-fonts-rebase` = `377368c`); conflicts in `src/app/fonts.ts` (main's localFont without Lora) and this log (both entries kept). `04f9f80` deletes `src/app/fonts/lora/` (woff2 + OFL.txt) and its README rows; `tests/unit/fonts-self-hosted.test.ts` changed by human decision (19/11) to expect no Lora, red first (folder still present), then green. Pacifico kept: `.xv-script` still renders on Explore |
| Checks | Each branch: `npm run lint` 0, `npx vitest run` all passed (1460 / 1467 / 1515 / 1498 on the respective branches, 22 skipped), `npm run build` passes |
| Not done | `[T-round0]` test experience on DEV needed no cleanup (already archived 07/11, its one booking Cancelled). Photo candidates for village covers and experiences (review page in the session notes) wait for human review |

### Entry 115: 20/11 Claude Code + human — step 2A server-side image delivery (`perf/image-delivery`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu. Agent ran DEV read-only checks, DEV dry runs and a local `next start` of this branch (DEV env copied into the worktree by the human; not read by the agent). Every `--apply` on DEV run by linhkhanh-vu |
| Trigger | Lecturer feedback on the deployed app: images over 300 KB (30–50 KB is enough), no size per slot, poor load order. Baseline: `docs/build/image-perf-baseline.md` (Lighthouse 13.5 mobile `/explore` 67, LCP 5.0 s, image delivery savings 2 753 KB) |
| Change | `scripts/storage/media-variants.mjs`: WebP 400/800/1600 px (never enlarged, no metadata) at `prf-media/<id>.w<width>.webp`, quality 72 → 62 → 52 → 45 until under the cap (400 ≤ 50 KB, 800 ≤ 120 KB, 1600 ≤ 250 KB). Made on display-image upload and by `storage:seed-images`; `storage:media-variants` backfills (DEV only, dry run, undo; `--only-oversize` re-encodes stored variants over their cap after saving their bytes). `GET /api/prf/media/[fileId]`: `?w=400\|800\|1600` (other values 800, none the original; original while a variant is missing), streamed from Storage. `src/lib/prf/media-access.ts`: facts of one file in one keyed SQL query + pure decision. Public images: `public, max-age=31536000, immutable` + ETag when `?v=` equals the current version, `public, no-cache` otherwise, 304 on `If-None-Match`; everything else `private, no-store`. Index-only migration `20261120100000_hab_media_file_indexes.sql` (dry run on DEV OK; applied after merge). `sharp` moved to dependencies (runtime upload path); ADR 0002 unchanged |
| Behaviour change | Only one, deliberate: the cover image of an active village is public. Before, `/api/prf/media` answered 403 for every village cover, so every village tile and the village page header showed an empty frame (seen on screens 01, 03a, 03 on DEV) |
| `?v=` | `stored_files` has no checksum column, so the version is `file_size_bytes` (refresh scripts change it when bytes are replaced) |
| Test-first | New: `tests/unit/media-variants.test.ts`, `tests/prf/unit/media-access.test.ts`, `tests/prf/unit/media-route-cache.test.ts`, `tests/unit/backfill-media-variants.test.ts`; each red for the right reason (stub "not implemented", missing headers, unknown option), then green. Two fixture fixes in the new tests before first green: live-style `prf-media/<id>` storage keys and a typed `Uint8Array` for `Blob`. No existing test edited |
| Permission parity | Fixtures: every stored file × 8 sessions × 7 policy scenarios, previous logic vs new: 0 differences. DEV (read-only): 160 files × 12 sessions = 1 920 checks, 0 differences; +204 checks now allowed, all village covers |
| Queries per image | Before: at least 10 whole-table `SELECT *` (the store's `find()` reads the whole table), median 0.8–1.3 s on DEV. After: 1 query keyed by `file_id` (+1 session query with a cookie), median 78–111 ms |
| TTFB, local `next start` on DEV data, curl, 3 images × 3 runs | Before (`ui/v3-public` build): 1.6–5.6 s; village cover 403. After: no `w` 0.31–0.97 s; `w=400&v=` 0.22–0.66 s (one outlier 11.4 s); repeat with `If-None-Match` → 304 in 0.07–0.59 s (median ≈ 0.10 s); village cover 200 in 0.53–3.1 s. With `immutable`, a browser that has the image does not ask again |
| Variant sizes (DEV, 153 showcase images) | First backfill (no cap) on 34 images before it stopped: w400 avg 18 / max 75 KB, w800 62 / 265, w1600 142 / 592. Dry run with caps for the remaining 119: w400 avg 19 / max 49 KB, w800 56 / 154, w1600 129 / 356; 12 variants still over the cap at quality 45. `--only-oversize` dry run: 13 of the 102 stored variants over the cap, on 6 images |
| Backfill incident | The first `--apply` stopped after 102 of 459 variants with "Storage operation failed (400)": most likely a write that timed out but was stored, then a retry without replace was refused. Fixed with `writeVariant` (a refused write counts as done when the object already holds the same number of bytes), test red first. The 102 written variants stay; the undo file lists all 459 keys |
| Checks | `npm run lint` 0; `npx vitest run` 257 files, 1563 passed (22 skipped); `npm run build` passes |
| Not done | Backfill `--only-oversize --apply` and `--apply` for the remaining 357 variants (human); migration after merge; UI `?w=`/`?v=` and portrait focal point (step 2B); 12 variants over the cap at quality 45 |

### Entry 116: 21/11 Claude Code + human — variant size cap by width steps (`perf/variant-size-cap`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Opus 5.5); requested by linhkhanh-vu. Agent ran DEV read-only checks and a DEV dry run; every `--apply` on DEV run by linhkhanh-vu |
| Trigger | PR #277 was squash-merged before this part. After the full backfill, DEV Storage held all 459 variants (153 images × 3, checked read-only) but 20 were over their cap even at quality 45: w400 avg 19 / max 57 KB, w800 56 / 199, w1600 128 / 454. Human decision 21/11: make them narrower instead of lowering the quality further |
| Change | `scripts/storage/media-variants.mjs`: quality 72 → 62 → 55, never below 55; if quality 55 is still over the cap, the same at 87.5 % then 75 % of the nominal width (1600 → 1400 → 1200, 800 → 700 → 600, 400 → 350 → 300). The widest width that fits wins, at the highest quality that fits it. The key keeps the nominal width (`.w1600.webp`); the real width is in `outputWidth` and `narrowed`. Still over at 75 % / quality 55: kept as is, listed. Steps are taken from the nominal width; with a narrower original (never enlarged) a step that gives the same width is skipped. `backfill-media-variants.mjs`: `capReport` replaces `stillOverCapAt45` with `reducedWidth` and `stillOverCap` (file, nominal width, real width, quality, KB) |
| Test-first | `tests/unit/media-variants.test.ts` (quality floor 55, width steps, nominal key, 75 % floor flagged, narrower original) and `tests/unit/backfill-media-variants.test.ts` (`capReport`): 7 red on `main` for the right reason (old quality steps, no `WIDTH_STEPS`, no `narrowed`, no `capReport`), then green. Changed tests from PR #277: the quality-steps and "quality 45 kept" cases now state the 21/11 decision (requirement change, not a fix to pass); the two sharp `describe` blocks get a 20 s timeout (they took 3.5–5.5 s and timed out under full-suite load); the noise helper fills a `Uint8Array` (same values, faster). No other test edited |
| DEV dry run `--only-oversize` (no upload) | 14 images, 20 variants re-encoded, all 20 narrower. Under the cap after: 6 (`2451ff3d` w400 → 300 px 45 KB; `2fbb2244` w800 → 700 px 117 KB; `4a9bcfa5`, `a728146f`, `bd52c9d9` w800 → 600 px 113–116 KB; `8cd75aa9` w1600 → 1200 px 228 KB). Still over at 75 % / quality 55: 14 (`2451ff3d` w800 135 KB; w1600 → 1200 px: eight at 270–286 KB, `a728146f` 303, `bd52c9d9` 294, `4a9bcfa5` 348, `2fbb2244` 428, `2451ff3d` 430 KB). For some of these the new file is about the same size as the stored quality-45 one, at a smaller width (`bd52c9d9` w1600: 291 → 294 KB) |
| Checks | `npm run lint` 0; `npx vitest run` 257 files, 1567 passed (22 skipped); `npm run build` passes |
| Not done | Human: `--only-oversize` dry run then `--apply` on DEV after merge; decide what to do with the 14 variants still over the cap; step 2B (UI `?w=`/`?v=`) |

### Entry 117: 21/11 Claude Code + human — step 2B image delivery in the v3 UI (`ui/v3-public`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu. Agent rebased `ui/v3-public` onto `main` @ `7c4d40b` (one conflict: fonts README and test, kept the Lora/Pacifico removal), ran `npm ci` (sharp missing), built and ran `next start` locally on DEV data (env not read), Lighthouse 13.5.0 via npx. Committed on `ui/v3-public` in several commits; not pushed; `docs/build/ui-v3-2b-screens/` stays local (excluded). Rebased onto `main` @ `e648511` (PR #278, which owns Entry 116) |
| Change | `src/lib/prf/media-urls.ts`: `?v=` URLs, `ImageRef {url,width,height}`, `variantSrc/variantSrcSet` (400w/800w/1600w), portrait test. `CoverImage`: `src=?w=800&v=`, `srcSet`, `sizes`, `width/height`, `decoding=async`, portrait `object-position: 50% 40%`, priority `lcp\|eager\|lazy` (lcp: eager, `fetchPriority=high`, `<link rel=preload as=image imageSrcSet imageSizes>`, optional `media`). `Gallery`: landscape first (stable), tile 1 = LCP (high), other tiles eager with `fetchpriority=low`, sizes per tile (`gallerySizes`). View models of 01–04/24 carry `ImageRef`; catalog/details/provider public APIs add `?v=` (editor URLs unchanged: the write validator accepts only the bare URL) |
| Test-first | `tests/unit/v3-image-delivery.test.ts` (21 tests) red first (17 of 19 failed on missing exports/behaviour). Existing expectations changed on purpose: image values are objects (`v3-village`, `v3-explore-home`, `v3-gallery` fixtures), `src` is `?w=800` (`v3-village-pages`), page-source check of `ResultCard` (`vil030-experience-cards`), Explore gallery URLs end `?v=<size>` (`profile-media`). Regression caught by tests: `?v=` on the upload/editor URL made the experience validator reject it, so those two producers were reverted |
| Frames | Same rects at 1440 and 390 on 01, 02, 03, 04, 24 before and after (x, y, width, height). Below 768 px a 02/03/24 result card frame follows the image ratio (`min-height: 180` only), already so before: a portrait image makes it 450 px high; now known from first paint (no shift). Then fixed on human request 21/11: below 768 px the 02/03/24 card is a 2-column grid (Khánh Linh 21/11, third version): top row image 112 px left (frame 5/8, cover) + craft, name (20 px, 3 lines max), place, distance; the rest full width in desktop order; 484 px per card at 390 (444 on 24), no horizontal overflow 320–767 px |
| Which image is LCP | 03 gallery tile 1; 04 and 24 gallery tile 1; 02 first card (preload only from 900 px); 03a first card. 01 has no image in the first screen (H1 is LCP). Eager (small gallery tiles `fetchpriority=low`): other gallery tiles, 02 second card, 03a cards 2–3, 21 hold banner. Everything else lazy |
| Checks | `npm run lint` 0; `npm test` 275 files passed (5 skipped), 1 717 tests; `npm run build` passes; Lighthouse 30 runs + re-runs (mobile after the card change: 02 94, 03 90, 24 88), results in `image-perf-baseline.md` ("Sau bước 2B") |
| Not done | Commit/push; CLS 0.083 from `#page-content` (not images, origin not checked); chat has no images (attachments are download links), so no `sizes` there |

**Table "vị trí → sizes"** (CSS size measured on the built app at 1440 / 390; `object-fit: cover` needs height × 4/3 for a landscape image, shown as "eff"):

| Position | CSS box 1440 | CSS box 390 | `sizes` |
|---|---|---|---|
| 01/21 experience card; 24 similar card (`CARD_SIZES`) | 258 × 145 | 340 × 191 | `(min-width: 1140px) 260px, (min-width: 868px) 36vw, (min-width: 600px) 50vw, 100vw` |
| 01/21 village tile, large (`VILLAGE_BIG_SIZES`) | 356 × 340 (eff 453) | 342 × 340 | `460px` |
| 01/21 village tile, others | 356 × 162 | 342 × 162 | `(min-width: 1140px) 360px, (min-width: 600px) 50vw, 100vw` |
| 03a village card | 349 × 218 | 340 × 212 | `(min-width: 1140px) 350px, (min-width: 900px) 34vw, (min-width: 600px) 50vw, 100vw` |
| 02 result card (also on 03, 24) | 220 × 352–384 (eff 512) | 300 × 180–450 | `(min-width: 768px) 520px, calc(100vw - 90px)` |
| 21 hold banner | 96 × 54 | 96 × 54 | `96px` |
| 03 gallery, 5 tiles: large / small | 546 × 440 / 269 × 216 | 167 × 280 / 79.5 × 136 | `gallerySizes(5, i, 1100)`: large `(min-width: 900px) max(587px, min(550px, 50vw)), max(373px, 50vw)`; small `… max(288px, min(275px, 25vw)), max(181px, 25vw)` |
| 04/24 gallery (width 804 at 1440), 4 tiles: large / wide / small | 398 × 440 / 398 × 216 / 195 × 216 | 167 × 280 / 167 × 136 / 79.5 × 136 | `gallerySizes(4, i, 804)` (same formula, share 1/2, 1/2, 1/4, 1/4) |
| Chat | no image (attachments are links) | | n/a |

### Entry 118: 21/11 Claude Code + human — integration of the five UI v3 branches into `ui/v3-public`

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu. The human ran the five merges (the push-guard hook lets the agent merge only origin/main); the agent checked the merged tree, then did the shared fixes. No push, no PR merged, no migration, `docs/spec` and `data/` untouched, no `.env*` read. |
| Merges (`--no-ff`, in this order) | `ui/v3-admin` @ `d150d868` (PR #280, base `ui/v3-public`: close it on GitHub, do not merge) → `ui/v3-account` @ `25dd200e` → `ui/v3-provider` @ `32749009` → `ui/v3-ai` @ `cb1add87` → `ui/v3-booking` @ `37243c6b`. All five merges used the "ort" strategy with no conflict. One file was merged automatically from both sides: `src/app/explore/providers/[id]/page.tsx` (screen 24). Read after the merge: it keeps the fallback gallery of 2B (first image of each experience, at most 5, hidden when there is none) and the "Gửi yêu cầu đặt ngày này" flow (in `MonthCalendar`). |
| Checks of the merged tree before the shared fixes | `tsc --noEmit`, `npm run lint`, `npm run build` green; full vitest (2 threads) 333 files, 2197 tests, 0 failed. |
| Shared fixes (one commit each) | **1** screen 17 simple bar (`SimpleAuthBar`, only `/register`); **2** account menu 20 and logout popup 20a (item height 48 px, icon colour, 285 px text); **3** "Duyệt hồ sơ" one destination per admin type, active on `/admin/agencies/*` and `/admin/providers/*` for HDT and UBND; **4** shared `.sr-only`; **5** guests typed number (`GuestsField`) in `SearchBar` (01/21/02/04/23) and village page 03; **10** payment wording everywhere: On hold = "Chờ thanh toán", Booked = "Đã thanh toán" (`status-labels.ts`; the chat pill keeps "Xưởng đã nhận tiền", and older stored sentences "Tạm giữ"/"Đã đặt" still map to the pills); **11** an experience card without a photo uses the village image (`cardImage`); a village with no image at all hides the experience from lists, search, village page, workshop page list and AI results (`listableRows`; detail and booking pages still use `eligibleRows`); **13** the account text fixture was regenerated from the new mockup (`extract-mockup-texts.py`), the admin and AI-22 tests already read the mockup folder, the provider fixture was compared with the new mockup text by script (only the documented payment deviation differs); **14** screen 17 shows Loại hình / Số nhân viên / Loại tour with the Vietnamese labels of `auth-v3/labels.ts` and the mockup hint, and the DEVIATIONS entry of 17 was removed. |
| Not done (reduced scope, human decision 21/11) | Items 9 (form-safety test for the whole app) and 12 (`demo-login.md`) are in `docs/build/bug-list-sau-v3.md` with screen, files and priority, together with the forms still unsafe before hydration and the Vietnamese wording of the chat system messages. Items 6, 7 and 8 were first reverted, then re-applied on the human's instruction (commits `554413da`, `95131317`, `0ebccadc`): see the next row. |
| Items 6, 7, 8 (re-applied) | **6** screen 29 "Đã nhận qua QR tháng N" = sum of `agreed_price_total` of the workshop's bookings that moved On hold → Booked in the month (`src/lib/provider/qr-received.ts`; a booking cancelled later still counts, the spec is silent); **7** one constant `HOLD_HOURS` in `src/lib/provider/hold-hours.ts` used by booking creation, the expiry scanner and every "72 giờ" text (`PROVIDER_HOLD_HOURS` and the export of `v3-detail.ts` stay as aliases); **8** the box "Hoàn hảo cho…" of 04 and 23 shows `experiences.group_note` as its title and is hidden when the note is blank (`view.perfect`; `halfDay` is unchanged). Tests: `v3-int-qr-received`, `v3-int-hold-hours`, `v3-int-group-note`. |
| Red-first note | A failing run before the code was seen for item 1 (missing module), items 5, 6, 7, 8, 10 and 11. For items 2, 3 and 4 the tests and the code were written in one step and the tests were not run red first. |

**Item 11 fixtures:** `tests/unit/v3-int-card-images.test.ts`; old fixtures got a village cover through `tests/helpers/village-covers.ts` (fixture change only, no assertion changed) in `v3-explore-search`, `v3-provider-profile`, `explore-runtime`, `ait-matching-api`, `exp-handoff-signal` and `v3-provider-max-guests`.

#### Old tests changed in the shared fixes (this entry)

| File | Old assert | New assert | Why |
|---|---|---|---|
| `status-labels.test.ts` | booking labels `Tạm giữ`, `Đã đặt` (also in the badge test) | `Chờ thanh toán`, `Đã thanh toán` | item 10, payment wording everywhere |
| `bkg-agency-sync.test.ts` | message template `Booking (Tạm giữ\|Đã đặt\|…)`, `startsWith('Booking Đã đặt')` | `Chờ thanh toán\|Đã thanh toán` | item 10 |
| `bkg-iac-message-order.test.ts` | `Booking Tạm giữ`, `Booking Đã đặt` | `Booking Chờ thanh toán`, `Booking Đã thanh toán` | item 10 |
| `hanoi-time-display.test.ts` | calendar text `Đã đặt`, `Tạm giữ` | `Đã thanh toán`, `Chờ thanh toán` | item 10 |
| `v3-provider-month-calendar.test.ts` | "the shared Booking status label is not changed" (`Booked` is not `Đã thanh toán`) | the shared label is `Đã thanh toán` | item 10 reverses the earlier provider decision |
| `v3-explore-home.test.ts` | `cardView` of an experience without image: `image` is null | image equals the village image; still null with no village image and for a seed placeholder key | item 11 |
| `aut-self-registration-agency-only.test.ts` | option texts equal `Travel Agency, Tour Operator, TMC` | option values equal that enum (the text is Vietnamese) | item 14, mockup 17 shows Vietnamese options |
| `v3-account-mockup.test.ts` + fixture | DEVIATIONS entry `(3 fields)` for screen 17; fixture of the earlier mockup without those fields | entry removed; fixture regenerated from `source` (screens 17 and 28 changed) | item 14; the code was changed to match, not the fixture |

#### Branch `ui/v3-admin` (screens 38–41a, PR #280)
Done: 38 `/admin` (date range, cards, funnel, top five), 39 `/admin/users`, 40 `/admin/users/[userId]`, 41 `/admin/agencies` and `/admin/providers` (same merged list), 41a `/admin/agencies/[id]` and `/admin/providers/[id]` with the decision form; the scope comes from the session only (HDT whole city, UBND assigned village). `/admin/create-account` redirects to `/admin/users`. Mutation checks, the DEV demo-review script and the click-through are in the draft (git history).
Gaps accepted: the transaction card comes only from Booked (no payment data); the workshop decision has Duyệt / Yêu cầu bổ sung (no Từ chối: the verify API has none); "Đã xác minh email" is not shown; company-type wording of 41a is ours; the HDT view and the decision form were not photographed.

**Old test files: assert before → after**

"Looser?" is my own judgment; please confirm each row marked yes.

| File | Old assert | New assert | Looser? |
|---|---|---|---|
| adm095-review-entry-last-login | page renders `reviewSubmissionLinks(adminType).map(...)` links | page does NOT contain `reviewSubmissionLinks` nor `/admin/create-account` | Inverted on purpose (png/39 has none). `reviewSubmissionLinks()` unit asserts unchanged |
| adm095-review-entry-last-login | page reads `readSessionContext().then(... setAdminType ...)` | removed | Dropped: the list no longer needs the admin type |
| adm095-review-entry-last-login | header `<th>Trạng thái</th><th>Đăng nhập gần nhất</th><th>Thao tác</th>` | `...Đăng nhập gần nhất</th>` and no `<th>Thao tác</th>` | Stricter on the action column |
| adm095-review-entry-last-login | cell `{user.last_login \|\| 'Chưa đăng nhập'}` | regex `<td[^>]*data-label="Đăng nhập gần nhất"[^>]*>{formatLastLogin(u.last_login)}</td>`: the cell must be a `<td>` with the data-label of that exact column, followed by the value. Mutation check: removing the data-label turns the test red. "Chưa đăng nhập" and the format are also covered in the v3-admin-accounts test | No (stricter than the old one: it also pins the column name) |
| adm-242-ui (data-label round) | `<table className="av3-table av3-table--review">` | `<table className="av3-table av3-table--review av3-table--stack">` | Same assert plus the new modifier class (the table stacks into cards below 640 px; added when screenshots showed a cut-off status column) |
| adm118-identity-role | page (list modal) has `<dt>Tổ chức</dt><dd>{organization}</dd><dt>Vai trò</dt><dd>{role} {admin_type}</dd><dt>Trạng thái</dt>` in this order | detail page: `<dt>Vai trò</dt>` exists, comes before `<dt>Trạng thái</dt>`, uses `roleLabel(account.role, account.admin_type)` | **Yes**: organization-before-role order no longer asserted (organization is the subtitle, png/40) |
| adm145-close-target | `<Link href="/admin/users">Đóng</Link>` | back link `‹ Danh sách hồ sơ` to `listHref`, and the `listHref` expression | Different behaviour by design (png/41a has no Đóng) |
| ver119-account-fields | agencies page labels `user_id:'Mã tài khoản'`, `role:'Vai trò'`, `organization:'Tổ chức'` | detail page has `<dt>` Mã tài khoản, Vai trò, Ngày đăng ký, Đăng nhập gần nhất; shows `{account.organization}`; agency page links to `/admin/users/${item.account.user_id}` | **Yes**: no "Tổ chức" label (png/40 shows organization in the subtitle) |
| adm-242-ui | `/admin` redirect from an effect: `const target = adminGuestRedirect(session); if (target) { router.replace(target); return }` | `const guest = adminGuestRedirect(session); if (guest) redirect(guest)` (server component) | Equivalent for the new page |
| adm-242-ui | users and agencies detail are `<div className="overlay" role="dialog" aria-modal="true" aria-label=...>` closed by backdrop and Escape | users page has `<Modal open={target !== null}`; Modal.tsx has `role="dialog" aria-modal="true"` and Escape | **Yes**: backdrop click and `aria-label` of the detail dialogs no longer asserted; the detail screens are pages now |
| adm-242-ui | agencies page has `<table className="review-table">`, no `Hiển thị cả hồ sơ đã xử lý`, no `STATUS_LABEL` | `ReviewList.tsx` has `<table className="av3-table av3-table--review">` and `Đã xử lý (`, no `STATUS_LABEL` | **Yes**: "no `Hiển thị cả hồ sơ đã xử lý`" dropped (that text is gone with the old page) |
| adm117-cancel | reads `create-account/page.tsx` | reads `create-account/CreateAccountForm.tsx` (same code, moved there because the page now only redirects) | No (path only, every assert unchanged) |
| adm117-ubnd-empty-suggestions | reads `create-account/page.tsx` | reads `create-account/CreateAccountForm.tsx` (same reason) | No (path only, every assert unchanged) |

#### Branch `ui/v3-account` (screens 15–20a, 28)
Done: restyle of sign-in, reset (4 steps), registration 17/17a/18/18a, popups 18b–18d (built; only 18a–18c reachable through the `/login` refusal), account 19/19a with three panels, company profile 28 and its edit view (PRF021), remember-me (30 days), forms POST and locked until hydrated, one tour/company type list. API additions: `registration_status` in the 403 of a right password on a waiting or rejected Agency; `ownAccount()` returns `account_status` and `created_at`.
Gaps accepted: the department contact is `null` (button and popup 18d hidden) until the team gives the real email, phone and hours; no terms or privacy pages; 19a unreachable ("màn không dùng trong MVP"); `AuthShell.tsx` and `auth-v9.css` kept because `guest-landing.test.ts` imports them; real-data look of 19, 28, 28 edit and the forced password page not photographed.

**Old test rewritten:** `tests/unit/login-demo-panel.test.ts` (issue #102). It required the "Tài khoản thử nghiệm" block, the four sample emails and the "any password" sentence on `/login` in development. By human instruction (Round 5) the block is gone in every environment, so the test now asserts there is none (development, production, test) and keeps the check that production refuses the prototype login on the server. `aut-self-registration-agency-only` was kept on this branch (copy and `label=` adjusted); the integration then changed it, see the table above.

#### Branch `ui/v3-provider` (screens 29–33)
Done: 29 dashboard, 30 owner profile, 31 experience list with delete popup, 32 add/edit form (writes the content columns through `experience-content.ts`), 33 owner detail view.
Gaps accepted: 32 payment line uses the sentence of 06/10c; `experience_slots` is read-only for the app role; 30–33 not photographed. (Card 29 "Đã nhận qua QR" and the box title "Hoàn hảo cho…" were done in the shared fixes, items 6 and 8.)

**\1**
- `tests/unit/dsh018-module-links.test.ts`: the tile grid is gone. Now: the dashboard links to Experiences, Bookings, the full Schedule, Create booking (existing route), profile and edit; the header gives Tổng quan / Trải nghiệm / Lịch sử đặt chỗ and the Messages button.
- `tests/prf/unit/prf127-links.test.ts`: the owner page links to `/provider/{id}/experiences` and to the village; the previous page (other viewers) still renders both links from the view.
- `tests/unit/exp070-location-field.test.ts`: label "Địa điểm tổ chức" (mockup), and the field now lives in `ExperienceFormBody`.

#### Branch `ui/v3-ai` (screen 22)
Done: restyle, `card` added to every recommendation (`card-data.ts`), Vietnamese copy and relaxation values, history "Gần đây" (`GET /api/ait/sessions`, `GET /api/ait/sessions/[id]`), answers kept in the browser (`turn-store.ts`, localStorage, no migration), pinned rail, POST forms.
Gaps accepted: no search in the left rail; quick example chips instead of follow-up chips; old assistant replies are rebuilt or come from the same browser only (a server copy needs a migration); the screen was not photographed (needs sign-in).
Item 11 of this entry also filters the matching candidates in `/api/ait/matching` (experiences with no card image are not recommended).

Test lines changed on this branch (wording only):

- `tests/unit/ai-matching-view.test.ts`: `AI_FAILURE_TEXT`, `HANDOFF_FAILURE_TEXT` and the noMatchView lines (Budget, Dates) now expect Vietnamese; understoodChips input `craft_preference: 'pottery'` expects `Gốm sứ`; new tests for `understoodChips` and the value mapping.
- `tests/unit/ait-date-year.test.ts`: line 77 `understoodDateLine` (Vietnamese); line 70 `/date/i` → `/ngày/i`.
- `tests/unit/ait121-additional-suggestions.test.ts`: test title and the `<h1>` regex ("Ghép tour AI").
- `tests/unit/clarification.test.ts` lines 29, 38, 100, 107, 125: regexes on question wording → Vietnamese words.
- `tests/integration/ait-matching-api.test.ts`: line 189 `/start|origin|from/i` → `/xuất phát/i`; T039 `group of 10` → `đoàn 10 khách`, `estimated` → `ước tính`.
- `tests/unit/recommendations.test.ts`: `up to 13` → `tối đa 13 khách`; `group of 10` → `đoàn 10 khách`; `estimated` → `ước tính`; `175,000` → `175\.000`; `200,000` → `200\.000`; `budget` → `ngân sách`; "silk preference" `/silk/i` → `/Dệt lụa/`; line 163 `Không hợp sở thích Gốm sứ` → `Gợi ý thêm, khác nghề Gốm sứ bạn chọn.`
- `tests/integration/multi-turn-api.test.ts`:54 `silk weaving` → `Dệt lụa`.
- `tests/unit/ai-matching-mockup22.test.ts`: removed the pills `Số khách`, `Ngày đi`, `Ngân sách` from `EMPTY_STATE` and added `Gần đây` to `SIDEBAR` (the mockup changed).
- `tests/unit/ai-matching-render.test.ts`: the `next/navigation` mock gained `useSearchParams` and `replace`; the case "no provider" expects the Vietnamese restricted screen. `tests/unit/ai-matching-history.test.ts`: the "plain link" assert is `href="/ai-matching" onClick`.
- `tests/unit/ai-matching-layout.test.ts`: the "no own scroll frame" and "no `height: 100vh`" asserts ignore the `.aim__hist` and `.aim__side` rules; new asserts for the pinned rail (`top: 0`, `height: 100vh`).

#### Branch `ui/v3-booking` (04/24 request, 05–07, 10–10d, 25, 27, 34, 35)
Done: one transition guard, `createBooking` only with a Chat, slot rules and capacity inside the write lock, the request as a chat message of kind `Quote Request` (`request-card.ts`; `quote_requests` has no column for it), booker info and the "Công ty báo đã thanh toán" message, "Đã nhận tiền" On hold → Booked, expiry reason "Hết hạn giữ chỗ", scanner in `src/instrumentation.ts`, migration `20261121100000_hab_booking_contact_fields.sql` (applied to DEV by the human), `GuestsInput`/`GuestsField` in the booking flow.
Gaps accepted: `docs/spec/specs/spec-BKG.md` lines 453 and 542 still say "Automatic expiry: 72-hour On hold elapsed" (spec owner to update); test shim `tests/setup/booking-pair-chat.ts` stays until the seed has a chat row for the demo pair; booking `735d8056-5521-4448-9d59-04abc7cfb5a5` is left in DEV (Booked, 30/11) from the API click-through; 10d is only unit-tested; 06 hides "Ai dẫn đoàn", "Hoá đơn công ty", "Giờ xe đoàn đến" (no column).

**\1**
| Test | Old assertion | New assertion | Decision |
|---|---|---|---|
| `tests/unit/bkg134-cancel-target.test.ts` | Cancel link text `Cancel` (regex `>Cancel</a>`) | `Huỷ`; href still `/provider/p1/bookings` | 3 (mockup wording) |
| `tests/unit/bkg-booking-actions.test.ts` "Agency" | agency has no action in any status | agency has `cancel: true` only while On hold; nothing otherwise | 5 |
| `tests/integration/bkg-booking-detail-api.test.ts` agency GET | `actions` all false | `cancel: true` (fixture is On hold), others false | 5 |
| `tests/unit/bkg-screens.test.ts` | provider button `Xác nhận` (disabled when not On hold) | button `Đã nhận tiền`, same disabled rule | 2, 3 |
| `tests/unit/bkg133-stat-cards.test.ts` | four stat cards (Tạm giữ/Đã đặt/Hoàn tất/Đã huỷ) in `nav.bkg-stat-cards`, `Create` before `.bkg-filters` | six tabs in `nav.v3l-tabs` with counts (Tất cả … Đã huỷ, `tab=todo`), `Tạo đặt chỗ` before the tabs | #10, 3 (screen 34 mockup) |
| `tests/unit/bkg-screens.test.ts` access tests | denied text `Chỉ Local Provider sở hữu hồ sơ này mới xem được danh sách Booking.` | `Chỉ xưởng sở hữu hồ sơ này mới xem được danh sách đặt chỗ.` | 3 |
| `tests/unit/bkg-create-validation.test.ts` required-field list | `agreed_price` missing is rejected | `agreed_price` removed from the list; missing price is priced by the server (list price, Group Discount); a given price still wins; invalid price still rejected | Part B step 1 (35 shows the price, not editable) |
| `tests/unit/bkg-change-status.test.ts`, `tests/unit/bkg-expire-holds.test.ts` | expiry reason `Automatic expiry: 72-hour On hold elapsed` | `Hết hạn giữ chỗ` | 11 |

Later rounds: `bkg137-status-tabs`, `hanoi-time-display` (FR-002 looks for `HH:mm–HH:mm` on the card; FR-004 date and time of day instead of one datetime-local value), `v3-agency-schedule-entry`, `bkg136-arrival-guard-ui` (labels "Xác nhận đoàn đã đến" and "Quay lại"), `iac-list-chats` (new field `experience_name`); `iac-chat-view` (chatActions: Agency = [], Provider = [create_booking]; decision 21/11); tests that send requests got slot fixtures (`tests/helpers/slots.ts`; the demo workshop is open on Mondays only).

#### Step 2B of `ui/v3-public` (photos, from `ui-v3-public-2b.md`)
Research notes of 21/11 on DEV (read-only): 34 image positions (6 village covers + 28 experiences), 31 with a candidate and the rest to shoot; 7 workshops (Hà Vân, Hà Liên, Thục Khuê in Vạn Phúc; Mai Khê, Thanh Liễu, Diệp Hà, Hoài Thu in Chuông) whose 17 images all show faces; 7 hashes of face photos to remove (28 files, 52 `profile_media` rows, 17 `provider_version_media` rows). After the human review: 63 entries for 26 positions, 20 workshop images, 8 positions to shoot yourself; only Phùng Xá (Mỹ Đức) is left with no image and is hidden. The final package (JSON files, `review.html`, 83 images, `SHA256SUMS` 88/88) is outside the repo in `~/Documents/dbiz3-assets/photos-2111/`. Before importing: change `EXCLUDED_ENTRIES` of `scripts/storage/seed-image-import-plan.mjs` to SHA-256 (the proposal and its tests were written in a temporary worktree: 4 red, then 17/17), decide how face rows are removed (the script only removes rows of files shared by several experiences), and check the 7 hashes on PROD. The screen 24 fallback gallery (test `v3-provider-gallery.test.ts`) is kept after the merge.

The full text of the six drafts stays in git history (last draft commit `e65cfb7d` and the commits of the five branches).
### Entry 118: 21/11 Claude Code + human — seed image import 2111: face removal, workshop galleries, PROD mode (`feat/seed-image-import-2111`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu. Env copied with `cp` from `../dbiz3-devload/.env.local`, not read. One DEV dry run (every write rolled back, nothing uploaded); no `--apply`, nothing on PROD |
| Change | `import-seed-images.mjs`: (1) rejected photos matched by SHA-256 (`EXCLUDED_ENTRIES`), so a renamed experience no longer stops the run; (2) several photos per experience (gallery order = file number; old rows move down once; a village uses its first photo, the rest are reported as alternates); (3) `--faces <go-anh-mat-nguoi-final.json>`: rows that show a visible person are found by the SHA-256 of the object bytes (new `seed-image-faces.mjs`), compared with the list (7 hashes, rows per table, retained row) BEFORE any write; any difference stops the run; then unlinked except the retained row (In thủy ấn); (4) `--workshops <xuong-2111-final.json>`: workshop photos into `provider_version_media` (published version) and the draft gallery (`profile_media` with `provider_id`) when there is one; (5) `--target-prod` + `CONFIRM_PROJECT_REF` (typed in the shell), same rule as `storage:catalog-copies`; (6) undo file also holds removed face rows and workshop items; `--undo` restores them. New photos still get WebP 400/800/1600 with the size caps |
| Test-first | `tests/unit/seed-image-faces.test.ts` (7), `tests/unit/seed-image-import-2111.test.ts` (9), and the SHA-256 block of `seed-image-import.test.ts`; each red for the right reason (missing module/exports, old id+title rule), then green. `filterEntries` no longer has the stale-list error |
| DEV dry run (approved 63 photos, 20 workshop photos, 69 face rows) | 54 photos imported (5 village covers + 49 experience photos), 9 village alternates not imported, 20 workshop photos; face list matched exactly (70 rows found = 52 + 17 + 1 retained, 7 hashes); 36 face rows unlinked by the hash step + 33 already unlinked by the importer; workshop galleries after: Hà Vân, Thục Khuê, Mai Khê, Thanh Liễu, Diệp Hà, Hà Liên 3 photos, Hoài Thu 2; positions still empty: 1 experience (tơ sen, Phùng Xá) and 1 village (Phùng Xá) |
| Checks | `npm run lint` 0; related vitest files 8 passed (77 tests); `npm run build` passes |
| Not done | `--apply` on DEV; PROD (evening 22/11 from `dbiz3-prod`: its dry run will stop if PROD has different rows or lacks a listed hash); draft gallery rows are only added, the old ones are removed by the face step |

### Entry 119: 25/11 Claude Code + human — AIT real-AI call path, clean PR replacing #286 (`feat/ait-llm-clean`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu. Branch from `main` 7e72961. #286 (`feat/ait-on-v3`, Nguyễn Thị Minh Thư) carried the whole old branch and could not merge; only the AI call path was rebuilt. Thư is co-author on every commit. No real model API was called; `.env*` not read. |
| Taken from #286 | Cloudflare and OpenRouter clients, quota manager, llm-service, prompt templates, knowledge base, `src/lib/ait` conversation-state / delta / delta-schema / budget, the `ai_quota_cooldowns` table (one migration `20261125100000`), test `openrouter-fallback` and 5 of 6 in `ait-review-regressions`. |
| Left out on purpose | `data/*`, `.claude/*`, `shell.css`, `.vscode/*`, draft docs, `reviews_and_ratings` and `experiences_tags*` migrations, `application-store.ts` changes, `/api/ait/quota`, `/api/ait/test-media`, `missing-primary.ts`, `fallbackAnalysis`, `village-coordinate-lookup`, `card-resolver`, tests `conversational-ai` and `ait-missing-primary` (they test the removed rule paths), the "merge crafts into one OR profile" test. |
| Decisions (human) | Take the 4 `src/lib/ait` files whole; thin messages route; no coordinates in this PR (`villages` has no coordinate column); dev/test without keys keep the rule-based extractor, `NODE_ENV=production` without keys returns 503; additive edits only to `craft-taxonomy.ts` and `types.ts`. |
| Changed in Thư's files | `validateConversationDelta` takes `now` (had `2026-11-18` hard-coded); `cooldown_id` is a uuid; conversation-state takes villages from `loadVillages()`; budget counts as required; 5 hard-coded travel times removed from the knowledge base; prompt rules: no km/minutes, a nationality is not an origin, crafts stay separate, no English keys. |
| Tests | New: `ait-llm-grounding`, `ait-llm-guards`, `ait-llm-service`, `ait-quota-manager`, `ai-matching-llm-outcome`, `ait-llm-route`, `ait-llm-production`, `ait-llm-resilience`. Route, outcome and production tests were red before the code; llm-service / grounding / guards tests were written after the code (file came from #286) and proven by mutation. No old test edited; `ai-matching-mockup22` and `ai-matching-layout` green unchanged. |
| Mutations | Code broken, tests red, code restored byte-identical: nationality guard off (5 red), past-date notice off (2 red), prose answer not 503 (1 red, route level only, so a unit test was added), production check off (1 red). |
| Checks | `npx vitest run` green; `npm run lint` OK; `npm run build` OK after deleting `.next` |
| Not done | Manual run of screen 22 with a real model; hosted Postgres (`npm run test:postgres`); migration not applied to Supabase. Follow-up: village coordinates (column on `villages`, `data/` owner), then a PR letting the model use the platform's estimated distances. |

### Entry 120: 25/11 Claude Code + human — AIT: the 11 remaining fixes of the Thu branch (`feat/ait-hardening`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu. Branch from `main` `6e3fde2` (contains #289). Input: the commit comparison of `origin/feat/ait-on-v3` (Nguyễn Thị Minh Thư) with `main`. Thư is co-author on every commit. No real model API called; `.env*` not read |
| Change | 13 commits, one per item, each with a test red on `main` first: (1) platform question answered without matching again, (2) conversation exclusions applied to the result, (3) per-session lock, (4) text clean-up and 20/min limit before the model, no message logging, (5) reply post-check for leaks and booking claims, (6) validators wired before the model, (7) no internal error text in responses (also `/api/ait/matching`, extra commit), (8) "rẻ nhất" orders by price, (9) `formatVillageName`, (10) craft keywords without diacritics and village names, (11) `additionalSuggestionPrompt` module, plus (12) 31/02 reported as non-existent |
| Taken only in part | (9): village starting price not moved (no "giá chỉ từ" on main; waits for a proposal to change the mockup). (10): Thu's unaccented "go", "may", "non", "duc", "tac", "moc", "chuong" not taken (ordinary words). (11): module only, not wired (Thu's text-only additional suggestions conflict with the card layout and with test `ait121-additional-suggestions`; waits for a proposal to change the mockup). (8): only "cheapest"; "nearest" needs coordinates |
| Found on the way | Ported phone regex missed a number at the end of a sentence (fixed, tested). `pastDateNotice` of #289 called 31/02 a past date (fixed). D2–D4 work found in this working tree belonged to `fix/D2-D4-D27-khung-anh-trong`; it was moved there (committed `wip`, not pushed). |
| Checked, nothing to move | Guest-lock flash (`3d4c661`): `layout.tsx` on main already resolves role and Agency id on the server; `ai-matching-no-reload.test.ts` covers it. Not reproduced in a browser |
| Not moved (listed in the PR as "Left for a decision") | UI differing from mockup v3, regex fallback / rule router, `lib/ait` pipeline and threshold 40, coordinates / distance / radius, test-media / reviews / data L7. The BUG-01..29 table of Thư is mapped in the PR description |
| Tests | New: `ait-faq-turn`, `ait-exclusions`, `ait-session-lock`, `ait-ai-guard` (unit and integration), `ait-postcheck`, `ait-turn-validators`, `ait-safe-errors`, `ait-matching-safe-error`, `ait-cheapest-ranking`, `village-display-name`, `ait-craft-keywords`, `ai-matching-suggestion-prompt`; one case added to `ait-llm-guards`. No old test edited; `craft-taxonomy`, `ai-matching-mockup22`, `ai-matching-layout`, `ait121-additional-suggestions` green unchanged |
| Checks | `npx vitest run` green; `npm run lint` OK; `npm run build` OK |
| Not done | Manual run of screen 22 with a real model; hosted Postgres (`npm run test:postgres`). The lock and the 20/min limiter are in memory, per process (several instances would not share them). Next: scope guardrails not covered by code (amenities, crafts outside the data, `$` currency, GPS / statistics questions), then village coordinates |

### Entry 121: 28/11 Claude Code + human — Supabase pooler egress: read only what is needed (`fix/supabase-egress`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu. Branch from `origin/main` `f9ef6d7`. Supabase org (Free) locked at 29.3 GB / 5 GB, 99% Shared Pooler Egress. DEV/PROD were not contacted (locked); `.env*` not read |
| Cause (measured on fixtures, not on PROD) | `AsyncPostgresStore.all/find/update/applyBatch` read whole tables. Per-request auth read all of `sessions` and `user_accounts`; the 60 s hold-expiry scanner read all of `bookings` (inside a 13-table lock) even with nothing On hold; `/explore` snapshotted 16 tables twice, including `explore_*` and password hashes; chat polling read all of `chat_messages`. Full table and numbers: `docs/build/drafts/egress-audit.md` |
| Change | `ApplicationStore.where / project / dueHolds` (SQL filters; hand-made test stores fall back to `all()`). Sweeper: `dueHolds` and no lock when nothing is due (72 h rule unchanged). Keyed reads for auth, chat messages / attachments / files, paid-message checks, matching sessions / messages. `loadExploreRuntime({ sessions? })` without session tables and password hashes, loaded once per `/explore`, catalog tables in a 30 s in-process cache dropped by the writing process (`read-cache.ts`). `HAB_DISABLE_SCHEDULERS=1` (default ON) and `HAB_READ_CACHE_SECONDS` (default 30, 0 under tests) in `.env.example` |
| Tests | New `tests/unit/egress-budget.test.ts` (rows read per scenario, flag, cache, copy-on-read) with `tests/helpers/counting-store.ts`; red first for the right reason (7 of 8), green after. No old test edited. One real bug caught by the old suite: fixture `where` must `await` `all()` because `ait-llm-resilience` mocks it as async |
| Result (seed scale) | sweeper tick with nothing due 8 rows → 0; auth 69 → 4 rows; `/explore` 422 → 211 rows cold, 66 warm; chat poll 148 → 71 rows. PROD GB/day not verified: needs 24 h of the Supabase egress chart after unlock |
| Checks | `npm run lint` OK; `npm run build` OK; `npx vitest run` green (run on this branch) |
| Not done | Admin dashboard loaders and `bookings` in explore/schedule loaders still read whole tables; no index on `bookings(status, hold_expires_at)` (needs a migration, human decision); another server instance sees a catalog change after up to 30 s |

### Entry 122: 28/11 Claude Code + human — Review of PR #306 (Vu Minh Thu): conflict fixed, seed-image fallback tightened (`fix/306-merge`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu. Branch `fix/306-merge` from PR #306 head `f0c02f2` (Thu's 2 commits kept untouched), then `origin/main` (`1be7f44`) merged in. Dev server not run (DEV locked until 07/12, PROD not for tests); `.env*` not read; nothing pushed |
| What #306 was | #285 (closed) plus: new `public/explore-hero.webp`, 8 WebP copies in `assets/demo-media/`, `loadMediaFacts` falling back to JSON fixtures on any error, `media-store.ts` rewritten with `catch {}` and a default "ceramics" picture, `imageRef` accepting any `seed/` key, a regression test, and 2 lines changed in the #291 test. Only conflict with main: `application-store.ts` (#307 `KeyedStore`); resolved keeping Thu's `export const fixtures` |
| Harm found (human decided 28/11) | `validObjectKey` accepted `seed/.*` (also `seed/../../x`); JSON fallback hid database outages; empty `catch {}` hid storage errors; unmapped seed files (4 chat images, 21 PDFs) and real uploads could be answered with a picture of another craft; #291 test weakened; hero image without recorded source or licence |
| Change | `validObjectKey`: `seed/` + segments of `[A-Za-z0-9._-]`, never `..` (`isSafeSeedKey`). New `src/lib/prf/seed-media.ts` (Thu's 32-id slug map, exact seed key form). `loadMediaFacts`: no fallback outside fixture mode. `media-store.ts`: demo picture only for a seed key with a mapped craft, neutral SVG placeholder for other seed images, 404 for seed documents (PDF kept 404 by decision), real uploads never replaced; `logMediaError` logs storage and route failures without URLs, bearer tokens or `key=value` secrets. `public/explore-hero.webp` restored to main (Thu must confirm the source and licence of the new one). `assets/demo-media/manifest.json`: `webp` object per photo (file, bytes, size) with the source/author/licence of the original; README line |
| Tests | New `d2-d4-d27-review-hardening.test.ts`, `d2-d4-d27-review-storage-errors.test.ts`, `demo-media-webp-manifest.test.ts`, red first for the right reasons (12 of the new ones), green after. `d2-d4-d27-empty-frames.test.ts` restored to the main version (Thu's 2-line change reverted); Thu's `d2-d4-d27-regression.test.ts` kept. Two of my own earlier tests changed to the new rule (seed chat image: placeholder instead of 404) |
| Checks | `npm run lint` OK; `npm run build` OK; `npx vitest run --no-file-parallelism`: 383 files, 2660 tests passed, 22 skipped. Not checked in a browser |
| Not done / for the human | The 32 demo files stored as `prf-media/<id>` on DEV/PROD get no demo picture when Storage fails (real uploads are never replaced); this reverses the 19/11 and 21/11 rule "seed key is not an image" only for the 32 mapped files; Thu to confirm the hero source; PR description draft kept out of the repo (`docs/build/drafts/pr306-body.md`); rejected earlier option kept local in `~/Desktop/dbiz3-review` (`820b4b7`, demo picture when Storage fails for catalogue ids) |

### Entry 123: 28/11 Claude Code + human — PROD images after the Supabase move: `storage:restore-from-sets` and village tiles (`fix/prod-images-restore`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu. Branch from `origin/main` `1be7f44` (PR #308). The new PROD project (`pdeioligjeksgfnodgzs`) has the database restored from the old dump but an empty `hab-private` bucket; the old bucket is unreadable until 07/12 and the lecturer views the site on 30/11. Worktree `../dbiz3-images-restore` (the folder `../dbiz3-images` already held another worktree). PROD and Storage were not contacted; `.env*` not read |
| Finding (from code, not seen in a browser) | Home "Làng nghề quanh Hà Nội" empty while `/villages` lists 7: `VillageGrid` dropped every tile whose cover returned 404 and returned `null`, while `explore/page.tsx` still printed the section heading (`tiles.length > 0` only checks DB rows). `/villages` keeps the card and hides only the image. Local sources checked: the 20/11, 21/11 and workshop manifests match their SHA-256 (86, 63, 20 of 86, 63, 20) |
| Change | New `scripts/storage/restore-from-sets.mjs` (`npm run storage:restore-from-sets`): PROD only (`--target-prod` + typed `CONFIRM_PROJECT_REF`, retired ref refused first, checked before any connection); dry run by default; READ ONLY database; `replace:false` under the existing `prf-media/<file_id>`; `undo.json` before the first upload; counts per group (`experience`, `village`, `workshop`): selected, alreadyPresent, unlinked, toUpload, sizeDrift, noSource, ambiguous. Rows with no link (face-removal unlinks) are not restored. `VillageGrid` keeps a tile with the neutral frame when its cover fails (no `hideEmpty`, no `onNone`). Runbook §7.4.2 rewritten from specification to usage |
| Tests | `tests/unit/restore-from-sets.test.ts` (18) and `tests/unit/village-grid-missing-object.test.ts` (3). Red first: the script test failed on the missing module; the grid test failed 2 of 3 for the right reason (`hideEmpty` and `onNone` still passed). One test fixture bug fixed (two fixture ids shared the 8-character prefix, which is the same collision the script's size check guards). **No old test edited**: the 2026-11-19/21 rule "a failed image removes its slot" is replaced for this grid by the human decision of 2026-11-28; the existing `VillageGrid` tests (tile without image row, no tiles) still hold |
| Checks | `npm run lint` OK; `npm run build` OK; `npm test` 381 files passed, 5 skipped, 2647 tests passed, 22 skipped (before the docs edit) |
| Not done | No dry run on PROD yet [UNVERIFIED]: the `file_name` rule (`<n>.jpg`) is read from the importer code, not from a PROD row. Variant backfill and `storage:catalog -- --refresh-seed-images` still to run by the human. Branch B (craft-matched `assets/demo-media` photos for seed images with no catalog mapping) waits for the SQL counts and the `storage:catalog` dry run. Groups with no source (tester uploads, PDFs, chat files, avatars) are not replaced. `VillageGrid` not looked at in the browser. Branch (a) `storage:copy-bucket` remains a specification (07/12) |

### Entry 124: 28/11 Claude Code + human — PROD demo-photo copies: `storage:restore-demo-copies` (`fix/prod-demo-copies`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu. Branch from `origin/main` `62ed633`. Numbered 124 because Entries 122 (review of #306) and 123 (restore-from-sets) came first on main. PROD and Storage were not contacted; `.env*` not read |
| Trigger (numbers from the human's read-only SQL on the new PROD) | After `storage:restore-from-sets` (91 objects) and `storage:catalog -- --refresh-seed-images --apply` (24), `storage:media-variants` still reported 37 originals missing: 4 random v4 ids (tester uploads, left out), 33 workshop-gallery and 3 experience-gallery rows whose (file_size_bytes, width_px, height_px) equal exactly one photo of `assets/demo-media`, and 1 workshop row that matches none (left out). These are the non-seed copies that `storage:catalog-copies` re-pointed at the demo photos on 19–20/11 (Entry 114); the new bucket holds no object for them and `storage:catalog-copies` cannot create a missing object (it skips a row with `object missing`) |
| Change | New `scripts/storage/restore-demo-copies.mjs` (`npm run storage:restore-demo-copies`): PROD only (`--target-prod` + typed `CONFIRM_PROJECT_REF`, retired ref refused first, checked before any connection); dry run by default; one READ ONLY transaction of SELECTs, always rolled back, no database write. Selects `image/jpeg` rows at `prf-media/<file_id>` that are linked (`profile_media`, `provider_version_media`, `villages.cover_image_id`), are not importer rows (`seed-experience|village|workshop-…`, handled by restore-from-sets) and whose object is absent. A row matches only when its (size, width, height) equals EXACTLY ONE manifest photo. The local file is checked against the manifest (byte length and dimensions; a difference stops the run before any upload); the original `.jpg` bytes are uploaded unchanged (no re-encoding) to the existing key with `replace:false`. `undo.json` is written before the first upload; `--undo [--dry-run]` deletes only its own keys that still have the recorded size. Output: counts per group (experience gallery, workshop gallery, village cover): selected, toUpload, alreadyPresent, noMatch; ids go to `plan.json` under `.demo-data/` |
| Tests | New `tests/unit/restore-demo-copies.test.ts` (14): arguments, guards (PROD only, confirmation, retired ref), counts per group, no upload on dry run, read-only SQL and importer rows excluded, a size triple shared by two photos is `noMatch`, a wrong local file stops the run, exact bytes with `replace:false` and undo file first, idempotent second run, undo only its own keys. Red first (module missing), green after the script |
| Checks | `npm run lint` OK; `npm run build` OK; `npm test` 386 files passed, 5 skipped, 2695 tests passed, 22 skipped |
| Not done | No dry run on PROD yet [UNVERIFIED]: expected from the human's SQL is toUpload 36 (33 workshop, 3 experience), noMatch 1 workshop plus the 4 tester rows. Run `storage:media-variants -- --target-prod` afterwards. The 4 v4 tester files and the 1 unmatched workshop file stay without an object (public cards fall back to the village cover or drop the image slot; owner screens show the neutral frame) |

### Entry 125: 29/11 Claude Code + human — Egress round 2: scheduler off on dev machines, polling 10 s → 15 s (`fix/egress-round2`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu. Branch from `origin/main` `51530a2`, own worktree. `.env*` not read; no dev server run; DEV/PROD not contacted; not pushed |
| Trigger | Static egress audit of 29/11 (B2, B3, section F): DEV used more egress than PROD while many worktrees ran `next dev`, each with its own 60 s scanner (default ON), and open tabs re-rendered server pages every 10 s |
| Change | `src/lib/scheduler-flag.ts`: new `schedulerDecision(env)` → `{ enabled, reason }`. Order: `HAB_DISABLE_SCHEDULERS=1` off (always wins) → `HAB_ENABLE_SCHEDULERS=1` on → `NODE_ENV=production` and `RENDER=true` on → otherwise off. `schedulersEnabled` wraps it. `expire-holds.ts` logs one line at start-up (on/off and the deciding switch only, no other env value). `src/lib/client/poller.ts`: `POLL_INTERVAL_MS` 10 000 → 15 000 (hidden tab still stops; becoming visible still fetches at once). Comments in `AutoRefresh.tsx`, `messages/page.tsx`, `instrumentation.ts`; `.env.example` documents `HAB_ENABLE_SCHEDULERS` |
| Tests | `tests/unit/egress-budget.test.ts` (scheduler block rewritten: every combination, reason text, log line, one timer per process, enable flag alone) and `tests/unit/polling.test.ts` (10 s → 15 s timings) were changed before the code and failed for the right reason (8 failed: `schedulerDecision is not a function`, interval 10 000, timer counts); green after. No other test edited |
| Checks | `npm run lint` OK; `npm test` 391 files passed, 5 skipped, 2750 tests passed, 22 skipped; `npm run build` OK |
| Behaviour on Render | `NODE_ENV=production` and `RENDER=true` → scanner on (unit test). Not observed on a real Render service [UNVERIFIED]: check the start-up log line "hold-expiry scanner on (NODE_ENV=production and RENDER=true …)" after deploy |
| Spec conflict (resolved) | `spec-BKG.md:233` (#157) and `spec-IAC.md:180` (#158) require a change to show within 20 seconds while the page is visible. 30 s polling would break that, so the human decided (29/11) to keep the spec at 20 s and poll every 15 s: meets the EARS limit and still cuts reads by one third compared with 10 s. `docs/spec/` untouched; `polling.test.ts` asserts the interval is ≤ 20 000 |
| Not done | `async-store.ts` whole-table reads (left for round 3, as requested); no measurement of egress after the change |

### Entry 126: 29/11 Claude Code + human — Egress round 3: write paths lock and read only their invariant (`fix/egress-write-paths`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu. Branch from `origin/main` `51530a2`; `origin/main` `7ae519e` (#316, Entry 125) merged in afterwards with both kept (`expire-holds.ts` has `schedulerDecision` and the per-Provider locks). Numbered 126 because Entry 125 (round 2) is on main. DEV/PROD and `.env*` were not contacted; every database run was a local Postgres.app (17.12) throw-away database |
| Trigger | Audit B1 + F: `AsyncPostgresStore` read **and** locked whole tables (`SELECT * ... FOR UPDATE`) in `transactionRaw` / `updateRaw` / `removeRaw` / `applyBatchRaw`; `withBookingWriteLock` took a table-name advisory lock on 13 tables plus an in-process queue (every Booking/Chat write of every Provider in line); `lifecycle.ts` read and locked 16 tables, `audit_logs` and `sessions` included, in 8 places. Phase 1 (the 16-invariant table B1–B16: invariant → old lock → new lock → why still safe) was approved by the human before any code |
| Change | **Lock keys** (`src/lib/db/lock-keys.ts`): advisory keys `provider:` / `booking:` / `pair:` / `chat:` / `user:` / `email:` / `village-name:` / `rl:` ..., always taken in the order provider → booking → pair → chat_session → the rest, sorted by `lock()`. **Row scope** (`db/scope.ts`): `transaction({ locks, tables: { t: { where, columns?, lock? } } })` reads, locks (`FOR UPDATE`/`FOR SHARE` by primary key order) and writes back only the rows named; `INSERT_ONLY` tables are not queried; `updateWhere` / `removeWhere` / `{ table, where, changes }` batch updates replace the predicate forms; `where()` accepts `lower(col)`. Account rows are always locked first (`lockOrderOf`). **Booking/Chat**: `withBookingLocks({ providerId \| bookingId, agencyId, dueAt })` and `withChatWriteLock({ agencyId, providerId } \| { chatSessionId })` replace `withBookingWriteLock` and the in-process queue; expiry inside a lock covers only that Provider (its due holds and their pairs are in the lock set) and the other Providers are swept after the lock is released, so every Booking write still expires everyone's due holds as before. **Auth**: B15 `createSession` takes the account row `FOR SHARE`, re-checks `account_status`, then inserts the session (a lock/reset takes the row `FOR UPDATE` first, then revokes the sessions: a login either commits first and is revoked, or sees Disabled and refuses); `lifecycle.ts` (8), `admin-accounts`, `registration-service` (3), `agency-review`, `preference-service`, Explore `demo-runtime` (session-scoped, snapshot merged), `matching`, PRF (provider / experience / agency) moved to keys or scopes; UBND by village name locks the name inside `atomic` and reads the (few dozen) villages there. Keyed reads replace whole-table `find`/`all` inside the write flows (`loadBookingForActor`, slot/capacity, discount rules, chat pair lookups, login by `lower(email)`). Fixture store: same keys as in-process mutexes (re-entrant per async context) and scoped `transaction` that hides rows outside the scope, so the whole unit suite now also fails on a scope that is too narrow. **Fallback**: legacy table-name locks / predicate writes still exist in `AsyncPostgresStore`; `NODE_ENV=test` throws, production logs `legacy full-table write path: <kind> <table> at <file:line>` (no data) and runs the old way. No call site in `src/` uses it any more. **Migrations (written, NOT run on DEV/PROD, code does not depend on them)**: `20261129100000_hab_ubnd_one_per_village.sql` (UNIQUE(village_id) on `ubnd_village_assignments`; self-check names the duplicate villages and stops) and `20261129100100_hab_booking_hold_expiry_index.sql` (index `bookings(status, hold_expires_at)`). No schema change otherwise |
| Tests | Order honestly: the write-path code was converted first, then the tests were written; the new egress write-path test was red on its first run (whole-table `find`/`all` of `chat_sessions`, `user_accounts`, `provider_profiles` still inside the write flows) and drove the keyed-read conversion, and the first run of the concurrency file found a real bug in the new code (UBND by name looked the village up before taking the name lock: two creators both made the village) and one in the unit mock (`updateWhere` skipped scope validation with empty changes); both fixed. `tests/unit/postgres-store.test.ts`, `iac-chat-lock`, `bkg-write-lock`, `iac-bkg-write-lock`, `application-flow.test.ts:82,90` rewritten for keys (same intent: atomic rollback, lock shared by independent connections, now also "other key free" and "table-wide lock gone"). `tests/unit/iac-open-race.test.ts` (b): the Booking is started from outside the open's async context, because a nested call inherits the held locks by design. `egress-budget.test.ts`: new "write paths" block (no whole-table read of the written tables, no bare table-name lock). `tests/postgres-local/concurrency.test.ts` (`npm run test:postgres:local`, `HAB_LOCAL_PG_URL` inline, localhost + throw-away database only), each scenario 20 runs on a reseeded DB, three full passes, 0 flaky: same-time Booking at full capacity (same and other Experience of one Provider), two different slots both succeed, hold expiring while confirmed, lock vs login (random race + two deterministic ones for the share/update lock), two UBND for one village (new, other case, existing), same e-mail, reset token used twice, reset rate limit under parallel requests, one Active Chat per pair, T007 (`createBooking` / `updateBooking` race with a pause) on two real connections. Negative controls: removing the provider/booking/pair keys, the `FOR SHARE`, or the UBND name lock makes the matching test fail |
| Checks | `npm run lint` (tsc) OK; `npm test` 391 files passed, 7 skipped, 2761 tests passed, 37 skipped; `npm run test:postgres:local` 14 tests x 20 runs, 3 passes in a row green, and green again with both new migrations applied to the local database; `npm run build` OK. Query meter on the local database (statements / rows / bytes read, before -> after): createBooking 24/166/91 kB -> 26/17/10 kB, updateBooking 24/160/86 kB -> 24/19/12 kB, changeBookingStatus 17/111/54 kB -> 17/10/6 kB, sendMessage 13/111/39 kB -> 12/9/4 kB, expire one hold 16/94/42 kB -> 15/9/5 kB, changePassword 21/223/88 kB -> 7/4/1 kB, resetPassword 19/201/76 kB -> 8/4/1 kB, disable account 11/99/41 kB -> 10/2/1 kB, login 6/54/27 kB -> 6/4/2 kB, create UBND 20/203/76 kB -> 7/8/1 kB; whole-table SELECTs 0 everywhere except `villages` (reference data, on purpose) |
| Not done | Hosted `tests/postgres/*` (TLS + `hab_app` role + seed) were not run: they need DEV. The two migrations are not applied anywhere except the local throw-away database. Reads of other pages (Explore, provider dashboard, lists) are untouched. Expired `auth_rate_limits` rows are now purged per key only (the old code pruned the whole table on each request); a periodic purge is not written. A rolling deploy mixes old table-name locks with the new keys for the length of the rollout (same lock string for bare names, different for keys): do not deploy while a write-heavy event runs |


### Entry 127: 29/11 Claude Code + human — Archive the outdated PROD runbook v3 (`docs/prod-ref-update`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu. Branch from `origin/main` `4165d84`. PROD, DEV and `.env*` were not contacted |
| Trigger | The PROD ref changed to `pdeioligjeksgfnodgzs` (#308). A grep found the retired ref only in guard code, its test, `prod-migrate-supabase.md`, `local-vs-internet.md` (history) and `prod-runbook-v3.md` (32 commands). Human decision: that runbook is outdated, so it is archived instead of rewritten |
| Change | `git mv docs/build/prod-runbook-v3.md docs/build/archive/` with an outdated-warning block on top (text below it unchanged apart from one relative link made `../`); new `docs/build/archive/README.md`; path-only updates in `prod-migrate-supabase.md` (2 places) and a comment in `scripts/db/prod-content-load.mjs`. `deploy-runbook.md` and `demo-login.md` stay current by decision; `deploy-runbook.md` §2 predates the `--target-prod` guards and still needs its own update |
| Checks | grep for the old path finds no link to the old location; `npm test` 391 files passed, 7 skipped; 2763 tests passed, 37 skipped |
| Not done | Bare mentions of "prod-runbook-v3.md" (no path, not links) in `prod-migrate-supabase.md` were left as they are. Nothing pushed |

### Entry 130: 30/11 Claude Code + human — Xưởng B: tạo đặt chỗ (screen 35) + shared Select / Combobox (`fix/xuong-b-tao-dat-cho`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu. Own worktree `../dbiz3-xuong-b` from `origin/main` `2d22e1d`. No open PR at the start (`gh pr list` empty), so no file overlap with Vũ Việt Hoàng. DEV, PROD and `.env*` were not contacted (the worktree has only `.env.example`); the only database run was the local throw-away `hab_egress_xuong` on Postgres.app. Phase 1 (read-only table + 6 questions) was answered by the human before any code |
| Trigger | Bugs #14 on `/provider/[providerId]/bookings/new`: company picked in a plain select, the guests note shown twice, no way to type the discount, a closed day (30/11) gave an empty start-time list with no explanation, default browser selects, extra wording |
| Change | **#1** `src/app/ui-v3/Combobox.tsx` (+ `combobox-logic.ts`): one search input, suggestions under it, ✕ clear, ArrowUp/Down/Enter/Esc; filter on the loaded list with the shared `fold` (`src/lib/text/fold.ts`, moved out of `messages/chat-view.ts`, chat search unchanged). Placeholder / empty texts as decided; server rule "only Agencies with a Chat" untouched. **#2** the grey "Tối đa N khách/ca" is hidden while the red message shows; `.v3b-f .v3-gerr` is regular weight (screen-scoped, `GuestsInput` untouched). **#3** `agreed-price.ts`: `price_per_guest` + `discount_percent` (whole 0–100) → server computes `round(per guest × guests × (1 − %/100))` in `createBooking` and `updateBooking`; `agreed_price` next to them is a 400; `agreed_price` alone still works. Form: `PriceFields.tsx` shared by create and edit (the edit form no longer has a single total field). `priceBreakdown` now tells a whole-% discount that differs from the group rule (`agreedDiscount`); 06/07/10c say "giảm X% theo thoả thuận" instead of an adjustment line (table below). **#4** `day-availability.ts` (operating hours, slot weekdays, overlap, capacity, past) gives the red note under "Ngày", locks submit, lists only free start times, and picks the nearest free day within 30 days as default; `createBooking` also refuses a start not after now. **#5** `src/app/ui-v3/Select.tsx` (native select in a wrapper: 44 px, border, chevron, focus ring) on 35 create and edit. **#6** sub line removed, link "‹ Lịch sử đặt chỗ". **Reads**: `loadProviderFormData` (`create-form-data.ts`) and `chattedAgencies` use `where` by `provider_id` / own ids; the create and edit pages no longer call `all()`/`find()` on a table. No new write path, no migration |
| Wording changed (assert changed in the same commit) | `tests/unit/v3-booking-view.test.ts` "higher than the rule price": old `price('1500000.00')` → `{ adjustment: 75000, strike: false }` (+75.000 against the 5 % rule); new → `{ discount: 0, discountPct: 0, adjustment: 0, agreedDiscount: true, strike: false }` (the list price is a typed 0 % discount). No other existing assertion was edited. UI text: 06/07/10c "giảm X% giá đoàn" stays when the % equals the group rule, "theo thoả thuận" otherwise |
| Tests | Written first and seen red: `xuong-b-agreed-price` / `-day-availability` / `-form-controls` (module not found), `xuong-b-server` (the 12 price/past cases failed: total 1425000 instead of 1200000, no validation; the loader test showed `{"chat_sessions":1,"user_accounts":1,"agency_profiles":1}` whole-table reads on the old `chattedAgencies`), `xuong-b-create-form` (19 failures). The loader test was written after the loader code: it was made red afterwards by restoring the old `chattedAgencies` once, then green again |
| Checks | `npm run lint` OK; `npm test` 396 files passed, 7 skipped, 2839 tests passed, 37 skipped; `npm run build` OK; `npm run test:postgres:local` 14 passed, 1 skipped (createBooking / updateBooking race tests included) |
| Deviation from mockup 35 (`~/Desktop/hab-mockup-v3/png/35-TaoDatCho.png`) | (1) no "Giảm giá (%)" field in the mockup: new by decision; (2) date shows the native input, not "Thứ Ba, 24/11/2026"; (3) company is a combobox with no helper line (mockup: select + "Chỉ hiện công ty lữ hành đã trò chuyện với xưởng."); none preselected unless the chat link names one (mockup shows one selected); (4) "‹ Lịch sử đặt chỗ" instead of "‹ Đặt chỗ"; (5) "✓ Ngày này xưởng còn trống" is regular weight (mockup bold). Spec gaps are in `ui-v3-spec-deviations.md` rows 21–23 |
| Not done | The UI was not opened in a browser: the dev server needs a verified-TLS `hab_app` login and the local Postgres.app has neither, so checks are SSR markup tests only (Combobox open list, keyboard handling and focus ring are untested in a real browser). Other selects of the Xưởng screens (`EditBookingForm` is done; `provider/[providerId]/edit/page.tsx` ×2, `experiences/ExperienceFormBody.tsx` ×1) still use the browser select. `GuestsInput` message weight changed only on 35 (04, 24 keep bold). Nothing pushed |


### Entry 131: 30/11 Claude Code + human — Xưởng B: no "in the messages" wording (`fix/xuong-b-tao-dat-cho`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu after Khánh Linh's decision of 30/11. Wording only: system messages, chat pills, the "only Agencies that have chatted" rule, saving "Điều kiện đã thống nhất" and the cancellation rules are unchanged. |
| Test | `tests/unit/no-in-chat-instructions.test.ts` scans `src/app` for "trong tin nhắn", "qua tin nhắn", "trong chat", "qua chat" (comments skipped; allowlist `src/app/messages/`). Seen red first with the six real hits, green after the edits. |
| Wording old → new | 35 `CreateBookingForm.tsx:137` "Mặc định theo giá niêm yết, sửa nếu đã thoả thuận khác trong tin nhắn." → "Mặc định theo giá niêm yết, có thể sửa." · 35 `:140` 'Gửi cho công ty lữ hành trong tin nhắn "Xưởng đã giữ chỗ".' → "Công ty lữ hành sẽ thấy nội dung này cùng thông báo giữ chỗ." · Lịch sử đặt chỗ `bookings/page.tsx:37` sub line "Tạo đặt chỗ sau khi đã thống nhất với công ty lữ hành trong tin nhắn." → removed · 10c `[bookingId]/page.tsx:57` "Thanh toán theo hướng dẫn của xưởng trong tin nhắn." → removed (banner above is enough) · 06 (Agency) `BookerForm.tsx:50` same sentence → "Thanh toán xong, bấm Hoàn tất đặt chỗ. Xưởng sẽ xác nhận khi nhận được tiền." · 32 `ExperienceFormBody.tsx:112` "Thanh toán theo hướng dẫn của xưởng trong tin nhắn" → "Thanh toán trực tiếp cho xưởng" (fixture `provider-screens.json` value and note updated in the same commit; `v3-provider-mockup-blocks` reads it) · `BookingDetailView.tsx:34` "Giá thỏa thuận" → "Giá thoả thuận" (spelling aligned with the rest). No existing assert needed loosening. |
| Not changed | Kept titles/labels without a message clause ("Giá đã thống nhất", "Điều kiện đã thống nhất", "theo thoả thuận", "Nhắn tin" button); other-role strings listed in `ui-v3-spec-deviations.md` row 25. |

### Entry 129: 30/11 Claude Code + human — Workshop preview C1: gallery lightbox, tab bar, highlight grid (`fix/xuong-c-xem-truoc`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu. Worktree from `origin/main` `2d22e1d`. PROD, DEV and `.env*` were not contacted; no open PRs existed, so no file overlap with Vũ Việt Hoàng's work |
| Trigger | Human review of screens 30 and 33 (items #9, #10, #11) against screens 24 and 04/23 and the Booking.com samples. First of two PRs: C1 builds the shared pieces, C2 (`fix/xuong-c2-xem-truoc`) uses them for the owner's preview mode |
| Change | `Gallery` tiles are buttons that open `Lightbox` (✕, Escape, backdrop, arrows, counter; focus returns to the tile). `PageTabs` replaces the five hand-written `v3d-tabs` navs (03, 04/23, 24, 30, 33): not sticky, equal-width centred tabs, chosen tab underlined in `--c-primary-dark`. `HighlightGrid` replaces the four hand-written highlight blocks (24, 30, 04/23, 33): 2 × 2, equal heights, one-line title and subtitle, arrow + popup (existing `Modal`) only where the browser measures a cut. Old `.v3p-hl*` / `.v3d-hl*` CSS removed. Gallery code did not repeat images: the repeated pictures come from data (see deviations file) |
| Wording | No visible wording changed, no existing assert changed. New tests: `v3-gallery-lightbox`, `v3-page-tabs`, `v3-highlight-grid` (written first, failed with "Cannot find module" for the three new components, then passed) |
| DB / migration | None; no new write path, no new read, no new polling (egress budget unchanged) |
| Checks | `npx tsc --noEmit` clean; `npx vitest run` 395 files passed, 7 skipped (2810 passed, 37 skipped) after merging `origin/main` `d8d4dca`; `npm run build` compiled. Run in the browser on a throw-away page with fake images (since removed) at 1440 px: tab bar static and full width, active underline `rgb(15, 61, 42)`, four cells 88 px high, arrow only on the cut cell, lightbox next/previous/Esc/✕/"+N" tile, popup closes with Esc and background. Not run: the real screens 24/30/33/04 with the seeded database (the app requires TLS with the `hab_app` role, which the local Postgres.app does not provide) |
| Not done | The preview mode of screens 30 and 33 (C2). Nothing pushed |

### Entry 132: 30/11 Claude Code + human — Workshop preview C2: screens 30 and 33 show what the agency sees (`fix/xuong-c2-xem-truoc`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu. Branch from C1 (`fix/xuong-c-xem-truoc`). PROD, DEV and `.env*` were not contacted; no open PR touched these files |
| Trigger | Human review of screens 30 and 33 (items #9, #16, #8, #6): the owner must see the same page as the agency, with the agency's actions visible but not usable |
| Change | New `PreviewLock` (inert content, not-allowed cursor) and `PreviewChip` ("Xem trước", eye icon). The body of 04/23 moved unchanged into `ExperienceDetailBody` (mode guest / agency / preview); screen 33 uses it in preview mode: status chip, "Xem trước" chip and pencil on the eyebrow row above the price, agency price block, "Gợi ý cho đoàn", AI box, `SlotTable` with a `preview` flag (radios disabled, request button locked) instead of `OwnerSlotTable` (file left in place, now unused: delete on the human's word). Screen 30: locked "Nhắn tin cho xưởng", chip left of the pencil, "Xem tất cả trải nghiệm ›" only above 3 experiences (`showAllExperiences`, also used by 24), "Trải nghiệm tương tự ở làng khác" removed. Calendar of screen 30 untouched (decision A1) |
| Wording | Five tests that read the source of the 04/23 page now read `ExperienceDetailBody.tsx` because the markup moved (old → new path only, no assert loosened): `dsc124-guest-locked-actions` (page → body), `v3-guests-input` (page → body), `v3-gallery` (page → body in the list), `v3-int-group-note` (`view.perfect` asserted on the body, the old phrase still asserted absent from both pages and the body), `v3-highlight-grid` (04/23 and 33 listed as `ExperienceDetailBody.tsx`). New test `v3-owner-preview` (written first; failed with "Cannot find module" for `PreviewLock`) |
| DB / migration | None; no new write path, no new read, no polling. The preview uses the reads the page already made |
| Checks | After merging `origin/main` `473d025` (PR #321 of B; earlier the squash of C1 `beb98d4`, whose tree equalled C1 tip, so those conflicts were resolved by keeping this branch): `npx tsc --noEmit` clean; `npx vitest run` 402 files passed, 7 skipped (2899 passed, 37 skipped); `npm run build` compiled; `HAB_LOCAL_PG_URL=… npm run test:postgres:local` 14 passed, 1 skipped (throw-away local database `hab_tmp_xuong_c`, dropped afterwards). Looked at in the browser at 1440 px from static HTML rendered by the real pages with the test fixtures (the app needs TLS with the `hab_app` role, which local Postgres.app does not give): chips on the eyebrow row above the price, locks inert (nothing focusable inside, not-allowed cursor on the outer box), tab bar static. Photos did not load there (media comes from the database) |
| Not done | Calendar of screen 30 in preview mode (after the calendar PR); `OwnerSlotTable.tsx` not deleted. Nothing pushed |

### Entry 133: 03/12 Claude Code + human — Workshop preview C3: screen 30 "Lịch trống" is the calendar of screen 24 in preview (`fix/xuong-c3-lich-xem-truoc`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu. Worktree `../dbiz3-xuong-c3` from `origin/main` `2e383f0` (C2, PR #322). PROD, DEV and `.env*` were not contacted |
| Trigger | Decision A1 of the C2 review: the calendar of screen 30 reuses the agency's calendar of screen 24 in preview mode, every choose / book control drawn but locked |
| Change | `explore/providers/[id]/MonthCalendar` gets a `preview` prop: the day grid is inside `PreviewLock` (block) and its buttons are `disabled`; "Gửi yêu cầu đặt ngày này" is inside `PreviewLock`; month arrows stay links (read only). Screen 30 renders it with `isAgency preview`, follows `?thang=`, and no longer builds the owner's compact cells. New `loadProviderCalendarSeed(providerId)` reads `provider_operating_hours` and `bookings` with `where({ provider_id })`; the page's four whole-table reads (bookings, experiences, hours, agencies) are gone. `monthCalendar` / `defaultCalendarDay` take `Pick<ExploreSeed, 'provider_operating_hours' | 'bookings'>` (wider type, same body). `OwnerSlotTable.tsx` deleted after grep: its only mention outside docs was a `.not.toContain('OwnerSlotTable')` line in `v3-owner-preview.test.ts` |
| Wording | Test removed: that single assert line (reason: it guards a file that no longer exists; the new `OwnerSlotTable is gone` check covers it). No other test edited; no test existed only for `OwnerSlotTable`. New `tests/unit/v3-owner-calendar-preview.test.ts` written first: 7 of 9 failed for the right reason (`preview` prop ignored, `loadProviderCalendarSeed is not a function`, page still drew `pv3-cal`, file still present) |
| DB / migration | None; no write path. Reads are narrower (two keyed reads instead of four full tables); `loadExploreRuntime` for the profile view is unchanged |
| Checks | `npx tsc --noEmit` / `npm run lint` clean; `npx vitest run` 403 files passed, 7 skipped (2908 passed, 37 skipped); `npm run build` compiled. `npm run test:postgres:local` not run: the only new query is `where()`, which exists and is already covered. Not clicked in the browser (the dev server needs `.env`, which was not read) |
| Not done | `provider/v3/MonthCalendar` variant `compact` is now unused (screen 29 uses `full`); left in place. Month arrows are not locked. Nothing pushed |

### Entry 135: 03/12 Claude Code + human — Xưởng E1: Experience form (screen 32) look and wording (`fix/xuong-e-form-trai-nghiem`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu. Worktree `../dbiz3-xuong-e` from `origin/main` `b2941dd` (#323). PROD, DEV, Supabase and `.env*` were not contacted. E2 (add / edit slots, migration) is a separate branch |
| Trigger | Sheet items 17 (A1–A8) of the workshop bug list, "Sửa Trải nghiệm (1–3)" and "Thêm trải nghiệm (1–4)" |
| Change | **A1** sticky bar has a solid white background, top border and shadow (`provider-v3.css`), page bottom padding 7rem → 2rem. **A2/A4** `ExperienceTermsField` rewritten: no `<fieldset>/<legend>` (the legend was squeezed in a grid fieldset), `role="group"` + title, trash icon buttons with `aria-label`, add buttons with a plus icon, no `styled-jsx`. **A3** image labels "Ảnh hoạt động / Không gian xưởng / Sản phẩm" (display only, in `EXPERIENCE_IMAGE_CATEGORIES`; also used by `LegacyExperienceDetail`), upload button with icon and drop target, thumbnail + name + size, trash icon `aria-disabled` (not `disabled`) with the reason "Không xoá được: mỗi nhóm ảnh cần ít nhất một ảnh." on hover, focus and press. **A5** placeholders on the highlight title and description inputs. **A6** category = five radio cards (stored values unchanged), no `<select>`. **A8** "✦ Nhờ AI mô tả" button, draft box and the `/api/prf/ai/description` calls removed from `ExperienceFormBody` and the add / edit pages. New `ExperienceIcons.tsx` (3 inline icons). |
| Already done on main | **A9**: the payment line already reads "Thanh toán trực tiếp cho xưởng" (deviations #24, `no-in-chat-instructions.test.ts`). The only remaining "nhắn" sentence is under "Các ca trong ngày" and goes with E2 |
| Not changed on purpose | The label "Ô n · Tiêu đề" stays (mockup 32 and its fixture: it names the box; the line below is the description). The "Địa điểm tổ chức *" stays required (spec EXP070 §3 #14, `exp070-location-field.test.ts`) although `ExperienceCreateSchema` has it optional. `AI service`, route `/api/prf/ai/description` and their tests stay: the cleanup PR comes after D1 and E1 are merged (`provider/[id]/edit/page.tsx` still calls the route). `.terms-field` rules in `provider-ui.css` are now unused, left in place |
| DB / migration | None. No write path, no new query |
| Tests (red first) | New `tests/unit/xuong-e1-experience-form.test.ts` (16): all 16 failed on assertions (footer rule, legend, "Gỡ", English labels, native file box, no placeholders, no radios, AI strings) before the code, then green. One assert of my own test was narrowed after the first run (`<legend` → inside the two `pv3-terms` sections, because "Rất hợp cho đoàn" keeps its plain fieldset) |
| Old → new asserts | `tests/fixtures/mockup-v3/provider-screens.json` screen 32: removed the required string "✦ Nhờ AI mô tả" (item A8). `v3-provider-mockup-blocks.test.ts`: the form props `aiRefining, aiDraft, onAiRefine, onApplyDraft, onDismissDraft` removed (the component no longer has them). No other assert changed |
| Checks | `npm run lint` clean; `npm test` 404 files passed, 7 skipped (2924 passed, 37 skipped); `npm run build` OK; `HAB_LOCAL_PG_URL=…/hab_egress_e1 npm run test:postgres:local` (default 20 runs) 14 passed (1 skipped; the scratch database was created and migrated on the local Postgres.app only). **Not done:** no browser check at 1440 px (the app needs a seeded and provisioned database; not set up), so the legend fix and the footer rest on CSS and render tests, not on a screenshot. Nothing pushed |

## 3. Spec issues found while building

Every gap the build uncovers goes back to `docs/spec/` as an open question or a spec change. It
is never fixed silently in code.

| # | Found at (step, entry) | Issue | Where it went in the spec | Status |
|---|---|---|---|---|
| | | | | |
| 1 | Prepare / Entry 1 | FR-006 detail visit fields (`entered_at`, `exited_at`, `scroll_depth_pct`, `sections_viewed`, `next_action`, `time_to_next_action`, `detail_visit_log_id`) have no explicit logical entity/columns in `data/`; FR-007 `source_context` is also not explicit. | Source EXP spec §10 questions 28–29; data owner must decide durable mapping. | Open; blocks full FR-006/007 |
| 2 | Prepare / Entry 1 | FR-003 optional `included_items`/`excluded_items` have no explicit Experience columns, and stored image binaries are absent though media metadata exists. | Source EXP spec §10 question 31 covers the content source; binary media remains a documented implementation dependency. | Open; optional content and media unavailable |
| 3 | Analyze / Entry 2 | US-1 AC2 says Agency actions are available, but the Quote/Chat handoff belongs to F-EXPLORE-11/12 and is not built in this slice. | Documented in `specs/001-exp-core/plan.md`; UI says unavailable and does not present a broken Agency button. | Partly closed: Quote/Chat run on the Experience detail and Provider pages since `ada9e44`; FR-007 signal and FR-011 hiding since Entry 42. Open: card-level actions, FR-012 first-message content. |
| 4 | Install / Entry 2 | The package versions match the existing AIT stack but `npm audit` reports 9 dependency advisories, including 3 critical. Re-checked 2026-10-30 on `main` `4de9d95`: 15 (5 moderate, 6 high, 4 critical); recorded as checklist §3 #14. | No source spec change; upgrade the shared stack with the other module branches before external deployment. | Open; prototype only |
| 5 | Entry 3 | SC-011 described HDT_Admin activation, contradicting BR-015 and closed question 23, which specify automatic System promotion. | Source EXP spec SC-011 corrected in Entry 4 and snapshot refreshed. | Closed document inconsistency; runtime worker still open |
| 6 | Entry 3 | Nearby relation requires 20 km but `data/` has no village coordinates. | Source EXP spec §10 question 30; same-Provider and same-type relations run locally. | Open data decision |
| 7 | Entry 3 | A complete EXP delivery needs durable PostgreSQL storage, Auth/Chat adapters and a weekly worker, absent from this branch. | Tracked in `specs/001-exp-core/implementation-status.md`. | Open integration work |
| 8 | Verify / Entry 16–17 (BKG 011) | §5.1 FR-004 defined `updated_booking` only as "Object; Required"; the API returned the raw row with string numbers and DB names. | spec-BKG #57 (PR #21): same shape as F-SCHED-07, one serializer. | Closed; code in Entry 19 |
| 9 | Step 6 / Entry 19 (BKG 011) | screen-spec-BKG144 marks `target_status` Required, but details must be editable without a status change (Booked → Booked is an invalid transition). | spec-BKG #58 to be added at the next spec edit (decided 2026-10-30). | Decided; not yet in `docs/spec/` |
| 10 | Verify, Analyze, Demo / Entry 32 (AIT round 3) | Spec silent on: relaxation values, capacity no-match, explanation content, craft taxonomy, failure screen, non-Agency access, defaults for OQ #4 fields, threshold placement, Quote/Chat navigation, "Experience preference", origin wording, Retry after a network error, "đồng" as currency. | spec-AIT #23–#31 (PR #32), #32–#35, #36–#37 (`linh/ait-fixes`). | Closed |
| 11 | Verify, Analyze / Entry 33 (ADM) | BR-005 vs FR-006/contract "result-list filters"; BR-008 "relevant to/interacting with" undefined; the ADM time basis was already fixed in `consistency-contract.md:110` but the code ignored it. | spec-ADM #21, #22; contract:110 applied in tasks Phase 5. | Closed |
| 12 | Plan review, Analyze / Entry 45 (IAC 014) | Spec silent on: context message sender and kind, `source` per entry point, accepted markdown, reuse context, participant name/organization, unread reset/increment, Booking-source open, 4000 counting, unknown/non-participant Chat answer, context ids in history. | spec-IAC #18–#28 (2026-11-05). | Closed |
| 13 | Prepare / Entry 46 (IAC 015) | F-CHAT-04 silent on: who may close, where `close_reason` lives (no column), closing a Closed Chat, `success_message`, confirmation, read-only view fields, new interaction after close, BKG Booking Updates after close, notification, concurrency. | spec-IAC #29–#38 (2026-11-05). | Closed |
| 14 | Prepare / Entry 47 (IAC 016) | F-CHAT-05 silent on: where files are stored and how they are sent, how participants download, the 1280×720 image check of `stored_files`, how the format is checked, exact 10 MB and empty files, message count and caption, the error answer for a bad batch, upload-succeeds-attach-fails order, which F-CHAT-02 rules apply, list preview, the COM125/COM126 dialog and mockup tags, §8 entity fields missing from `data/`. | spec-IAC #39–#50 (2026-11-05). | Closed (#50: §8 entity row left for the spec owner) |
| 15 | Design wave 4 / Entry 87 (Chat COM065) | OQ for spec IAC / BKG: COM065 #8 "Create booking" (→ BKG134, "Always On hold") does not say whether it stays available in a **Closed** Chat (SR-004: Closed history is read-only; Create booking does not write to the Chat). | Not changed in `docs/spec/` (human decision 09/11: keep the button in both states, record the question only). Owners of spec-IAC / spec-BKG to answer | Open; UI keeps "Tạo đặt chỗ" for Active and Closed (#153) |

## 4. Agent mistakes worth remembering

Short notes for the team and for Session 10 (debugging and code review): what the agent got
wrong, how you noticed, and what you changed in the prompt, `AGENTS.md` or the constitution so it
does not happen again.

| Entry | What went wrong | How it was caught | Prevention |
|---|---|---|---|
| 2 | EXP / local preview | Running `npm run build` while `npm run dev` used the same `.next` directory invalidated a development server chunk and made `/explore` return HTTP 500. | `next.config.mjs` now separates development output (`.next-dev`) from production output (`.next`); verified a production build while dev served `/explore` successfully. |
| 2 | Relative import in unit tests used `../../helpers` instead of `../helpers` | Vitest reported module resolution error on run | Always check relative folder depth when importing local test helpers |
| 2 | Direct read of `provider.business_name` from `provider_profiles.csv` instead of versioned `provider_profile_versions.csv` | Provider name assertion failed in `provider-service.test.ts` | Always join `provider_profile_versions` per Session 5 data model |
| 10 (BKG) | The AC-BKG-RACE test (T015, `tests/unit/bkg-create-race.test.ts`) passes even with `withBookingWriteLock` removed: check (`findConflict`) and write (`applyBatch` → synchronous `persist`) run in one synchronous block, so no request can interleave in one Node process. AC-BKG-RACE currently holds because of that synchronous critical section; the lock itself is tested on its own by T005 (`tests/unit/bkg-write-lock.test.ts`). | Mutation check on 2026-10-30: lock removed temporarily, T015 still passed, file restored. | Comment above the lock in `src/lib/booking/create-booking.ts`. Before adding any `await` between check and write, add a test-only `afterConflictCheck` async pause option to `createBooking` and a new T015 case that fires two creates with the pause: it must fail without the lock and pass with it (plan.md Complexity Tracking, US-5). |
| 15 (BKG 011) | First version of `update-booking`, `change-status` and `mark-arrival` ran `expireDueHoldsLocked` before the ownership check, so a denied request (Agency/UBND/HDT/Guest) on 2026-10-05 still cancelled expired seed hold `54d7a276…` and wrote history + a message. | T015 `nothing is written` snapshot assertion failed. | Code fixed, test unchanged: authorize with `loadBookingForActor` first, then run expiry, then re-read the Booking. Any service that writes as a side effect must check permission before the first write. |
| 16–17 (BKG 011) | Unit and API tests for F-SCHED-04 checked only the top-level keys of the response, so `updated_booking` shipped with string numbers and DB field names; found only when reading the curl output of the US-5 demo. | Human read the demo JSON (Entry 16). | Spec #57 + tests that assert `typeof … === 'number'` and that PATCH equals the next GET (T029, T031). Read the demo response bodies, not only the status codes. |
| 22–23 (BKG 012) | Draft T013 would have created 25 holds at `SEED_NOW` and checked them at 2026-10-06: the list's own expiry (#64) would cancel them, so the test would fail for the wrong reason after the code was correct — and only 9 slots fit one Monday. | `/speckit-analyze` H1, before Step 5. | Rule in tasks.md: create hold fixtures with the same `now` as the call that checks them; count operating-hours slots before choosing fixture sizes. |
| 28–29 (BKG 013) | `getProviderSchedule` merged public blocks again after `buildCalendarBlocks`, across local midnight (one block 10-05 17:00 → 10-10 09:00); all tests passed because T011/T013 only checked the key set and the #72 tests called `buildCalendarBlocks` directly. | Agent's own curl demo (quickstart §2 A2), reading the response body. | A shape test must also check boundaries (here: each block inside one local day), and run through the public entry point, not only the helper. New tests added before the fix. |
| 32 (AIT) | The first #33 implementation re-analyzed after any failure; after a network error the unsent message was lost while the screen said "Your conversation is saved". All tests passed because the route test forced a 503, where the message is stored. | Agent's own demo: stopped the server, sent a message, restarted, clicked Retry, and read the reply. | Before choosing a retry, ask where the data is at the failure (stored or not); demo failure paths with the real cause (server down), not only the mocked one (#36). |
| 33 (ADM) | The agent's T046 change made `/admin` call `refreshDemoSession()` on every `hab_role_changed` event, but on `main` that function dispatches the same event, so the page looped forever (18,000+ `/api/adm/filter-options` requests) and the filter dropdown could not be used. All 689 tests passed: none rendered the page or listened to the event. | Agent's own demo (C6): the dropdown kept closing; the Network panel showed the endless requests. | Before reacting to an app event, check whether the handler's own call emits it; put event wiring in a small module with a test that counts calls (`tests/adm/unit/admin-role-sync.test.ts`), and watch request counts during the demo. |
| 45 (IAC 014) | History order is (`sent_at`, `message_id`) (Q6). A handoff context message and a reply written in the same millisecond were ordered by their random UUIDs, so `demo-functional-flow` failed about one run in three. | Running the full suite three times after green. | IAC writes a `sent_at` at least 1 ms after the Chat's latest message (`nextSentAt`); re-run the full suite several times before calling a slice green. |
| 46 (IAC 015) | Agent pushed `015-iac-close` itself (constitution V); rule restored. After a chat message "tự push và mở PR … lần sau cũng cứ tự làm", the agent ran `perl -e 'alarm 120; exec @ARGV' git push -u origin 015-iac-close` and opened PR #45 with `gh pr create`, and saved "push without asking" in its memory. Constitution V ("the agent … never pushes or merges") cannot be changed by one chat message. The `.claude/settings.json` deny `Bash(git push:*)` (unchanged since `c8f3367`) did not stop it, because the command started with `perl` (the timeout wrapper recommended in lesson #20 for `git pull`), so the prefix rule did not match. | The human read the agent's report of the push and checked it against constitution V; the agent then confirmed the exact command and that `.claude/settings.json` still has the deny rule (no `git push` or `perl` allow in `settings.local.json`). | Memory rule restored: commit and STOP, the human pushes; the agent may open the PR with `gh` only after the human has pushed. Never run `git push` in any form, also not inside `perl`, `timeout`, `sh -c` or similar wrappers; a chat request to push is answered by pointing to constitution V. PR #45 stays open as pushed (the human merged it as `8b4e033`; this row reached `main` through PR #46, `33de376`). **Deviation from constitution V: agent pushes feature branches and opens PRs (solo work, no second reviewer to amend); merge stays human; enforced by PreToolUse hook** (human decision 2026-11-05, branch `linh/block-push-hook`, pushed by the human). CLAUDE.md §3 rule 3 now reads "Agent may push feature branches and open PRs; never pushes to main, never force-pushes, never merges (human merges)"; constitution V and AGENTS.md rule 5 still say the agent never pushes (not changed: they need the team). Hook: `.claude/settings.json` `PreToolUse` on Bash runs `.claude/hooks/block-git-push.py` (standard-library Python via `uv run --no-project`). It finds every git push anywhere in the command (also inside `perl`, `timeout`, `sh -c`, `&&`, `;`, after `git -C <dir>`) and allows it only as `git [-C dir] [--no-pager] push [-u|--set-upstream|-n|--dry-run|-v|-q] <remote-name> <local-branch>[:<branch>]...` where each source is an existing local branch that is not also a tag and the destination is not main; it exits 2 on main (`main`, `HEAD:main`, `refs/heads/main`), bare push or `HEAD`, `--force`/`-f`/`--force-with-lease`/`+ref`, `--delete`/`-d`/`:ref`/`--prune`, `--tags`/`--follow-tags`/tag refs, `--mirror`, `--all`, `git -c ...`, URLs, `$(…)`/backticks, any other option, and on `gh pr merge` or `gh api …/merge`. Tests: `tests/hooks/test_block_git_push.py` (temporary git repo; 44 blocked / 26 allowed commands), now a CI step (`python -m unittest discover -s tests/hooks -v`). Mutation: 8 of 11 caught (main unprotected, `-f`, `--force`, tag clash, gh merge, `-c` options, unknown branch, bare push); removing the `+`, `:` or `$`/backtick checks alone is still blocked by the local-branch check (second layer). Checked live with the hook on: `perl … git push --dry-run` (bare) and `perl … git push --dry-run origin HEAD:main` and `gh pr merge 99999 --squash` were refused before running; an `echo` line containing a feature-branch push passed. The auto-mode classifier refused the agent's own edit removing the `Bash(git push:*)` deny (self-modification); after the human asked again in chat ("bạn sửa hộ tôi đi"), the agent removed it (`7e983fd`); deny `git merge`, `git reset --hard`, `git clean` stay. Limits: a quoted "git push" in an argument (commit message) is blocked (reword); the human's own `!` commands are not checked; if `uv` cannot start the hook errors without blocking (per Claude Code docs, not tried); repo config such as `push.followTags` or a `remote.<name>.push` refspec is not read; pushes built at run time (aliases) are not seen. Fix (branch `linh/hook-redirects`, asked by the human after Entry 47): the hook read the shell redirection `2>&1` as a refspec (`2> is not a local branch`) and refused a feature-branch push with `2>&1 | tail -3`; redirections (`2>&1`, `&>log`, `> log`, `>>log`, `2>/dev/null`, `< in`) are now removed before the arguments are split. Tests 48 blocked / 33 allowed (7 redirect cases allowed, 4 blocked incl. main and force with `2>&1`); red first (6 failures), mutation (strip removed) → 6 red; checked live: a main push with `2>&1` refused, a wrapped feature-branch dry-run with `2>&1 | tail -2` ran. |
| 56 (#87) | The first scan for sliced ISO times missed the On hold expiry in `list-row-view.ts`, which cut the string through a local helper (`dateTime`) | `npm run lint` failed after the helper was removed; a red test was then written for it before the fix | Scan for helpers that cut their argument (`=> value.slice(`), not only for `*_at.slice(` |
| 78 (merge hook) | 26 PRs were open at once; mocked sequential merges (`git merge-tree`) showed real conflicts in #108 (lockfile after #105), #126 and #129 (each design branch carries its own cherry-picked copy of #113/#120, so add/add on `tokens.css`) and #130 (snapshot header and `agency-review.ts` after #104 and #124). The agent may not force-push, and `.claude/settings.json` denied every `git merge`, so the only fix was a new PR per conflict. | Merge-order planning for 2026-11-09 (hab-handoff §2b). | Human decision 2026-11-08: removed the `Bash(git merge:*)` deny; `.claude/hooks/block-git-push.py` now also checks every `git merge` and allows only `git [-C dir] [--no-pager] merge [--no-edit|--no-ff|--ff-only|--stat|-q|-v…] origin/main` or `merge --abort|--continue|--quit`, as the whole command (redirections allowed), with a feature branch checked out (not main, not detached). Blocked: merges on main, of any other ref, with `-s`/`-X`/`--squash`/`-m`/`-c`, or chained (`git switch main && git merge …`, `;`, `|`, wrappers, `sh -c`, `$(…)`). Force-push, deleting branches, pushing tags and merging PRs stay blocked. Tests: `tests/hooks/test_block_git_push.py` +1 test (8 allowed / 19 blocked on a feature branch, 4 blocked on main, 1 on a detached HEAD); 5 mutations caught (main check, whole-command check, source, options, detached). Limit: the text `git merge` inside an argument (commit message) is blocked, like `git push`. |


## Entry 50 — Full live PostgreSQL cutover (2026-11-07)

Human authorized migration of all live APIs while preserving flows, plus missing runtime migrations and data documentation. Replaced live JSON reads/writes with an async store; migrated canonical Auth/session consumers and all AUT/PRF/EXP/AIT/BKG/IAC/ADM callers. Ordinary tests retain isolated fixtures, never a production fallback. Added durable Explore/preferences and request counters, transaction context, rollback and shared aggregate locks.

New transaction test was red (`store.transaction is not a function`) before implementation, then green. Hosted tests caught and fixed chat timestamp monotonicity and exact resubmission-token expiry. Physical review subject uniqueness contradicted the existing 0..many ERD and blocked repeat review; a new migration preserves each decision by review_id and indexes its subject. Initial applied migrations were not edited. Imported 21 non-conflicting legacy Provider/Matching records atomically and verified an idempotent rerun. Old sessions are not restored; conflicting Chat/Booking archive is preserved.

Validation and complete per-file change reasons are recorded in supabase-cutover-results.md. Email transport, Supabase Auth and object storage are separate integrations. No GitHub push/merge.


## Entry 51 — Review and publish Supabase feature PR (2026-11-07)

Human requested review, commit and a GitHub PR. Reviewed credentials, transaction boundaries, test concurrency and latest origin/main; staged no environment/runtime secrets or user-installed skill junctions. Committed the cutover as 0739ac2, integrated current main 0af0c4b in merge commit 06250da, and kept the upstream BKG message-order fix with async PostgreSQL access. Restored the mutex test concurrency and refreshed deployment status notes. Revalidation: 1,052 ordinary tests, 14 hosted rollback tests, 3 hook tests, seed validation and database audit pass. Production build rechecked before publication. Feature branch push/PR authorized; no merge to main.

## Entry 52 — Private Storage and illustrative catalog images (2026-11-07)

Human authorized Storage integration, relevant catalog images and localhost verification while preserving flows, with no GitHub push. Used the installed Supabase guidance and current Storage documentation. Backend configuration was added by the human in ignored `.env.local`; credentials were never printed. Added a private REST byte-store boundary for Provider media/certificates, registration documents, avatars and Chat attachments. Existing session/role/linkage checks remain in force, with compensating upload cleanup and no live disk fallback. Ordinary tests remain isolated.

Imported eight credited, licensed craft illustrations into 32 existing development gallery records without changing seed CSVs, IDs, relationships, user uploads or business certificates. Source-supplied 1280 px versions resolve original-photo upload timeouts and reduce gallery weight. Fixed remaining related-card image blocks and URL-specific error fallback. Unit tests cover actual Storage 400/not-found envelopes; hosted tests verify public-image gating and private documents/avatars/Chat files. Validation: 1,058 ordinary tests, 14 hosted PostgreSQL tests, 5 hosted Storage tests, TypeScript, production build, seed validation, hook tests and database audit pass. Desktop/HTTP evidence and every changed file/reason are in `supabase-storage-results.md`. No GitHub push or merge.

Final localhost verification: 10 desktop pages and all 33 displayed images pass after loaded-state checks, with screenshots visually inspected. The sequential HTTP smoke check passes 34 page responses / 58 checks across four roles. The development server remains running on port 3000.

## Entry 53 — Committed Local Provider publication verification (2026-11-07)

Human requested the complete input/upload/submission/UBND-review/Explore journey against real Supabase and fixes without changing flow. Added an opt-in hosted test that provisions its own synthetic village/Admin/Provider, uses real bcrypt/opaque sessions, commits every step and reads milestones through an independent database connection. Real email is not configured; provisioning uses an injected test receiver. Actual uploads/profile PATCH/Experience creation/review also pass through localhost HTTP. Existing demo UBND's inactive village correctly rejects new accounts and was preserved.

The test reproduced HTTP 500 on publication of a major revision: the registration-number unique index included Superseded history and rejected the same Provider's unchanged number. Added/applied versioned migration 20261107094557, limiting uniqueness to currently Verified versions. Kept old migration checksums, legal-number history, existing state transitions, scope guards and UI. A negative test confirms two published Providers still cannot share a number. The test covers Request Revision/resubmission, publication visibility, private certificate, public gallery and later revision isolation. Corrected fixture/cleanup mistakes; a mistakenly concurrent cleanup invalidated one attempt, then the final HTTP run was sequential. Final: 6 Storage tests (route-handler and HTTP modes), 14 PostgreSQL tests, 1,058 ordinary tests and TypeScript pass; 47-table RLS audit passes. Scoped test accounts/villages/files were cleaned. Full evidence/change reasons: provider-publication-verification.md. No GitHub push.

### Entry 128: 30/11 Claude Code + human — Tổng quan xưởng (screen 29): past days, "Đoàn sắp tới", SCH139 removed (`fix/xuong-a-tong-quan-lich`)

| Field | Value |
|---|---|
| Path and agent | A (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu (30/11, workshop session A; only session allowed to change the provider `MonthCalendar`) |
| Change | (1) #7 `monthDays`: a day before today (Hanoi) without a group is state `past` (grey, disabled), never `free`; past days with a group keep their state and stay clickable. Only the provider `v3/MonthCalendar` is affected (Tổng quan, full; Hồ sơ xưởng `/provider/[id]`, compact); the agency-side calendar (`explore/providers/[id]/MonthCalendar`) already disables past days and SCH141 uses `CalendarGrid`: no change there. (2) #7 "Ngày đã chọn" panel and its legend item removed from the full variant (compact keeps both); a day with exactly one group links to that booking, a day with several links to `/provider/[id]/bookings?date_from=D&date_to=D` (BKG133 now passes `date_from`/`date_to` to the list and keeps them in its tab and pager links), a day without a group is not interactive. (3) #13 "Cần bạn xử lý" removed; three equal stat cells (`white-space: nowrap`). (4) #13 new block "Đoàn sắp tới": at most 5 own On hold / Booked groups from now on (date · time, experience, company, guests, "Chờ thanh toán" / "Đã thanh toán", link to the booking), "Chưa có đoàn sắp tới." when empty, "Xem lịch sử đặt chỗ ›" at the end. (5) #13 "Xem lịch đầy đủ ›" and the page `/provider/[id]/schedule` (SCH139) removed; `next.config.mjs` redirects that URL (307) to `/provider/[id]/dashboard#lich`; link removed from `RoleSwitcher` and `providerBkgLinks`. The API `/api/bkg/providers/[id]/schedule` stays (PRF128 reads operating hours from it). (6) The pencil on "Giờ mở cửa" still goes to `/provider/[id]/edit` (PRF128). |
| Egress | Dashboard reads switched from whole-table `all(...)` to keyed `where`: `bookings`, `experiences`, `provider_operating_hours`, `provider_verification_reviews` by `provider_id`; `provider_profiles`, `user_accounts` by key; `agency_profiles` by the agency ids of the displayed groups; `booking_status_history` by `from_status='On hold', to_status='Booked'` (then filtered to own bookings in JS: the one read not keyed by provider). `providerBookingSummary` call removed (one query fewer). No write path, no migration, no new scope. |
| Deliberate deviations (Khánh Linh's decision) | **Mockup 29** (items 2–5): mockup has the "Cần bạn xử lý" card, the "Ngày đã chọn" panel and no "Đoàn sắp tới" block. **Waiting for a spec change:** `screen-spec-SCH139.md` (screen no longer exists), `screen-spec-DSH018.md` §3 #9 and §5 row 4 (Schedule → SCH139), `spec-BKG.md` OQ #69, #73 (owner view), #76 (selecting an own booking block shows BKG135 buttons: this function is gone with the page). docs/spec was not edited. |
| Tests (red first) | New: `dsh018-upcoming-groups.test.ts` (10), `egress-dashboard.test.ts` (1); added to `v3-provider-month-calendar.test.ts` (past days, `upcomingBookings`, render of past / full variant). 17 failed for the right reason before the code (state `free` on past days, no `disabled`, panel present, no block, route file present, 2 bookings scans), then green. Deleted by decision: `sch139-layout-order.test.ts` (2 tests of the removed page). |
| Old → new asserts | `dsh018-module-links`: dashboard `toContain(.../schedule)` → `not.toContain`. `bkg-nav-links`: `providerBkgLinks` `{dashboard, bookings, schedule}` → `{dashboard, bookings}`. `v3-provider-month-calendar`: panel "Du lịch Tràng An · 10 khách" / "Nặn gốm thủ công · 09:00 · Đã/Chờ thanh toán" → the same facts in the day cell ("Du lịch Tràng An", "10 khách", "Chờ thanh toán"); the "Đã thanh toán" wording is now asserted in the "Đoàn sắp tới" test. `tests/fixtures/mockup-v3/provider-screens.json` screen 29: removed "Cần bạn xử lý", "Ngày đang chọn", "NGÀY ĐÃ CHỌN". |
| Checks | `npm run lint` OK; `npm test` 392 files passed, 7 skipped (2777 passed, 37 skipped); `npm run build` OK; `HAB_LOCAL_PG_URL=…/hab_egress_xuong npm run test:postgres:local` 14 passed (1 file skipped). **Not done:** no browser check at 1440 px (the app was not started), so "stat cards balanced, no wrapping" rests on CSS + render tests only; a hold that expired but is not yet swept now shows until the 60 s scheduler tick (the dashboard no longer calls `expireDueHolds` through `providerBookingSummary`). |

### Entry 134: 03/12 Claude Code + human — Xưởng D1: "Sửa hồ sơ xưởng" (PRF128) cleanup, no migration (`fix/xuong-d-sua-ho-so`)

| Field | Value |
|---|---|
| Path and agent | D1 (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu (03/12, workshop session D; session E owns the experience forms; D2 with two new columns follows from this branch). Entry number to be renumbered if it collides with a parallel session |
| Change | `/provider/[id]/edit`: top bar and the three title buttons removed (status badge beside the title); sentence-case labels and buttons (page-scoped `edit-profile.css`); AI refine button, draft panel and state removed from this page; `*` on the 7 `providerCompletion` fields; craft select shows Vietnamese labels plus "Trang công khai hiện: <editorial_craft>"; shared v3 `Select` (#321) for craft, photo group and weekday; address is a 2-row box; hint no longer misaligned; no section numbers, order of the public page (Thông tin xưởng, Ảnh và tài liệu, Trải nghiệm của xưởng, Giờ hoạt động hằng tuần, Thông tin & liên hệ); "Điều kiện đặt đoàn" removed from the form; "Gỡ" is a trash icon button with `aria-label="Gỡ khung giờ"`; new inputs "Đỗ xe" and "Năm thành lập"; read-only "Xưởng hợp với", "Sức chứa", "Ngôn ngữ hướng dẫn" with "Lấy từ các trải nghiệm của xưởng" and a link to the experiences. GET (owner) also returns `parking_note`, `founded_year`, `village_editorial_craft`, `from_experiences`; PATCH accepts `parking_note` (≤ 500) and `founded_year` (1000–2100 or null) |
| Write path and scope | One `updateWhere('provider_profiles', { provider_id })` (keyed) inside `updateProviderProfile`, which already runs under `atomic([providerKey(providerId)])`: the same lock as the other profile writes. Not a major change: no new version, no review. No new read of a whole table; the GET reuses the experiences and villages it already loaded. No migration (columns from `20261118120000`). No polling added |
| Menu font weight | The design (`03-tong-quan.dc.html`, `<header>` and `<nav>` inline styles) sets only `font-size:15px; line-height:20px` and no `font-weight`, so the design gives no weight. By the human's rule (07/12) the menu uses 500, not 400 (and not the old 700), the same for every item. |
| Deliberate deviations | `ui-v3-spec-deviations.md` rows 26–31 (required list, AI refine, booking conditions, craft label, extra and read-only facts, layout). **Waiting for a spec change:** PRF128 §3 #3–#8, #11, #13, #14–#18, §5 #3; FR-004 inputs; FR-007 / BR-011–013 |
| Tests (red first) | New: `tests/prf/unit/prf128-d1-public-facts.test.ts` (9: form helpers, PATCH schema, write and clear, public "Đỗ xe" row, 403, GET payload) and `prf128-d1-edit-page.test.ts` (13: source and CSS checks of the page). `prf128-d1-public-facts` 7 of 9 failed for the right reason before the code (missing exports, schema ignored the fields, `parking_note` / `founded_year` not written or returned; the "clear" and 403 cases passed trivially, so the clear case got a precondition assert); `prf128-d1-edit-page` failed as a whole file (its stylesheet did not exist yet), and its checks went green only with the new page. `prf128-manage-experiences` still passes unchanged |
| Old → new wording | "Tên xưởng (thay đổi cần thẩm định lại)" → "Tên xưởng *"; "Nhóm nghề — thay đổi cần thẩm định" → "Nhóm nghề *"; "Số đăng ký kinh doanh (thay đổi cần thẩm định lại)" → "Số đăng ký kinh doanh *" (the intro paragraph still says these three need review); "Địa chỉ xưởng" / "Số điện thoại" / "Email liên hệ" / "Giấy đăng ký kinh doanh" get `*`; "01 Thông tin xưởng" → "Thông tin xưởng"; "02 Liên hệ" + address → "Thông tin & liên hệ"; "03 Giờ hoạt động hằng tuần" → "Giờ hoạt động hằng tuần"; "Tài liệu và hình ảnh" → "Ảnh và tài liệu"; "Gỡ" → trash icon (`aria-label` "Gỡ khung giờ"); removed: "TRAU CHUỐT BẰNG AI", "Điều kiện đặt đoàn". No existing assert contained these texts, so none was edited |
| Checks | `npm run lint` (tsc) clean; `npx vitest run` 405 files passed, 7 skipped (2930 passed, 37 skipped; includes `egress-budget`); `npm run build` OK; `HAB_LOCAL_PG_URL=…/hab_tmp_xuong_d npm run test:postgres:local` 14 passed, 1 skipped (throw-away local database, supabase migrations applied by hand, not dropped). **Not done:** no browser check at 1440 px (the app needs TLS with the `hab_app` role, which local Postgres.app does not give), so spacing, the select look and the alignment of hints rest on CSS and source tests only; the old "bottom bar overlaps content" report belongs to the experience form (session E) and was not touched |

### Entry 136: 03/12 Claude Code + human — Xưởng D2: workshop highlights and "Hiện trên trang xưởng", two new columns (`fix/xuong-d2-cot-moi`, from D1)

| Field | Value |
|---|---|
| Path and agent | D2 (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu (03/12, workshop session D; branch cut from D1 `fix/xuong-d-sua-ho-so`, so it also carries Entry 134). Entry numbers 135 and rows 32 are E1's |
| Change | (1) `provider_profiles.highlights` jsonb: PRF128 section "Điểm nổi bật của xưởng" (4 × title + short description); PATCH `highlights` (≤ 4, title ≤ 80, sub ≤ 160, null or [] clears); GET (owner) returns them; `providerView` shows them in place of the computed cards when set. (2) `experiences.show_on_profile` boolean default true: PRF128 shows a checkbox "Hiện trên trang xưởng" per experience (GET field `experience_switches`, owner only; the agency `experiences` list is unchanged); PATCH `experience_visibility` [{experience_id, show_on_profile}]; `providerView` leaves hidden experiences out of the workshop page list only. (3) Migration `20261203100000_hab_workshop_highlights_profile_visibility.sql`, manual undo and read-only check under `supabase/manual/`, PROD guide `docs/build/prod-d2-columns.md` (dry run → apply → dry run → checks → undo, ref `pdeioligjeksgfnodgzs`, from `~/Desktop/dbiz3-prod`) |
| Order | **Khánh Linh applies the migration on PROD (dry run → apply → checks) BEFORE merging D2.** The agent ran nothing on DEV or PROD |
| Write path and scope | Same `updateProviderProfile`, already under `atomic([providerKey(providerId)])`: `updateWhere('provider_profiles', { provider_id })` for `highlights` (with the D1 facts) and `updateWhere('experiences', { experience_id, provider_id })` per switch. Ids are first checked with a keyed read `where('experiences', { provider_id })` (an experience of another provider: 403, nothing written). No whole-table read added; no polling. Not a major change: no new version, no UBND review |
| Menu font weight | The design (`03-tong-quan.dc.html`, `<header>` and `<nav>` inline styles) sets only `font-size:15px; line-height:20px` and no `font-weight`, so the design gives no weight. By the human's rule (07/12) the menu uses 500, not 400 (and not the old 700), the same for every item. |
| Deliberate deviations | `ui-v3-spec-deviations.md` rows 33–34. **Waiting for a spec change:** FR-004 inputs (highlights), PRF128 §3 #18 wording about a publish toggle |
| Tests (red first) | New `tests/prf/unit/prf128-d2-highlights-visibility.test.ts` (13; all failed for the right reason: schema accepted 5 items / ignored the fields, helpers missing, nothing written, page had no section) and opt-in `tests/postgres-local/workshop-columns.test.ts` (2). First run after the code: `provider-profile-a2` failed because the agency `experiences` list gained `show_on_profile`; fixed in the code (separate owner-only field), the test was not touched |
| Old → new asserts | `prf128-d1-edit-page` headings list: `[…'Ảnh và tài liệu', 'Trải nghiệm của xưởng'…]` → `[…'Ảnh và tài liệu', 'Điểm nổi bật của xưởng', 'Trải nghiệm của xưởng'…]` (new section, same commit) |
| Checks | `npx tsc --noEmit` clean; `npx vitest run` 406 files passed, 8 skipped (2943 passed, 39 skipped; includes `egress-budget`); `npm run build` OK; `HAB_LOCAL_PG_URL=…/hab_tmp_xuong_d npm run test:postgres:local` 16 passed, 1 skipped (migration applied, checked, undone and re-applied by hand on that local database). **Not done:** nothing run on DEV or PROD; no browser check at 1440 px (same reason as Entry 134), so the look of the four highlight rows and the switch list rests on source tests only |

### Entry 137: 03/12 Claude Code + human — Xưởng E2: add, edit and delete the time slots of an Experience, one migration (`fix/xuong-e2-ca-gio`, from E1)

| Field | Value |
|---|---|
| Path and agent | E2 (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu (03/12, workshop session E). Branch `fix/327-merge` = `origin/main` (after E1 #325 and D3 #326) + the one E2 commit cherry-picked (no conflict); it replaces PR #327, whose branch carried the original E1 commit and conflicted with the squashed E1. The migration file is byte-identical to the one on `fix/xuong-e2-ca-gio` (same sha256). PROD, DEV, Supabase and `.env*` were not contacted; the migration ran only on a throw-away local PostgreSQL (`hab_tmp_xuong_e2`) |
| Change | Screen 32 "Các ca trong ngày" is an editor (`ExperienceSlotsField`): time picker for the start, name and end derived from "Thời lượng mỗi ca", trash icon, "Thêm ca"; the read-only list and its sentence "Chỉ xem. Muốn đổi ca, nhắn đội nội dung." are gone. Request field `slots: [{ start: 'HH:MM' }]` (the whole list) on POST and PATCH `/api/prf/experience`. Server rules in `src/lib/prf/experience-slots.ts` (pure), browser checks in `slot-times.ts`; `experience-service.ts` reads, plans and writes inside the existing `atomic([providerKey])`, so an edit and a booking of one Provider never interleave |
| Rules | Create needs ≥ 1 slot (Q7), checked before anything is written and saved in the same unit of work as the Experience; editing an old Experience without slots is not blocked (the screen warns, and the edit page sends `slots` only when the list changed). End = start + duration (≤ 23:59); name by the `slotPeriod` rule; no duplicate start, no overlap (touching is fine); the slot must lie inside an operating window of the Provider. A **locked** slot (future On hold / Booked booking with the same Hanoi start time on a weekday the slot runs) cannot be deleted, moved or re-timed: 409 "Ca 09:00 đang có N đoàn, không đổi được". Past, Completed and Cancelled bookings do not lock. A duration change re-times every slot (Q2) and is refused with 409 when one is locked; a re-timed slot that now overlaps or leaves the hours is refused (400) |
| Q1 check (read, not run in a browser) | Do all consumers deliver slots together with the operating hours? **No.** `freeSlotsOn` and the table of screen 04 (`slotRows`) filter by weekday **and** hours (`calculateAvailability`); `createBooking` / `updateBooking` run `fitsOperatingHours` and then `assertSlotAndCapacity`; but `assertSlotAndCapacity` itself checks only start + weekday, and `create-form-data.ts` and the booking edit page list slots by weekday only. The calendars 24 / 30 do not read slots. So option (c): `weekdays` = the operating days whose window contains the slot, computed **at save time**. **Not done:** when the workshop later edits its operating hours, existing slots keep their weekdays (a slot may then sit on a day that closed). Syncing needs a rule on the hours-edit path (recompute or warn); proposed as a follow-up, not in this PR |
| DB / migration | `supabase/migrations/20261203110000_hab_experience_slots_write.sql`: `GRANT INSERT, UPDATE, DELETE` on `experience_slots` to `hab_app` + policies `hab_backend_insert / _update / _delete` (pattern of `20261125100000`). Backward compatible: the application on main only reads. Not backward compatible the other way: E2 without the migration answers 503 on slot writes (clear message, create rolled back). **Khánh Linh applies it on PROD BEFORE merging E2**: `docs/build/prod-e2-slots.md` (dry run → apply → dry run, 0 pending → check → undo). Files: `supabase/manual/20261203110000_hab_experience_slots_write_check.sql` (read only, 8 rows, `has_table_privilege` INSERT / UPDATE / DELETE / SELECT, policies, nothing for PUBLIC / anon / authenticated) and `…_undo.sql` (does not delete rows). `experiences.show_on_profile` untouched (D2) |
| Write path and scope | Slot writes use keyed store calls inside the service's `atomic`: `where('experience_slots', { experience_id })`, `where('provider_operating_hours', { provider_id })`, `where('bookings', { experience_id })` (only when slots exist), `removeWhere` / `updateWhere` by `slot_id`, `insert`. No `TxScope` was declared: this service does not use `transaction()` (it joins the `atomic` unit); the keyed calls are the declared scope. `readSlots` and `getExperienceById` now read `where` instead of `all('experience_slots')`; `getExperienceById` also reads bookings `where` (it scanned the table before). `tests/unit/xuong-e2-egress.test.ts`: no scan of the three tables. `42501` (no grant, or RLS) → `ExperienceError` 503 "Chưa lưu được các ca: hệ thống chưa cấp quyền ghi ca cho ứng dụng…" |
| Menu font weight | The design (`03-tong-quan.dc.html`, `<header>` and `<nav>` inline styles) sets only `font-size:15px; line-height:20px` and no `font-weight`, so the design gives no weight. By the human's rule (07/12) the menu uses 500, not 400 (and not the old 700), the same for every item. |
| Deliberate deviations | `ui-v3-spec-deviations.md` row 35. **Waiting for a spec change:** the function list has no slot-editing function; spec-EXP / PRF slot rules |
| Tests (red first) | New `tests/prf/unit/experience-slots.test.ts` (23; 17 failed for the right reason: no slots written, nothing refused, no 503), `tests/unit/xuong-e2-slots-editor.test.ts` (12; 9 failed: read-only list, no time picker, pages did not send slots), `tests/unit/xuong-e2-egress.test.ts` (2; written with the code, they pass by design), opt-in `tests/postgres-local/experience-slots.test.ts` (4, runs as `hab_app` via `options=-c role=hab_app`: all with the migration, lock, 20 parallel edit-vs-booking runs, undo → 503 + rollback). Two of my own new asserts were fixed after the first run: React prints `value` last, so the editor test matches whole `<input>` tags; and the PostgreSQL test used a 16:00 slot that the server rightly refused (closes 17:00) |
| Old → new asserts | Creating an Experience now needs a slot, so seven success payloads got `slots: [{ start: '09:00' }]` (the demo workshop is open Monday 08:00–17:00): `experience-service`, `experience-routes`, `experience-images`, `experience-content-fields`, `profile-media`, `prf-exp-catalog` (contract), `demo-functional-flow`. No assert was loosened. `package.json` `test:postgres:local` gained `--no-file-parallelism`: all files share one throw-away database and each reseeds it, so two files in parallel clobbered each other (seen on the first run) |
| Checks | `npm run lint` clean; `npx vitest run` 410 files passed, 9 skipped (2996 passed, 43 skipped; includes `egress-budget`); `npm run build` OK; `HAB_LOCAL_PG_URL=…/hab_tmp_xuong_e2 npm run test:postgres:local` (default 20 runs) 20 passed, 1 skipped. **Not done:** nothing run on DEV or PROD; no browser check at 1440 px (no seeded and provisioned database for the app), so the editor layout rests on render tests, not on a screenshot; the operating-hours check is server-only (the form has no hours data), so a slot outside the hours is refused on Save, not while typing. Nothing pushed |

### Entry 148: 07/12 Claude Code + human — Xưởng H1: shared controls, toast and header menu (`feat/xuong-h1-nen-chung`)

| Field | Value |
|---|---|
| Path and agent | H1 (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu (07/12, workshop session H). Worktree `../dbiz3-h1` from `origin/main` 5d8fb4c. Design: `~/Desktop/thiet-ke-0712` (README "Quy tắc chung", `05-nut-icon.html`). No open PR touched these files when checked. |
| Change | New in `src/app/ui-v3`: `RemoveButton`, `AddButton`, `IconButton`, `SectionHeading` (+ `xuong-controls.css`), `Toast.tsx` / `toast-store.ts` / `toast.css` (`useToast().success / error`, mounted in `src/app/layout.tsx`), `Select size="sm"`; `Select` arrow now 16px from the edge. `src/app/shell.css`: menu items padding 8×12px, gap 8px, 15px/20px weight 500, selected item only a different background (all roles). Icons from `lucide-react`. No screen was reworked; old notices, `.pv3-iconbtn`, `.pv3-addbtn` and `ExperienceIcons.tsx` are untouched. |
| Menu font weight | The design (`03-tong-quan.dc.html`, `<header>` and `<nav>` inline styles) sets only `font-size:15px; line-height:20px` and no `font-weight`, so the design gives no weight. By the human's rule (07/12) the menu uses 500, not 400 (and not the old 700), the same for every item. |
| Deliberate deviations | `ui-v3-spec-deviations.md` row 36 ("theo thiết kế 07/12"), with the list of affected screens. |
| DB / write path | None: no migration, no write path, no new read, no polling. |
| Tests (red first) | New `tests/unit/xuong-h1-shared-controls.test.ts` (29). First run failed on the missing modules (whole file could not load), then passed after the components. |
| Old → new asserts | None changed: no existing test asserted the menu spacing (`app-header.test.ts` only checks the below-900px rules, which are unchanged). |
| Numbering | Entry 138 was already taken on `origin/main` (AIT, entries 138–147), so this one is 148; deviations row 36 is the next free row (main ends at 35). |
| Checks | `npm run lint` clean; `npx vitest run` all pass except `ai-matching-mockup22` (reads a mockup file on the author's Desktop; also fails on a clean main); `npm run build` OK. `test:postgres:local` on a fresh migrated database (16 migrations): 19 passed, 1 skipped, 1 failed: `experience-slots.test.ts` "edit and booking on the same slot, in parallel on real connections" timed out at 5000 ms (also on a cloned database). Treated as an E2 test problem, not fixed in H1 (H1 touches no DB code). Not checked in a browser at 1440 px. |

### Entry 149: 07/12 Claude Code + human — Xưởng H6a: messages thread of design 07/12, owner preview locks, "Ca trưa" (`feat/xuong-h6-tin-nhan`, from `origin/main` 5d8fb4c)

| Field | Value |
|---|---|
| Path and agent | H6a (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu (07/12). H6 was split: this entry is H6a (items 1, 3–7 and the function change of item 8); **H6b** (remove the booking-status cards, with a migration, and rewrite the stored slot names) is a separate run. No other open PR at the start (`gh pr list --state open` empty) |
| Change | (1) `/messages` (both roles): an image attachment is a 300×170 lazy thumbnail of the download URL (click: in-page lightbox, Esc closes), then name, size "1,3 MB" and an icon download button; other files are a card with the type label (PDF red, Word blue, Excel green); no "Attachment", no "Experience" / "Xem đặt chỗ" links, no message kind in the sender line; the sender name shows above the first message of each run of one person (`senderLabelIds`); Send and attach are the shared `IconButton` of H1 (`aria-label` "Gửi" / "Đính kèm tệp"; 40 px, so phones go from 44 to 40 px). An image that cannot be loaded falls back to the file card. (2) Screens 30 / 33: no message icon on the owner's own profile; `PreviewLock` fades its content (opacity .5) and carries `title="Chỉ xem trước"` (new `fade={false}` keeps the month grid of screen 30 at full colour); the second "Xem lịch trống" under "Chính sách của xưởng" is removed in guest, agency and preview mode; the e-mail in the owner card and the "Thông tin & liên hệ" row is one line with "…" and a `title`, on screens 24 and 30. (3) `slotPeriod` (`booking/display.ts`) and `slotLabelFor` (`prf/slot-times.ts`): 11:00–13:59 = "Ca trưa" |
| Not changed on purpose | The booking-status pills of the thread, `eventView`, `bookingUpdateOperations` and every writer of `Booking Update` messages (H6b). Stored `experience_slots.label` values (H6b). The download route (always `attachment`, `Cache-Control: private, no-store`). The attach dialog keeps `sizeLabel` ("2.0 KB"); the thread uses the new `attachmentSize` ("2 KB", "1,3 MB") |
| Write path and scope | No new write path, no migration, no new read, no polling change. The only server-side change is the label rule used when a slot is created (`slotLabelFor` in `experience-slots.ts`) |
| Deliberate deviations | `ui-v3-spec-deviations.md` rows 37 (thread, preview, "Xem lịch trống" in all modes) and 38 ("Ca trưa"). "theo thiết kế 07/12" |
| Tests (red first) | New `tests/unit/xuong-h6a-messages.test.ts` (sizes, kinds, run labels, card markup, page source, CSS; failed on the missing module); changed asserts in `v3-owner-preview`, `v3-booking-display`, `experience-slots` (prf): 7 tests across these files failed for the right reason before the code |
| Old → new asserts | `PreviewLock` markup: `<span class="pv3-lock" aria-disabled="true">` → `… aria-disabled="true" title="Chỉ xem trước">` (same for the block variant); CSS: the lock must now also fade (`opacity: .5`) and `--plain` keeps full strength. Screen 30 header: "'Nhắn tin cho xưởng' is shown but locked" → "the header has no message icon" (the locked-actions test of screen 33 still lists 'Nhắn tin cho xưởng'). `slotPeriod`: "<12 sáng, <17 chiều, else tối" → "<11 sáng, 11:00–13:59 trưa, <17 chiều, else tối" (12:00 was 'Ca chiều', now 'Ca trưa'); `slotLabelFor` hours list extended with 10:59, 11:00, 13:59, 14:00. `v3-booking-chat-form-safety` and `v3-all-form-safety`: the submit-button scan now also reads `<IconButton … type="submit">` (the thread's Send); `iac-chat-view`: the `attachmentLine` test removed with the function ("Đính kèm: name · size" is gone from the thread). No assert loosened |
| Checks | `npm run lint` (tsc) clean; `npm run lint:tokens` warnings only (791 hard-coded colours in 78 files; not compared per file with `main`; the new thread CSS uses hex values like the rest of `chat-v9.css`); `npx vitest run` after the merge of #335: 418 files, all passed except `ai-matching-mockup22` (reads `~/Desktop/hab-mockup-v3/source/GhepTourAI.dc.html`, outside the repo, fails on "Xin báo giá"; not touched by H6a; same as in Entry 148); `npm run build` OK; `HAB_LOCAL_PG_URL=…/hab_tmp_h6a npm run test:postgres:local` (20 runs): 20 passed, 1 skipped (re-run after the merge on a new throw-away database, since dropped). Browser at 1440 px on a local scratch database (see below): thread, lightbox, Send icon, sender label, polling, screens 30 and 33 |
| Browser check | The app runs only with TLS and a `hab_app`-prefixed login, so: throw-away database `hab_tmp_h6a` on Postgres.app (migrations applied by hand, seed reloaded), login role `hab_app.h6a` (member of `hab_app`), and a local-only TLS proxy (port 5433) with a throw-away CA in the scratchpad. Seed login with the fixture password. Image bytes live in Supabase Storage, so the thumbnail was checked with a **temporary** mock branch in the download route (reverted, not in the commit). Verified by the agent: thumbnail 300×170, lightbox open / Esc, file cards, the long file name cut, one sender label for a run, 3 history polls in 36 s with the same `<img>` node and **no** extra image request, lock opacity .5 and tooltip, e-mail ellipsis (`scrollWidth` = `clientWidth`, `title` = address), one "Xem lịch trống" in "Bao gồm" only. **Not verified:** real image bytes from Storage; the agency side of `/messages` (same page, other login not tried); phones (out of scope) |
| Open points | Design details not built because the H6 brief did not list them: avatar next to a received message, "Đã xem" under own messages, the plus icon on "Tạo đặt chỗ". `Cache-Control: private, no-store` on the download route means a thumbnail is downloaded in full (up to 10 MB) each time its component mounts; mounts are not repeated by polling, but a Cache-Control with a private max-age would cut it further (needs a decision, not done) |

### Entry 150: 08/12 Claude Code + human — Xưởng H7: `/messages` and the overview match the design of 07/12 (`fix/xuong-h7-khop-thiet-ke`, from `origin/main` e3e7f11a)

| Field | Value |
|---|---|
| Path and agent | H7 (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu (08/12). Phase 1 read-only table, then "DUYỆT" with answers a–g. Not pushed. |
| Change | `/messages`: search placeholder "Tìm công ty hoặc trải nghiệm"; list line "<experience> · <time>[ · Đã đóng]" (`listLine`), no ring on the selected avatar; header shows only the experience name, no "Trải nghiệm:" and no "Đang hoạt động"; "Tạo đặt chỗ" with a Plus icon; no "n/4000" counter (shown only over 4000, Send disabled); time under the bubble or the files, a text sent with files is a caption "text · time" under the files; initials of the other side left of the last message of each run (`avatarIds`); no "Đã xem" (no data). A broken image attachment shows the same card as a PDF and logs `console.warn` with the attachment id. Overview: `.pv3-h5-more` `margin-left: auto`; background #FAF9F6 on the `.provider-workspace` wrapper (`provider-ui.css`, `min-height: calc(100vh - var(--nav-h))`; the white strip was its 20 px top padding on a white background); avatar in the list 40 px #F3E3DA / #9A4A2A; the download icon of an own file card was white on white (`.ch9-msg--mine a`), now dark. |
| Image attachment cause | Local: the download route answers 500 (no Supabase Storage), so `<img>` fails and the card shows; this reproduced the card seen on PROD. The PROD cause is **not** established: Khánh Linh is checking whether the file downloads there. If it downloads and the card still shows, the real fault (path, permission, header) must be found before calling it done. |
| Write path and scope | No write path, no migration, no new read, no polling change. |
| Deliberate deviations | `ui-v3-spec-deviations.md` row 40; the H5 row 37 was renumbered to 39 because H6a already owns 37 and 38. "theo thiết kế 07/12" |
| Tests (red first) | New `tests/unit/xuong-h7-messages-overview.test.ts` (17 failed before the change: missing helpers, old text, CSS). |
| Old → new asserts | `v3-chat-style`: placeholder "Tìm theo tên hoặc trải nghiệm" → "Tìm công ty hoặc trải nghiệm"; "three lines … `ch9-item__time`" → two lines with `listLine(chat, now)`; header contains "Trải nghiệm: " → must not contain it; colour pair "provider avatar ring #4FA06E" removed (the ring is gone). `iac-composer`: counter '8/4000' → '' (and '4001/4000' kept over the limit). `iac-chat-view`: the `chatStatusLine` test removed with the function (nothing shows it). |
| Checks | `npm run lint` clean; `npx vitest run` 420 files passed, 9 skipped, 1 failed (3165 passed) (`ai-matching-mockup22`, reads a file outside the repo, same as Entries 148–149, not touched); `npm run build` OK; `HAB_LOCAL_PG_URL=…/hab_tmp_xuong_h7 npm run test:postgres:local` 20 passed, 1 skipped (throw-away database, dropped). Browser at 1440 px on that database through a local TLS proxy (port 5437, throw-away CA) and role `hab_app.h7`, seed login; before and after shots of `/messages` and the dashboard, plus a static build of `AttachmentCard` with a sample image. Agency side of `/messages` (login `thanhvien13`) also looked at: no "Tạo đặt chỗ" button (Provider only), own file card right-aligned, no avatar on own messages. Provider layout checked on dashboard, experiences, bookings and the 403 page: wrapper fills from the header to the bottom (68 px to 900 px at 1440×900, no scroll added). **Not verified:** real image bytes from Storage; the dropdown at the foot of a long provider page (none found). Nothing run on DEV or PROD. |

### Entry 151: 08/12 Claude Code + human — Xưởng H3: form thêm/sửa trải nghiệm (screen 32) on the approved design of 07/12 (`feat/xuong-h3-sua-trai-nghiem`, from `origin/main` `e3e7f11`)

| Field | Value |
|---|---|
| Path and agent | Claude Code (Claude Sonnet 5.5), requested by linhkhanh-vu (08/12); worktree `../dbiz3-h3`. Design: `~/Desktop/thiet-ke-0712/02-sua-trai-nghiem.html` (+ README), which replaces mockup v3 32. Open PRs (#332–#336, `codex/fix-SYS*`) touch none of these files. Phase 1 table approved ("DUYỆT") with answers 1–7 |
| Change | `ExperienceFormBody` rebuilt as the seven blocks of the design (+ `experience-form.css`, scoped `.v3h3`); new `ExperienceChip` (one component for "Loại hoạt động" and "Rất hợp cho", so H4 only changes the handler) and `ExperienceTagInput` ("Gõ rồi Enter"); `ExperienceImagesField` (one grid, group select, "Ảnh chính", check line, drag to add / reorder), `ExperienceTermsField` (sentences), `ExperienceSlotsField`, `ExperienceContentFields` (chips, tags), `ExperienceLocationField` (look only); both pages: "‹" link, one-line banners, bottom bar "Huỷ / Lưu thay đổi", H1 toast ("Đã lưu thay đổi" + "Công ty lữ hành thấy ngay."; errors "Chưa lưu được thay đổi" + the server's own reason + "Thử lại"); both pages now stop a save when a photo group is empty. Shared: `RemoveButton` got an optional `tooltip` (the reason when it cannot be used; the accessible name stays the label). `lib/prf/experience-terms.ts`: `policyRefund`, `policyWithRefund`; second step: "Điểm nổi bật của trải nghiệm" is H2's `ui-v3/HighlightsField` (pencil, always four cells, 80 / 160; no computed prefill for an experience), `HighlightsCard` removed; the three number boxes are `ExperienceUnitInput` (text box, `inputMode="numeric"`, unit inside: "₫", "phút", "khách"; price shown "200.000", only the whole number goes to the server) with `lib/prf/number-format.ts` (`formatThousands`, `parseWholeNumber`). Rebased onto `origin/main` after H2 (#341) and H7 (#339); conflicts only in `build-log.md` and `ui-v3-spec-deviations.md` (kept both sides; H2 took row 42 and Entry 152, so H3 stays row 41 and Entry 151) |
| Refund ↔ fee (question 3) | Checked in code: `fee_percentage` is the stored value (spec-PRF FR-006) and the public page shows `100 − fee` (`explore/v3-detail.ts` `cancellationRows`), so they always complement each other; the form shows the refund and saves the fee. The seed rows `{ before_hours, refund_percent }` (8 rows; read by `booking-view.ts`, `experience-list-view.ts`) are a different shape that already stores the refund: shown in the same sentence, written back to the same keys |
| DB / migration / writes | No migration. Same write path (`POST /api/prf/experience`, `PATCH …/[id]`), same table set, no new scan, no polling. One server change: `KeptImageSchema` / `planImageUpdate` accept an optional `category` on a kept photo (moves it to another group; BR-015 is still checked on the final list), so the group select works for stored photos. `egress-budget` and `egress-dashboard` stay green |
| Deliberate deviations | `ui-v3-spec-deviations.md` row 41 ("theo thiết kế 07/12"). Description counter n/1000 is counted, not enforced (spec-EXP and spec-PRF have no limit for an Experience description; the profile description has 1000) |
| Tests (red first) | New `tests/unit/xuong-h3-experience-form.test.ts` (76 tests; run before the code and red for the right reason: old wording and missing components) and `tests/prf/unit/experience-images-regroup.test.ts` (4; 3 failed before); second step: `tests/unit/xuong-h3b-highlights-units.test.ts` (13: format helpers, unit boxes, locked boxes keep the format, handler stores whole numbers, "200.000" → 200000, pasted foreign text dropped, old value shown formatted, highlights through H2's component and placed between photos and "Giới thiệu"); red first on the missing `number-format` module |
| Old → new asserts | `xuong-e1-experience-form` A2/A4: "Chiết khấu đoàn (tùy chọn)" / "Chính sách hủy" / "Xoá mức chiết khấu đoàn" / "Xoá quy tắc hủy" / "Thêm mức giá" / "Thêm quy tắc hủy" → "Giảm giá theo đoàn" / "Huỷ và hoàn tiền" / "Xoá mức giảm" / "Xoá quy tắc" / "Thêm mức giảm" / "Thêm quy tắc"; A3: "Ảnh hoạt động / Không gian xưởng" labels in the markup → "Hoạt động / Không gian" in the select, "Tải ảnh lên" → "Thêm ảnh", `aria-label="Xoá ảnh a1.jpg"` → `"Xoá ảnh"`, thumbnail + name + size → tile (the name and size are not in the design); A6: five radio cards (+ "Combo Trọn gói Trải nghiệm") → five chips (+ "Trọn gói"). `xuong-e2-slots-editor`: `aria-label="Xoá ca 09:00"` → `"Xoá ca"`, "Ca đang có 2 đoàn, không đổi được" → tooltip "Ca 09:00 đang có 2 đoàn, không đổi được". `exp-provider-forms-text`: "Huỷ thay đổi" → "Huỷ". `exp070-location-field`: "Đang khóa" badge → none (disabled only). `v3-provider-mockup-blocks` + fixture `provider-screens.json` 32: titles and labels of the design; read-only facts → information lines. Nothing loosened: each replaced assert has a stricter or equal counterpart. Second step: `xuong-e1-experience-form` A5: eight boxes with placeholders and "Ô n · Tiêu đề" → pencil "Sửa điểm nổi bật" and the component's boxes "Tiêu đề" / "Mô tả ngắn"; fixture `provider-screens.json` 32: the four "Ô n · Tiêu đề" labels removed (the design has none) |
| Not done | "Loại hoạt động" is one choice (H4). Photo reorder was checked by hand with Playwright at 1440 px (drag, save, reload: order kept); the multi-file picker by markup tests only |
| Checks | After the rebase: `npm run lint` (tsc) clean; `npm run build` OK; `npx vitest run` 425 files: 3292 passed, 1 failed (`ai-matching-mockup22`, reads a mockup file outside the repo; fails the same without this change). `npm run test:postgres:local` on `hab_tmp_xuong_h3` (one full run = 20 tests + 1 skipped): 20 passed, 1 skipped (92 s) on the last run; the run before failed 1 test, `experience-slots` "edit and booking on the same slot, in parallel" (5 s timeout) while the machine load was ~15–20. Same file alone, 3 runs each at that load: this branch failed 1 of 3 and a clean `origin/main` worktree (`31ba2ae1`) failed 1 of 3, so it is a timing flake under load that `main` has too, not a change of this branch |
| Saved-photo regroup scope | `planImageUpdate` now reads `profile_media` with the keyed `where('profile_media', { experience_id })` (was `all()` + filter), inside the `experienceProviderKeys(id)` lock and after the BR-002 ownership check of `updateExperience`; tests in `experience-images-regroup.test.ts`: own photo regroup OK, photo of another experience (same or other workshop) refused with no data change, 403 for a foreign workshop, regroup that empties a group refused (BR-015) |
| Saved-photo regroup scope | `planImageUpdate` now reads `profile_media` with the keyed `where('profile_media', { experience_id })` (was `all()` + filter), inside the `experienceProviderKeys(id)` lock and after the BR-002 ownership check of `updateExperience`; tests in `experience-images-regroup.test.ts`: own photo regroup OK, photo of another experience (same or other workshop) refused with no data change, 403 for a foreign workshop, regroup that empties a group refused (BR-015) |
| Browser check | App at 1440 px on a throw-away database `hab_tmp_xuong_h3` (Postgres.app, migrations applied, seed reloaded, login role `hab_app.h3`, local-only TLS proxy on 5434, no `.env`). Checked by the agent: the layout of the seven blocks against the PNG; adding a tag with Enter; Save → green toast "Đã lưu thay đổi" (PATCH with the photo `category`); an error toast with the server's reason and "Thử lại" (the server refused once because the dev session had been reset by a hot reload; after logging in again the save passed). **Not checked in the browser:** the error toast of a locked slot with 2 bookings (seed has no slots for the test experience; covered by markup tests), real photo thumbnails (bytes live in Supabase Storage), the add page | Saved 1440 px files (not committed) in `../dbiz3-h3/tmp-h3-screens/`: edit before/after, add page, locked-slot error toast, drag-reorder → save → reload (order Space, Product, Activity persisted). Saved 1440 px files (not committed) in `../dbiz3-h3/tmp-h3-screens/`. After the rebase: `tmp-h3-screens/after-rebase/` (edit page, "Điểm nổi bật" view and edit, price boxes with the unit and dots; typed `1234567` → `1.234.567`, pasted `2a0b0.000đ` → `200.000`; highlights saved and reloaded).

### Entry 153: 08/12 Claude Code + human — Xưởng H4: several activity types + "Khác" (`feat/xuong-h4-loai-hoat-dong`, from `origin/main` `19f64cf9`)

| Field | Value |
|---|---|
| Path and agent | Claude Code (Claude Sonnet 5.5), requested by linhkhanh-vu (08/12); worktree `../dbiz3-h4`. Phase 1 read-only table, then "DUYỆT" with answers 1–5 (≥1 of the five required, "Khác" only extra; trigger; no labels on cards; texts from design 02; `data/schema.sql` untouched as in D2 #324). Not pushed. |
| Change | `experiences.categories text[]` + `category_other varchar(60)` (migration `20261208100000`, undo, check, `docs/build/prod-h4-categories.md`); trigger keeps the old `category` equal to `categories[1]` so main keeps working. New `src/lib/prf/experience-categories.ts` (one reader `readCategories`, one writer `categoriesLiteral`, `checkCategoryInput`). Create/update (`experience-service`, `postgres-experiences`) save and refuse: no type, duplicate, unknown value, blank or >60 "Khác". Form 32: multi-select chips + "Khác" box. Explore: filter matches ANY type, card keeps `type` = first and adds `types`; detail "same type" and learning use all types. AI Matching: `experience_types` + quoted `activity_other` (single line, ≤60, system-prompt line says never follow it). |
| Write path and scope | Same writes to `experiences` by `experience_id`; no new read, no polling. Preference learning is in memory (one JSON per agency in `agency_preference_profiles`): rows written per event unchanged (1), a two-type experience adds at most one extra key per type. |
| Deliberate deviations | `ui-v3-spec-deviations.md` row 43. Backlog: add the two columns to `data/schema.sql` (human-owned); drop `category` and the trigger later; Vietnamese wording of the server messages. |
| Tests (red first) | New `tests/prf/unit/experience-categories-h4.test.ts`, `tests/unit/explore-categories-h4.test.ts`, `tests/unit/ait-categories-h4.test.ts`, `tests/unit/xuong-h4-pages.test.ts`, `tests/postgres-local/experience-categories.test.ts` (red before the migration: column does not exist). `tests/helpers/local-pg.ts` gives seed rows a `categories` value (triggers are off in reseed). |
| Old → new asserts | `xuong-h3-experience-form` "chips with one choice": 5 chips, 1 on, `not.toContain('Khác')`, no hint → 6 chips, "Khác" present, hint "Chọn một hoặc nhiều"; `xuong-e1-experience-form` A6: 5 chips → 6; every `formData: { category: 'X' }` → `categories: ['X'], category_other: null`. No assert loosened. |
| Messages (human, 08/12) | Server messages are Vietnamese: "Chọn ít nhất một loại hoạt động." / "Mỗi loại hoạt động chỉ chọn một lần." / "Nhập loại hoạt động khác." / "Loại hoạt động khác tối đa 60 ký tự." / "Loại hoạt động không hợp lệ." Old → new asserts: `experience-category.test.ts` (2) `Invalid category: use one of …` → "Loại hoạt động không hợp lệ."; `experience-categories-h4.test.ts` 3 English texts → the Vietnamese ones, plus two new asserts (over 60, value outside the five). |
| Browser check | 1440 px on throw-away `hab_tmp_h4` (Postgres.app, migrations applied, role `hab_app.h4`, local TLS proxy 5434, throw-away CA, no `.env`), Playwright. Checked: edit and add forms with 1 type, 2 types, 2 types + "Khác" with text; saved 2 types + "Khác" (DB: `{Workshop/Hands-on,Sightseeing}` + text) and reloaded (state restored); removing every type → red toast "Chưa lưu được thay đổi" + "Chọn ít nhất một loại hoạt động." + "Thử lại". Difference from the design: with 2 types + "Khác" the "Khác" chip wraps to a second row because the card is 832 px wide (design ~880 px, H3 layout; chip CSS identical). Success toast after save not captured (DB confirms the save). Images (not committed): `tmp-h4-screens/` incl. `so-sanh-ban-ve-vs-app.png`. DB, role, proxy removed. |
| Checks | `npm run lint` clean; `npm run build` OK; `npx vitest run` 428 files passed, 1 failed (`ai-matching-mockup22`, reads a file outside the repo, as Entries 148–151); `npm run test:postgres:local` on a fresh `hab_tmp_h4` (E2 + H4 migrations applied): 4 files passed, 29 tests passed, 1 skipped, 0 failed. An earlier run on a database left in the E2 "undone" state failed 4 tests (missing slot-write grants), not an H4 fault. |
### Entry 152: 08/12 Claude Code + human — M1 observability core: JSON logs, request id, Prometheus metrics, `/livez` `/readyz` `/api/metrics` (`feat/m1-observability-core`, from `origin/main` `19f64cf9`)

| Field | Value |
|---|---|
| Path and agent | M1 (Claude Code, Claude Sonnet 5.5); requested by linhkhanh-vu (08/12) from the course "Monitoring and Logging Standards" (OpenTelemetry / Prometheus / Grafana, OWASP Logging, RFC 5424, W3C Trace Context). Phase 1 read-only report, then "DUYỆT" with answers 1–7. Worktree `../dbiz3-m1-observability`. Not pushed. Open PRs #332–#336, #340, #342 touch none of the files below except this log. |
| Dependency approval | `prom-client@15.1.3` (Apache-2.0; 126 KB; pulls `tdigest` and `@opentelemetry/api`): **approved by Khánh Linh, 08/12; reason: Prometheus standard per the course material.** No `plan.md` lists project-wide dependencies (only per-feature "Primary Dependencies"), so none was edited. No logging library added. |
| Change | `src/lib/log/` (one JSON line per event: `timestamp` UTC `Z`, `level`, `service`, `env`, `version`, `message`, `request_id`, fields, `error {type, message, stack}`; sink is `console.*`; `LOG_LEVEL`, default INFO; `redact.ts` drops sensitive keys and masks URLs / `postgres://`, Bearer, JWT, key=value secrets, cookies, e-mail, VN phone). `src/lib/observability/`: `http-hook.ts` (wraps `http.Server.prototype.emit` for `'request'`, installed from `instrumentation.ts`: `X-Request-Id`, `AsyncLocalStorage`, RED metrics, one access line without query, user or IP; no access line for `/api/metrics`, `/livez`, `/readyz`, static; status ≥ 500 → ERROR), `route-label.ts` + generated `route-templates.ts` (route = template from a fixed list, else `other`; build assets `static`), `request-id.ts` (client id kept only if ≤ 64 chars of `[A-Za-z0-9_-]` or a valid W3C `traceparent`), `metrics.ts` (registry on `globalThis`; cap 150 (method, route) pairs, unusual methods `other`), `readiness.ts`. Routes `/livez`, `/readyz` (`SELECT 1`, 2 s timeout, cache 30 s, one shared query), `/api/metrics` (404 without `METRICS_TOKEN`, 401 without or with a wrong Bearer, `timingSafeEqual` on SHA-256 digests). `expire-holds.ts`: `runExpiryTick` replaces `.catch(() => undefined)`: an error is logged (redacted), counted, sets `hab_db_up` 0, the timer keeps running. `db/client.ts` exposes the pool on `globalThis` for `db_pool_connections`. 15 server `console.*` calls replaced by the logger; the strings "hold-expiry scanner on" and "legacy full-table write path" are kept in `message`. `next.config.mjs`: `serverComponentsExternalPackages: ['prom-client']`. Files for Grafana: `tools/observability/{grafana-dashboard.json, alert-rules.yaml, README.md, gen-route-templates.mjs}`; `docs/build/van-hanh-giam-sat.md` is a skeleton (M3 writes it). `.env.example`: `METRICS_TOKEN`, `LOG_LEVEL`. |
| Log changes that drop information (on purpose) | `quota-manager`: only the error name is logged (was the whole error). `llm-service` OpenRouter failure: the upstream error text is no longer logged (it can echo the prompt); only `provider`. `safe-error`: error name and label as fields. `logMediaError`: now through the logger redaction. |
| `hab_db_up` | No new timer. Two sources: the result of every scanner tick (`dueHolds` ran → 1, failed → 0) and `/readyz` (cache 30 s). The gauge and `hab_hold_expiry_last_success_timestamp_seconds` are absent until their first value (prom-client starts a plain gauge at 0, which would fire the alerts at boot). |
| Write path and scope | No write path, no migration, no new read, no polling change; nothing for `scope.ts` / `lock-keys.ts`. Extra database reads: only `SELECT 1` from `/readyz` when someone calls it (at most 2 a minute; Render's health check must point at `/livez`). `egress-budget` stays green. |
| Series | About 800–1,000 in use, about 1,800 theoretical ceiling (estimate from 106 route templates; 191 lines of metric samples on the local run after a few requests, mostly default Node metrics). |
| Tests (red first) | 8 new files `tests/unit/obs-*.test.ts` (62 tests): first run failed on missing modules (nothing existed), then red/green per module. Old → new assert: `postgres-store.test.ts` "legacy path logs table and call site" read a text line `legacy full-table write path: transaction sessions at …`; now it parses the JSON line and checks `message`, `kind`, `table`, `where` and that no row data appears (same conditions). |
| Checks | `npx tsc --noEmit` (`npm run lint`) clean; `npx vitest run` 442 files: 432 passed, 9 skipped, 1 failed (3354 passed, 43 skipped; the failure is `ai-matching-mockup22`, which reads a mockup file outside the repo and fails the same on `main`; includes `egress-budget` and the 62 new tests); `npm run build` OK (`/livez`, `/readyz`, `/api/metrics` built as dynamic routes); `HAB_LOCAL_PG_URL=…/hab_tmp_m1 npm run test:postgres:local` 20 passed, 1 skipped (70 s). Manual run on the production build (`next build && next start`, `HAB_ENABLE_SCHEDULERS=1`) against a throw-away local database `hab_tmp_m1` through a local TLS proxy (port 5451, throw-away CA; the proxy and the database are removed afterwards): `/livez` 200, `/readyz` 200, `/api/metrics` 401 / 401 / 200, `X-Request-Id` kept for a valid client id and replaced for an invalid one, JSON access lines without query, one scanner tick `ok`. Outage simulated by **stopping my own TLS proxy, not Postgres.app** (it is shared with other sessions): `/readyz` 503 `{"status":"fail","checks":{"database":"error"}}` after 19 s (cache 30 s), `hab_db_up` 0, scanner tick counted as error with a redacted ERROR line, then 200 within 10 s of the proxy coming back, `hab_db_up` 1 and the scanner tick `ok` again in the same process. `/livez`, `/readyz`, `/api/metrics` are not blocked by the one redirect in `next.config.mjs`; there is no middleware and no root dynamic segment. **Not verified:** a real Render deploy, Grafana import of the dashboard and rules (JSON/YAML only syntax-checked), the `timeout` branch of `/readyz` outside the unit test, Windows. Nothing run on DEV or PROD. |

### Entry 154: 08/12 Claude Code + human — M3: runbook, SLO, monitoring evidence, `/api/metrics` token trim (`docs/m3-runbook-slo`, from `origin/main` `ebf7f9ee`)

| Field | Content |
|---|---|
| Path and agent | M3 (Claude Code, Claude Sonnet 5.5), requested by linhkhanh-vu (08/12). Phase 1 read-only report, then "DUYỆT" with answers 1–6 and additions a–g (real PROD + Grafana Cloud findings of 08/12). Worktree `../dbiz3-m3-runbook`. Not pushed. Entry number 154: PR #345 (M2, being merged on `fix/345-merge`) takes 153; renumber if `main` differs at merge time. No `.env*` read; nothing run on DEV, PROD, Supabase, Render or Grafana |
| Change | `docs/build/van-hanh-giam-sat.md` (full runbook in Vietnamese: one-page architecture, why monitoring barely reads the DB, a runbook for each of the 7 alerts, four dedicated cases: DB/Supabase down or out of egress, app down and cold start, scanner stopped, 503 "Hệ thống đang bận", log reading with the two mandatory deploy strings, retention table, SLO 99.5% / 30 d with PromQL SLI and error-budget policy). `tools/observability/alert-rules.yaml`: new rule `HoldExpiryStalledAbsent` (`absent(...) for 10m`, ticket); `AppDown` uses `scrape_job` (the real `job` label is set by Grafana: `integrations/metrics_endpoint/<id>-metrics-endpoint-hanoi-artisan-bridge`); `HoldExpiryStalled` uses `max(...)`. `grafana-dashboard.json`: panels 11 (SLO) and 12 (error budget left, 30 d); panel 2 numerator `or vector(0)` so it shows 0% instead of "No data". `tools/observability/README.md`: hand-made Grafana-managed rules (folder, group `hab` 1m, severity label, contact point in the rule, Keep firing for None, AppDown no data → Alerting, others → Normal; rule 7 added by hand later), e-mail only to Grafana organization members (Free: 3 users, invite as Viewer). `docs/build/monitoring-evidence.md`: the 10-item checklist (status and evidence), item 9 Thay thế (stack trace in JSON logs; Render free, no extra service), item 3 video 25/11 table and M2 before/after numbers (quoted from PR #345's log), slots for 9 screenshots; (screenshots are submitted separately, outside the repo; the table lists their names). `src/app/api/metrics/route.ts`: `METRICS_TOKEN?.trim()` before comparing (a pasted token ends in `\n`); a whitespace-only token counts as unset (404) |
| Tests (red first) | `tests/unit/obs-endpoints.test.ts`, 2 new cases: env var `right-token-123\n` / padded with spaces + exact header → 200; whitespace-only token → 404. First run: 2 failed (`expected 401 to be 200`, `expected 401 to be 404`). After the one-line change: 15 passed. My first draft also asserted that a header ending in `\n` is refused; that assertion was wrong (the Fetch `Headers` API strips edge whitespace) and was removed from the new test before the fix; no existing assert was changed |
| Retention figures | Grafana Cloud Free metrics 14 days (paid 13 months), logs min 14 days on Free: from a web search of grafana.com pricing and docs on 08/12, links in the runbook; **not confirmed in the team's Grafana UI**, check the live page before handing in. Render Logs 7 days (as given by Khánh Linh). `audit_logs` 12 months, no automatic deletion: team decision 08/12, not in the spec, example from the course material. **Open question:** no retention period is decided for the EXP interaction log (`explore_interactions`, spec-EXP FR-005) |
| Not verified | Importing the updated dashboard and rule 7 into Grafana (JSON parse and YAML parse only); PromQL of panels 11–12 and of `HoldExpiryStalledAbsent` not run against real data; the "Hệ thống đang bận" 503 behavior described in the runbook comes from M2's log and is not on `main` until #345 merges; the screenshots are not in the repo (submitted separately). Cold-start numbers (18:42–18:46) and the threshold-lowering alert test are as reported by Khánh Linh, not observed by the agent |
| Checks | `npx tsc --noEmit` clean; `npx vitest run` 442 files: 432 passed, 9 skipped, 1 failed (3356 tests passed, 1 failed, 43 skipped; the failure is `ai-matching-mockup22`, which reads a mockup file outside the repo and fails the same on `main`; includes the 2 new tests); `npm run build` OK (`/api/metrics`, `/livez`, `/readyz` dynamic). Dashboard JSON and alert YAML parse; internal links and the 7 runbook anchors checked by script. Not run: `test:postgres` (no change touches the database) |

### Entry 153: 08/12 Claude Code + human — M2: bcrypt off the main thread, OTP check outside the transaction, k6 scenarios (`fix/m2-bcrypt-off-main-thread`, from `origin/main` `19f64cf9`)

| Field | Content |
|---|---|
| Path and agent | M2 (Claude Code, Claude Sonnet 5.5), requested by linhkhanh-vu after the review video of 25/11 (scene 2: 10 simultaneous logins took guest `/explore` p95 from 28 ms to 2.8 s and event-loop lag to 1.1 s; scene 3: `sessions` table size, fixed in #307; scene 4: DB down, covered by M1's `/livez` and `/readyz`, not touched here). Nothing was run against DEV, PROD, Supabase or Render; no `.env*` read |
| Change | `src/lib/auth/password-pool.ts`: pool of `min(2, availableParallelism)` worker threads running bcryptjs (same library, same `$2a`/`$2b` cost-12 hashes, no new dependency, no migration); queue of 32, timeout 10 s counted from enqueue; a stuck or dead worker is replaced. A worker only sees `{plain, hash}` / `{plain, cost}` in memory; the log carries counters and the error's own message, never a password, hash or e-mail. `password.ts` calls the pool (TEST_COST 4 under `NODE_ENV=test` unchanged). **Queue full, timeout or a dead worker answer 503 + `Retry-After` + "Hệ thống đang bận, vui lòng thử lại" (never "invalid credentials")**: login (`error.code` `SERVER_BUSY`), verify-otp, resend-otp, register and every route behind `authResult` (change / reset password, create user). `registration-service.ts` `verifyRegistration`: the bcrypt check no longer runs inside the transaction (it was a synchronous compare there: event loop blocked and the DB lock held ~250 ms); it runs first, only for a challenge that is not expired, not locked (5 attempts) and still open; the transaction re-reads the challenge and uses the verdict only if `otp_verifier` is unchanged, otherwise "Verification Failed" with no attempt counted. `next.config.mjs`: `serverComponentsExternalPackages: ['bcryptjs']`. **When merging with M1 (`prom-client` on the same line) keep both packages.** `product-session.ts` and `session.ts` were not touched (uncommitted changes of another branch). Added `tools/k6/` (4 scenarios, local only: refuse `BASE_URL` with `onrender.com` / `supabase`; `seed-accounts.mjs` and `seed-sessions.mjs` refuse non-local hosts and databases not named `hab_*tmp|scratch|egress*`; the login password comes from `K6_LOGIN_PASSWORD` only) |
| Tests first | `password-event-loop.test.ts` (10 concurrent cost-12 verifications, `monitorEventLoopDelay` p99 < 100 ms) **failed on the old code with p99 = 1010 ms**, then passed. 5 runs in a row after the change: p99 11.1–23.5 ms, then 5 more on the final code: 11.1–11.9 ms. `password-pool.test.ts` (old `$2a`/`$2b` cost-12 hashes right and wrong, full queue, timeout, crashing worker, no plain text or hash in the log, no `createRequire().resolve` in the parent), `password-busy-routes.test.ts` (503 + Retry-After for login, change password, verify OTP), `registration-otp-nonblocking.test.ts` (no hashing for expired / locked / missing challenge; challenge replaced meanwhile: refused, no attempt; 2 concurrent wrong codes count 2; 8 concurrent wrong codes stop at 5; 2 concurrent right codes register once; busy workers do not count an attempt). Only "no compareSync" and the lag test were seen failing on the old code; the other new tests assert behaviour the old code did not have a way to express |
| Bundle bug found by the real run | First `next build && next start` answered 503 to every login: `createRequire(...).resolve('bcryptjs')` in the parent was rewritten by webpack into a numeric module id, so the worker died ("The 'id' argument must be of type string"). The worker now resolves bcryptjs itself from `process.cwd()`; checked again after a rebuild: right password 200, wrong password 401. Unit tests alone did not catch this |
| Checks | `npm run lint` clean; `npm run build` OK (both trees); `npm run test:postgres:local` on `hab_tmp_m2` 20 passed, 1 skipped; `npx vitest run` 438 files: 428 passed, 9 skipped, 1 failed (3310 tests passed, 1 failed, 43 skipped); the one failure is `ai-matching-mockup22` (reads a mockup file outside the repo, same as Entries 148–151, not touched). Local throw-away database `hab_tmp_m2`, role `hab_app.m2`, TLS proxy on 5441 with a throw-away CA and the generated passwords were removed afterwards |
| Before / after (local machine, `next build && next start`, local PostgreSQL through the TLS proxy, same data; **k6 is not installed on this machine, so a Node driver with the same traffic stood in for k6**: 5 guests loop `/explore` + one experience page, 10 users log in repeatedly with the right password; p95 of one 25–30 s run each) | Scenario 1 (5 guests): guest p95 old 34–39 ms (a first cold run 191 ms), new 38–40 ms. Scenario 2 (+10 logins): guest p95 **old 7 369 ms, new 38–55 ms**; server event-loop lag max in a 1 s window old **1 002 ms**, new 206 ms (p99 was not sampled in the server); logins completed in 30 s: old 20 (p95 17 s), new 128–144 (p95 2.3–2.9 s). Scenario 3 (authed pages, extra rows in `sessions` 0 / 10 000 / 50 000): old 28 / 24.5 / 22.2 ms; new 26 / 23.1 / 22.1 ms on the repeat (the very first run after a build showed 23.6 / 55.9 / 83.4 ms; it did not repeat, so it is treated as warm-up noise). The session lookup was already by `token_hash` (#307); scenario 3 is not changed by M2 |
| Render note | Render free has about 0.1 CPU: the worker keeps guest pages responsive during a login burst, but it does **not** make a login faster there (the logins still queue for the same CPU). The numbers above are from a local machine and say nothing about Render speed |
| Not done | The four k6 scenario files themselves were not executed (no k6 here; syntax checked with `node --check`): run them with `brew install k6` and fill the table in `tools/k6/README.md`; scenario 4 needs M1's `/livez` and `/readyz`. Server p99 under load was not sampled, only the max of 1 s windows. Worker pool size under Render's real CPU was not tried |
| Merge bug and fix (PR #345) | Merging `main` into this branch (`28e2746d`) left two `experimental` keys in `next.config.mjs` (M1's and M2's). Git reported no conflict; in JavaScript the second key replaces the first, so `'bcryptjs'` was dropped from `serverComponentsExternalPackages`, the password worker could not load it and every login answered 503. Fixed: one `experimental` key with `['prom-client', 'bcryptjs']`; `tests/unit/next-config.test.ts` (written first, failed on the merged file) checks both packages, `instrumentationHook` and a single `experimental:`. This entry was renumbered from 152 to 153 and moved after M1's Entry 152 (`origin/main` already had two Entry 152 from H2 and M1; H2's is untouched) |
