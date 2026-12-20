> Integration note (2026-11-07): this preserves the original PR #11 PostgreSQL design and author evidence. The current runnable implementation is on `main` and uses PostgreSQL (until November the shared JSON repository). See [AUT integration](../AUT-INTEGRATION.md) for current commands, routes, test evidence and deviations. Historical task ticks below do not certify the integrated build. Ticks with an "As built" note were checked against `main` `f9392bdd` on 2026-12-20: the result exists, often in another file than the one first planned. They do not prove that the test was written before the code.

# Tasks: US-10 Revise and Resubmit Agency Registration

**Branch**: `001-aut-registration`
**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/api.md](contracts/api.md)

---

## Phase 1: Setup & Foundational
Reuses PostgreSQL connection (`src/lib/db.ts`), registration validation schema (`src/lib/validation.ts`), and registration request tables.

---

## Phase 2: User Story 10 - Revise and Resubmit Agency Registration (Priority: P1)

**Goal**: Guest uses a single-use 24-hour edit link to review and update existing registration fields/documents and resubmit for HDT review, returning the request to Pending Approval and invalidating the token.

### Tests for User Story 10 (Test-First)
> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T001 [P] [US10] Unit & integration tests for revision and resubmission in `tests/business/fr026-resubmit-registration.test.ts` (covers F-AUTH-26, FR-026, BR-014, BR-016, AS-1, AS-2, AS-3) **As built (2026-12-20):** `tests/integration/aut-lifecycle.test.ts`.

### Implementation for User Story 10

- [x] T002 [US10] Implement token validation and resubmission logic in `src/lib/resubmission.ts` (`validateResubmissionToken`, `getResubmissionData`, `resubmitRegistration`) (traces to F-AUTH-26, FR-026, BR-014, BR-016) **As built (2026-12-20):** `readResubmission` and `resubmitRegistration` in `src/lib/auth/lifecycle.ts`.
- [x] T003 [US10] Implement API routes `GET` and `POST /api/register/resubmit` in `src/app/api/register/resubmit/route.ts` validating token, fetching current submission version, and handling resubmissions (traces to F-AUTH-26, FR-026) **As built (2026-12-20):** `src/app/api/register/resubmit/route.ts`.
- [x] T004 [US10] Integrate secure edit mode into screen `REG003` in `src/app/register/page.tsx`, detecting `token` query parameter, prefilling company fields, hiding password fields, and submitting to `/api/register/resubmit` (traces to REG003, AS-1, AS-2) **As built (2026-12-20):** own page `src/app/register/revise/page.tsx`.

---

## Phase 3: Verification & Review

- [x] T005 Run all tests with `npm test` and verify full suite passes **As built (2026-12-20):** covered by CI on every change; green on `main` `f9392bdd`.
- [x] T006 Run `npm run build` and verify clean build **As built (2026-12-20):** covered by CI on every change; green on `main` `f9392bdd`.
- [x] T007 Confirm traceability table in `specs/007-aut-resubmit-registration/research.md` matches Scope table **As built (2026-12-20):** the functions in that table match the scope; its file paths are those of the original branch, the current ones are in the [traceability matrix](../../docs/spec/docs/traceability-matrix.md) (F-AUTH-26).
