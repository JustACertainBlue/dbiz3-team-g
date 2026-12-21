> Integration note (2026-11-07): this preserves the original PR #11 PostgreSQL design and author evidence. The current runnable implementation is on `main` and uses PostgreSQL (until November the shared JSON repository). See [AUT integration](../AUT-INTEGRATION.md) for current commands, routes, test evidence and deviations. Historical task ticks below do not certify the integrated build. Ticks with an "As built" note were checked against `main` `f9392bdd` on 2026-12-20: the result exists, often in another file than the one first planned. They do not prove that the test was written before the code.

# Tasks: US-5 Change Password

**Branch**: `001-aut-registration`
**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/api.md](contracts/api.md)

---

## Phase 1: Setup & Foundational
Reuses PostgreSQL connection (`src/lib/db.ts`), password hashing (`src/lib/password.ts`), and session authentication (`src/lib/auth.ts`).

---

## Phase 2: User Story 5 - Change Password (Priority: P2)

**Goal**: Authenticated member updates their password, verifying current credentials, ensuring new password complexity, writing an audit log entry, and clearing `must_change_password`.

### Tests for User Story 5 (Test-First)
> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T001 [P] [US5] Unit & integration tests for password change in `tests/business/fr014-change-password.test.ts` (covers F-AUTH-14, FR-014, FR-008, AS-1, AS-2, complexity, and audit trail) **As built (2026-12-20):** `tests/unit/aut-change-password-current.test.ts`, `tests/integration/aut-lifecycle.test.ts`.

### Implementation for User Story 5

- [x] T002 [US5] Implement `changePassword` logic in `src/lib/password-change.ts` validating current password, new password complexity, updating `user_accounts`, clearing `must_change_password`, and inserting into `audit_logs` (traces to F-AUTH-14, FR-014, FR-008) **As built (2026-12-20):** `changePassword` in `src/lib/auth/lifecycle.ts`.
- [x] T003 [US5] Implement API route `POST /api/auth/change-password` in `src/app/api/auth/change-password/route.ts` validating session token, parsing inputs, and calling `changePassword` (traces to F-AUTH-14, FR-014) **As built (2026-12-20):** `src/app/api/auth/change-password/route.ts`.
- [x] T004 [US5] Implement screen `ACC129` Change Password panel in `src/app/account/page.tsx` with Current password, New password, Confirm new password, security reminder text, and Change Password button (traces to ACC129, F-AUTH-13, FR-013, FR-008) **As built (2026-12-20):** own page `src/app/account/change-password/page.tsx`.

---

## Phase 3: Verification & Review

- [x] T005 Run all tests with `npm test` and verify full suite passes **As built (2026-12-20):** covered by CI on every change; green on `main` `f9392bdd`.
- [x] T006 Run `npm run build` and verify clean build **As built (2026-12-20):** covered by CI on every change; green on `main` `f9392bdd`.
- [x] T007 Confirm traceability table in `specs/005-aut-change-password/research.md` matches Scope table **As built (2026-12-20):** the functions in that table match the scope; its file paths are those of the original branch, the current ones are in the [traceability matrix](../../docs/spec/docs/traceability-matrix.md) (F-AUTH-13, F-AUTH-14).
