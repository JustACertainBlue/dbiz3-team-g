> Integration note (2026-11-07): this preserves the original PR #11 PostgreSQL design and author evidence. The current runnable implementation is on `main` and uses PostgreSQL (until November the shared JSON repository). See [AUT integration](../AUT-INTEGRATION.md) for current commands, routes, test evidence and deviations. Historical task ticks below do not certify the integrated build. Ticks with an "As built" note were checked against `main` `f9392bdd` on 2026-12-20: the result exists, often in another file than the one first planned. They do not prove that the test was written before the code.

# Tasks: US-6 Verify Agency

**Branch**: `001-aut-registration`
**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/api.md](contracts/api.md)

---

## Phase 1: Setup & Foundational
Reuses PostgreSQL connection (`src/lib/db.ts`), authentication & session verification (`src/lib/auth.ts`), and registration schema.

---

## Phase 2: User Story 6 - Verify Agency (Priority: P1)

**Goal**: HDT Admin reviews pending Agency registrations, taking an `Approve`, `Request More Information`, or `Reject` decision with audit/review records and notifications.

### Tests for User Story 6 (Test-First)
> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T001 [P] [US6] Unit & integration tests for Agency verification decisions in `tests/business/fr018-verify-agency.test.ts` (covers F-AUTH-18, FR-018, BR-002, BR-003, BR-014, BR-016, AS-1, AS-2, AS-3) **As built (2026-12-20):** `tests/unit/agency-review.test.ts`, `tests/integration/aut-registration-flow.test.ts`.

### Implementation for User Story 6

- [x] T002 [US6] Implement `reviewAgencyRegistration` and `getAgencyReviewDetails` in `src/lib/agency-review.ts` applying status changes, recording review history, issuing 24h resubmission tokens for More Info, and writing notification emails (traces to F-AUTH-18, FR-018, BR-014, BR-016) **As built (2026-12-20):** `src/lib/auth/agency-review.ts`.
- [x] T003 [US6] Implement API route `GET` and `POST /api/admin/agency-reviews` in `src/app/api/admin/agency-reviews/route.ts` checking HDT admin role and executing review actions (traces to F-AUTH-18, FR-018) **As built (2026-12-20):** `src/app/api/auth/agency-reviews/route.ts`.
- [x] T004 [US6] Implement screen `VER119` Account Information in `src/app/admin/verify/account/page.tsx` displaying read-only account details and link to VER146 (traces to VER119) **As built (2026-12-20):** account details and submitted profile are on one page, `src/app/admin/agencies/[id]/page.tsx`.
- [x] T005 [US6] Implement screen `VER146` View Pending Profile in `src/app/admin/verify/review/page.tsx` with submitted profile, documents, decision dropdown, comments, and submit button (traces to VER146, AS-1, AS-2, AS-3) **As built (2026-12-20):** `src/app/admin/agencies/[id]/page.tsx`.
- [x] T006 [US6] Implement placeholder screen `ADM095` in `src/app/admin/users/page.tsx` displaying screen ID and name (traces to ADM095) **As built (2026-12-20):** the real account list instead of a placeholder, `src/app/admin/users/page.tsx`.

---

## Phase 3: Verification & Review

- [x] T007 Run all test suites with `npm test` and verify all tests pass **As built (2026-12-20):** covered by CI on every change; green on `main` `f9392bdd`.
- [x] T008 Run `npm run build` and verify clean build **As built (2026-12-20):** covered by CI on every change; green on `main` `f9392bdd`.
- [x] T009 Verify traceability table in `specs/006-aut-verify-agency/research.md` matches Scope table **As built (2026-12-20):** the functions in that table match the scope; its file paths are those of the original branch, the current ones are in the [traceability matrix](../../docs/spec/docs/traceability-matrix.md) (F-AUTH-18).
