# Test chéo 20/12/2026: Fail cases fixed on `fix/cross-test-2012`

**AI rows (AI-04 … AI-22):** PR #416 (`fix/ai-test-2012`) fixed the same rows and was merged first. When `main` was merged in, this branch took `main`'s AI code and dropped its own AI changes and AI tests; the AI rows below describe what was found, the code on `main` is #416's. Tests: `tests/integration/ait-manual-sheet-2012.test.ts`.

Source: `Test-cheo-Hanoi-Artisan-Bridge-20-12.xlsx` as filled in by Ng Thư (tab Hoàng, AI cases) and the testers of tab Ng Thư.
Every fix has a test that failed on `main` for the reason in the sheet (`tests/unit/test-cheo-2012-regressions.test.ts`,
`tests/integration/test-cheo-2012-flows.test.ts`).

| Case | What the tester saw | Cause | Fix |
|---|---|---|---|
| AI-04 | "tối đa 150.000đ mỗi khách": every card over budget, no note | `150.000đ` folds to `150.000d`; the amount rule needed a word boundary right after the digits, so no budget was read | `v2/parse.ts` reads `d`, `dong`, `vnd` after the amount; the existing 20 % tolerance and "vượt ngân sách" notes apply again |
| AI-06 | 01/12/2026 accepted, "đã kín lịch ngày 1/12" | a full date with its year was taken even when already over | `v2/parse.ts` returns `pastDate`; the brain says "Ngày … đã qua", drops the date and asks for another day |
| AI-10 | "làng gốm Chu Đậu" silently became Bát Tràng | an unknown village name was ignored | `v2/parse.ts` reads a capitalised name after "làng" that is not in the catalog; the brain says it is not on the platform first |
| AI-12 | tap on "Gợi ý thêm" → always "Dịch vụ AI đang tạm gián đoạn" | with v2 on, a tap still went to the v1 model brain, which answers 503 when the model is off or fails | the messages route answers a tap with `runBrainV2Selected` (catalog facts, no model) |
| AI-13 | "bãi đỗ xe 45 chỗ?" got the address template | the card question never read the workshop's "Thông tin thêm" / FAQ | topic questions (đỗ xe, ăn trưa, vệ sinh, wifi, chỗ ngồi chờ, đường đi) quote the profile line, else say there is no information |
| AI-14 | 50.000đ + "cao cấp trọn ngày": no conflict pointed out | the premium wish was not read | `premium` cue; when the budget is under the cheapest experience the brain says so and asks which comes first, no cards |
| AI-17 | chat / quote from a card: no group size or day | the handoff message had only the experience | the AIT chat and quote routes pass the conversation's group size and (future) day; the first message ends with "Đoàn 10 khách, dự kiến ngày 27/12/2026." |
| AI-22 | "chỗ để chụp ảnh": reasons only spoke of group size | the model reason skipped the wish | `reasonFromRaw` adds the photo / take-home / story part from the facts when the model left it out |
| EX-14 | after "Đăng nhập để đặt chỗ" the agency landed on its home page | the link was a bare `/login` | `login-href.ts`: `/login?next=/explore/experiences/<id>?date=…&guests=…` (the login page already follows a same-site `next`) |
| EX-07 | Sunday closed then opened again: no slot | slot weekdays were computed only when the experience was saved | saving opening hours re-derives the weekdays of every slot of the workshop; a day reopened in the same form gets its earlier hours back |
| EX-01 (part) | "010" in the discount box; BR codes in errors; delete → Internal Server Error | 0 shown in an empty box; server messages shown raw; hard delete hit ON DELETE RESTRICT rows | empty box for 0 + select on focus; `user-message.ts` (Vietnamese, no code); an experience with quote / chat / explore / recommendation rows is archived |

Tests changed (behaviour asked for by the sheet, not to make a test pass):
- `tests/unit/dsc124-guest-locked-actions.test.ts`: the guest links are `href={loginHref}` instead of `href="/login"` (EX-14).

Round 2 (same branch), tests in `tests/unit/test-cheo-2012-mobile-layout.test.ts` and the updated photo / provider-page tests:

| Case | What the tester saw | Cause | Fix |
|---|---|---|---|
| EX-01 photos | could not remove the last photo of a group; no sign of upload progress | ✕ was disabled on the last photo (`LAST_IMAGE`) | every ✕ works; an empty group shows "Nhóm ảnh này đang trống…" and saving is still blocked by BR-008; "Đang tải ảnh X/N" with a progress bar. The picker already allowed several files (`multiple`); the 1280×720 minimum is BR-008 and stays |
| EX-01 list | a new experience was not at the top | the list kept repository order | `providerExperienceRows` sorts by `created_at`, newest first |
| EX-01 "Xem tất cả" | the button led to the workshop's management page | public link pointed at `/provider/<id>/experiences` | on the public profile it opens the remaining experience cards in place; the owner preview keeps the management link |
| EX-21 | phone chat: white band under the composer, keyboard hides the input | mobile height was `100dvh - 70px - 56px` with `min-height: 420px` (no bottom bar exists) | on phones the chat fills the space under the nav bar (flex, `min-height: 0`), composer pads for the home bar |
| BK-16 | booking history and detail scroll sideways on phones | fixed minimums (400px search, 260px photo + 240px side, 6-column row, 300/320px columns) and no phone rules | phone rules for `list-h14.css`, `list-v3.css`, `card-v3.css`, `agency-booking-v3.css`, `provider-booking-h9.css`: stacked rows and cards, no fixed minimums |
| BK-01 | request card only after reload | not reproduced on the server: the new message is in `listChatChanges` / `getChatUpdates` | client robustness: a failing session-context read no longer aborts the poll, and a change to the open conversation reloads its latest page |

Round 2 tests changed: `xuong-h3-experience-form` and `xuong-e1-experience-form` expected the last ✕ to be disabled; EX-01 asks that every photo can be removed. `v3-provider-page` expected the "Xem tất cả" link; it now expects the in-place list.

Not checked: the phone layouts were checked against the CSS only, not on a real iOS / Android device. BK-01 may still have a cause on the deployed database that this branch does not touch.
PR #333 already covers the AI card link date/guests (AI-17 part).

## Round 3 (`fix/cross-test-2012-r3`, from `main` after #418)

Sheets of Vũ Thư and KLinh. Every other Fail row is already on `main` (#416, #418). BK-25 needs no change (jade: the tester typed the address wrong).

| Case | What the tester saw | Cause | Fix |
|---|---|---|---|
| BK-01 | the workshop had Tin nhắn open; the company's booking request showed only after a reload | reproduced with two browsers on a local PostgreSQL: a first request between a company and a workshop opens a NEW Chat. The poll put it at the top of the list within 15 s, but the screen stayed on the Chat already open, so the card was not seen; a reload opens the newest Chat. In an already open Chat the card arrived in the next poll | `incomingNewChat` (chat-view.ts): when a poll brings a Chat the page did not know and it has unread messages, the page opens it, as a reload would, unless the user is writing (text in the box or the attachment dialog open) |
| HC-11 (Blocked, low) | a past day with a paid trip cannot be clicked but is not dimmed | the cell keeps the trip colour class; only `k-past` (no trip) was grey | `.v3s-cell[aria-disabled="true"]` is dimmed, after the trip colours |

Not fixed: AI-04 blank card image. The matching route only lists experiences with an image, so a grey box is an image URL that failed to load on the deployed site; the failing URL is needed.
Delay: the page still polls every 15 s (spec-IAC #158, 20 s limit; Supabase Realtime was ruled out on 09/11), so a request shows within about 15 s, not instantly.
Tests: `tests/unit/test-cheo-2012-r3.test.ts` (4), failed on `main`. No existing test changed.

## Round 4 (`fix/cross-test-2012-r4`, from `main` after #419)

Sheet of Trúc Linh (tab TrLinh). The other tabs are unchanged since round 3.

| Case | What the tester saw | Cause | Fix |
|---|---|---|---|
| PQ-12 / PQ-04 | the unread number on the Tin nhắn icon did not move until a click; a new booking (its card in the Chat) gave no sign there | `SessionHeader` read the Chat summary only when the page changed | the header reads the summary again with the shared poller (every 15 s while the tab is visible, none while hidden) |
| PQ-08 | the workshop did not see the UBND comment; UBND did not see which fields the revision changed | the comment was shown only on the workshop overview (Tổng quan), not on Sửa hồ sơ where the fix is made; the UBND detail showed only the new values | the owner profile carries `revision_comments` while the version under review needs changes; Sửa hồ sơ shows "UBND yêu cầu bổ sung: …". The UBND detail marks each changed row (name, registration number, craft, artisans, address, contact, description) old struck through, new beside it, as the Department page does for a company |
| PQ-09 | a company that changed its tax id was not in "Hồ sơ cần bạn xem" of the Department | the box showed the 3 OLDEST pending items, workshops the Department cannot decide included | `needsYou`: only items this admin can decide, newest first, with the count on "Tất cả (N)" |
| PQ-28 (Blocked) | Explore did not change after viewing 3 experiences of one craft | not changed: the learning loop is in place (`updatePreferenceWeights`, `rankCatalog`, events from the detail page) and the home shows 4 cards; the sheet has no before/after order, which the case asks for | none; to retest with the order written down |

Tests: `tests/unit/test-cheo-2012-r4.test.ts` (4), `tests/integration/test-cheo-2012-r4-flows.test.ts` (4); each failed on `main`. No existing test changed.
