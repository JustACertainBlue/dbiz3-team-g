# Hanoi Artisan Bridge

Hanoi Artisan Bridge is a responsive web platform that connects Tour Agencies with verified Local Providers offering craft-village experiences. It supports discovery, AI-assisted matching, chat, booking management and scoped monitoring for the Hanoi Department of Tourism (HDT) and commune People's Committees (UBND).

- **Live site:** https://hanoi-artisan-bridge.onrender.com
- **User guide (Vietnamese, by role):** [docs/user-guide.md](docs/user-guide.md)
- **Scope:** [docs/prd.md](docs/prd.md); detailed contracts: [Function List](docs/spec/docs/function-list.md) and [module specifications](docs/spec/specs/)
- **Test results:** [docs/test/test-report.md](docs/test/test-report.md)
- **Team and who owns what:** [docs/team-allocation.md](docs/team-allocation.md)
- **How AI was used:** [docs/ai-native-process.md](docs/ai-native-process.md)
- **Demo video:** [Watch the demo](docs/demo/demo-video.mp4) (under 4 minutes, English voice, Vietnamese subtitles)

## Where to find each deliverable

| Deliverable | Where |
|---|---|
| 1. Source code | This repository; how to run it: [Run from a clean clone](#run-from-a-clean-clone) |
| 2. Production link | https://hanoi-artisan-bridge.onrender.com |
| 3. User guide | [docs/user-guide.md](docs/user-guide.md) |
| 4. Spec Kit artifacts | [Constitution](.specify/memory/constitution.md); spec, plan and tasks per feature in [specs/](specs/) |
| 5. Spec Document and ERD | [Module specifications](docs/spec/specs/), [Function List](docs/spec/docs/function-list.md), [screen specs](docs/spec/screens/); ERD: [data/08-physical-erd.mmd](data/08-physical-erd.mmd), [data/06-physical-data-model.md](data/06-physical-data-model.md) |
| 6. Test report | [docs/test/test-report.md](docs/test/test-report.md) |
| 7. AI usage log | [docs/ai-use-log.md](docs/ai-use-log.md); process: [docs/ai-native-process.md](docs/ai-native-process.md) |
| 8. Demo video and team sheet | [Demo video](docs/demo/demo-video.mp4); [team sheet](docs/team/phan-cong.md), [team allocation](docs/team-allocation.md) |

## Try the live site

The site runs on Render's free plan, so the first page can take up to a minute while the server wakes up. A Guest can open it without an account. Demo accounts for the four roles are given to the lecturer privately; no password is kept in this repository.

The live site holds the team's demo data. Please use made-up data, and start the name of anything you create with `[T-<your name>]` so we can find and remove it.

On the live site, workshop names and business contacts come from public web pages. Prices, schedules, bookings and accounts are synthetic.

Email: when the Brevo variables below are set, as on the live site, the web sends real emails for new UBND and workshop accounts, agency registration (OTP), "Quên mật khẩu" and registration review results. Without them these flows show "Email chưa được cấu hình"; on a laptop they can be tested with `HAB_EMAIL_MODE=dev-outbox`. Details: [docs/env/email.md](docs/env/email.md).

## Run from a clean clone

You need Node.js 22, Python 3 and your own empty Supabase project (PostgreSQL 17, Data API disabled). Never use the live database for development.

1. Clone and install.

   ```powershell
   git clone https://github.com/JustACertainBlue/dbiz3-team-g.git
   cd dbiz3-team-g
   npm ci
   Copy-Item .env.example .env.local
   ```

   If PowerShell blocks `npm`, use `npm.cmd`. On macOS use `cp .env.example .env.local`.

2. Fill in `.env.local` with the values of your Supabase project:

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | Owner connection string, Session pooler |
   | `SUPABASE_URL` | Project URL |
   | `SUPABASE_SECRET_KEY` | Backend secret key |
   | `SUPABASE_STORAGE_BUCKET` | `hab-private` |
   | `HAB_EMAIL_MODE` | Optional: `dev-outbox` writes emails to `.demo-data/` instead of sending them; `brevo` also needs `BREVO_API_KEY`, `HAB_EMAIL_FROM` and `NEXT_PUBLIC_APP_URL` |
   | `GEMINI_API_KEY`, `GROQ_API_KEY`, `CLOUDFLARE_*` | Optional: language models for AI Tour Matching, which is rule-based first |

3. Create the database. `db:provision-app` writes `DATABASE_APP_URL` to `.env.local` for you.

   ```powershell
   npm run db:check
   npm run db:migrate
   npm run db:seed
   npm run db:provision-app
   npm run db:check:app
   ```

4. Create the private file storage and upload the sample pictures.

   ```powershell
   npm run storage:setup
   npm run storage:catalog -- --apply
   ```

5. Start the site and open http://localhost:3000.

   ```powershell
   npm run dev
   ```

More detail: [database](docs/env/supabase-quickstart.md), [storage](docs/env/supabase-storage.md), all variables in [.env.example](.env.example).

### Local accounts

These synthetic seed accounts accept any non-empty password in development only. Production rejects them. The UBND account must change its temporary password at its first login (**Đổi mật khẩu tạm**).

| Role | Email |
| --- | --- |
| Tour Agency | `thanhvien13@example.invalid` |
| Local Provider (workshop) | `thanhvien19@example.invalid` |
| UBND, Bát Tràng | `thanhvien1@example.invalid` |
| HDT | `thanhvien9@example.invalid` |

## Checks

```powershell
npm test
npm run lint
npm run build
python data/scripts/validate_seed.py
```

`npm test` uses isolated fixtures and needs no database. Results for the current version: [test report](docs/test/test-report.md). `npm run test:postgres` and `npm run test:storage` run against your own Supabase project. CI runs on Windows and macOS.

## Technology

TypeScript, Next.js 14 (App Router), React 18, PostgreSQL and private file storage on Supabase, Vitest, hosted on Render and deployed from `main`.

## Repository map

| Path | Content |
| --- | --- |
| [docs/user-guide.md](docs/user-guide.md) | How to use the site, by role |
| [docs/prd.md](docs/prd.md) | Product requirements and MoSCoW scope |
| [docs/spec/](docs/spec/) | Function List, module and screen specifications, architecture, traceability |
| [data/](data/README.md) | Data model, ERDs, schema, data dictionary and synthetic seed |
| [src/](src/) | Application code |
| [tests/](tests/) | Automated tests |
| [supabase/migrations/](supabase/migrations/) | Database changes, in order |
| [docs/adr/](docs/adr/) | Architecture decisions |
| [docs/test/](docs/test/) | Test plan, test report, manual test cases |
| [specs/](specs/) | One folder per built feature: specification snapshot, plan, tasks |
| [docs/team-allocation.md](docs/team-allocation.md) | Who owns which module and its code |
| [docs/ai-native-process.md](docs/ai-native-process.md), [docs/ai-use-log.md](docs/ai-use-log.md) | How AI agents were used and what humans decided |
| [docs/build/](docs/build/) | Build log, deployment and operation notes |
| [AGENTS.md](AGENTS.md) | Rules for AI coding agents |

## Known limitations

- **Payment:** there is no payment gateway; money goes from the agency to the workshop outside the site. The site records it with a manual confirmation flow: the agency presses "Hoàn tất thanh toán", the workshop checks its account and presses "Đã nhận tiền", and the booking becomes Booked. Refunds work the same way ("Xác nhận đã hoàn tiền", then "Xác nhận đã nhận tiền hoàn lại"). If the agency reported the payment and cancels before the workshop confirmed it, the workshop gets a refund request and may answer "Chưa nhận được tiền" instead. The QR code on the payment screen is a fixed sample image, not the workshop's real account.
- **Chat and bookings refresh about every 15 seconds**, not instantly.
- **AI Tour Matching** works in three steps ([ADR 0003](docs/adr/0003-ai-matching-v2-brain.md)): rules read the message, and a language model is asked only when the rules are unsure; the search then filters the verified experiences with fixed rules (calendar, group size, price with a small margin) and ranks them; a language model writes the reply and the reasons last. A question the rules cannot place goes to the model with the facts of the workshops. Unusual wording may still be misunderstood.
- **Explore:** there is no "nearby" search, because villages have no coordinates. The learning loop runs per Tour Agency: what it asks AI Tour Matching (`src/lib/preferences/chat-learning.ts`) and what it does on Explore (views, quote requests, bookings) update its preference weights, halved every 30 days, and Explore re-ranks with them ("Xem tiếp", "Vì …", "Gợi ý bất ngờ"). What is not run is the weekly tuning of the shared ranking weights for everyone (spec-EXP FR-015 to FR-017, Should): `src/lib/explore/learning.ts` has it with unit tests, but no job runs it.
- **Hosting:** hosted on Render's free plan: after a quiet period the first page can take up to a minute. The app is built for a single server instance.
- **Tests:** the tests that need a real database or storage are run by hand, not in CI.

Open defects: [test report, sections 6, 7 and 9](docs/test/test-report.md).

## Conventions

- Booking statuses: `On hold`, `Booked`, `Completed`, `Cancelled`.
- `ADMIN` is the role; `HDT` and `UBND` are its subtypes.
- Never commit real personal data, passwords, API keys, tokens or `.env` files.
