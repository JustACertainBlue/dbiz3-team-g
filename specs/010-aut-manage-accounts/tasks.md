> Integration note (2026-11-07): this preserves the original PR #11 PostgreSQL design and author evidence. The current runnable implementation is on `main` and uses PostgreSQL (until November the shared JSON repository). See [AUT integration](../AUT-INTEGRATION.md) for current commands, routes, test evidence and deviations. Historical task ticks below do not certify the integrated build. Ticks with an "As built" note were checked against `main` `f9392bdd` on 2026-12-20: the result exists, often in another file than the one first planned. They do not prove that the test was written before the code.

# Tasks: US-9 Manage Accounts

Feature: `specs/010-aut-manage-accounts`
Story: US-9 (P1) — Manage Accounts (UC-ACC-09; F-AUTH-21, F-AUTH-22, F-AUTH-16; screens ADM095, ADM118)

---

## Phase 1: Tests first

- [x] T001 [US9] Write failing tests for FR-021 / FR-022 / FR-016 / BR-009 / BR-010 / BR-011 / BR-013 / AS-1 / AS-2 / AS-3 / AS-4 in `tests/business/fr021-fr022-manage-accounts.test.ts` **As built (2026-12-20):** `tests/unit/admin-accounts.test.ts`, `tests/integration/aut-lifecycle.test.ts`.
  - AS-1: HDT sees all platform accounts; UBND sees only Local Providers in its assigned village (FR-021, BR-009)
  - AS-2: Disabling account sets status to 'Disabled' and invalidates active sessions immediately (FR-022, BR-013)
  - AS-3: UBND resets password only for Local Providers in assigned village; cross-village or non-provider target is 403 denied (FR-022, BR-009, FR-016)
  - AS-4: Account actions do not modify business or profile content (BR-010)
  - Edge: Enable restores previous status from account_status_history (FR-022)
  - Edge: Filtering by role and status (FR-021)
  - Edge: Non-admin actor cannot list or manage accounts (FR-016)

## Phase 2: Business logic

- [x] T002 [US9] Create `src/lib/account-management.ts` exporting `listAccounts()`, `applyAccountAction()`, and `getAccountDetails()` (FR-021, FR-022, FR-016, BR-009, BR-010, BR-011, BR-013) **As built (2026-12-20):** `src/lib/auth/admin-accounts.ts`.
  - Scope checking: HDT = platform-wide; UBND = assigned village Local Providers only
  - Disable: record in account_status_history, update account_status='Disabled', revoke active sessions
  - Enable: retrieve last status from account_status_history, restore status, record in history
  - Reset password: generate temp password, hash, update user_accounts, write outbox credentials
  - Audit logging for all actions

## Phase 3: API routes

- [x] T003 [US9] Create API routes for accounts listing and management actions: **As built (2026-12-20):** `src/app/api/auth/users/route.ts`.
  - `src/app/api/admin/accounts/route.ts` — GET handler with session guard, query param filters, pagination
  - `src/app/api/admin/accounts/[userId]/action/route.ts` — POST handler with session guard, action dispatch

## Phase 4: UI screens

- [x] T004 [US9] Implement screens: **As built (2026-12-20):** `src/app/admin/users/page.tsx` and `src/app/admin/users/[userId]`.
  - `src/app/admin/users/page.tsx` — ADM095 User Management (list table, filters, action links)
  - `src/app/admin/users/[userId]/actions/page.tsx` — ADM118 Account Information & Access Actions
  - `src/app/admin/view-account/page.tsx` — ADM145 minimal placeholder (Anti-invention rule 4)

## Dependencies

- T001 before T002 (tests-first)
- T002 before T003
- T003 before T004
