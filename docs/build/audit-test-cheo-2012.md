# Test chéo 20/12/2026: Fail cases fixed on `fix/cross-test-2012`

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
- `tests/integration/ait-budget-and-suggestions.test.ts`: the hidden-model-context test of a "Gợi ý thêm" tap runs on `AIT_BRAIN=v1`, the only brain that still uses it (AI-12).

Not fixed here: EX-01 image upload rules (multi-select, delete all, progress), new experience on top, "Xem tất cả" scope;
EX-21 / BK-16 mobile layout; BK-01 request card without reload. PR #333 already covers the AI card link date/guests (AI-17 part).
