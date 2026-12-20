> Integration note (2026-11-07): this preserves the original PR #11 PostgreSQL design and author evidence. The current runnable implementation is on `main` and uses PostgreSQL (until November the shared JSON repository). See [AUT integration](../AUT-INTEGRATION.md) for current commands, routes, test evidence and deviations. Historical task ticks below do not certify the integrated build. Ticks with an "As built" note were checked against `main` `f9392bdd` on 2026-12-20: the result exists, often in another file than the one first planned. They do not prove that the test was written before the code.

# Tasks: US-3 Log Out

**Branch**: `001-aut-registration`
**Input**: [spec.md](spec.md), [plan.md](plan.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/api.md](contracts/api.md)

---

## Phase 1: Setup & Foundational
Reuses existing PostgreSQL infrastructure and `src/lib/auth.ts` from US-2.

---

## Phase 2: User Story 3 - Log Out (Priority: P3)

**Goal**: Authenticated member initiates logout, invalidating the current server session, clearing client session cookie, and redirecting to `/login` (AUT009).

### Tests for User Story 3 (Test-First)
> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T001 [P] [US3] Unit & integration test for session revocation and cookie clearing in `tests/business/fr009-logout.test.ts` (verifies F-AUTH-09, FR-009, AS-1, AS-2, BR-012, BR-013) **As built (2026-12-20):** session read and logout in `tests/contract/product-login-api.test.ts`.

### Implementation for User Story 3

- [x] T002 [US3] Implement `logoutSession(sessionToken: string)` in `src/lib/auth.ts` to set `revoked_at = CURRENT_TIMESTAMP` for the session matching `token_hash` (traces to F-AUTH-09, FR-009) **As built (2026-12-20):** `revokeProductSession` in `src/lib/auth/product-session.ts`.
- [x] T003 [US3] Implement API route `POST /api/auth/logout` in `src/app/api/auth/logout/route.ts` accepting session token from cookie/header, revoking session, and clearing `session_token` cookie (traces to F-AUTH-09, FR-009) **As built (2026-12-20):** `src/app/api/auth/logout/route.ts`; the cookie is `hab_session`.
- [x] T004 [US3] Implement screen `AUT026` Logout Confirmation page in `src/app/logout/page.tsx` with heading "Logout Confirmation", "Confirm logout" button, and "Cancel" button (traces to AUT026, AS-1) **As built (2026-12-20):** a confirmation dialog in `src/app/components/header/AppHeader.tsx` instead of a separate page.

---

## Phase 3: Verification & Review

- [x] T005 Run all test suites with `npm test` and verify all tests pass across all stories **As built (2026-12-20):** covered by CI on every change; green on `main` `f9392bdd`.
- [x] T006 Run `npm run build` and verify all routes compile cleanly **As built (2026-12-20):** covered by CI on every change; green on `main` `f9392bdd`.
- [x] T007 Verify traceability table in `specs/004-aut-logout/research.md` matches Scope table exactly **As built (2026-12-20):** the functions in that table match the scope; its file paths are those of the original branch, the current ones are in the [traceability matrix](../../docs/spec/docs/traceability-matrix.md) (F-AUTH-09).
