# ADR 0005 — The status and activity breakdown of agencies and workshops stays in the API

- Status: Accepted. The team decided this earlier; the date of the decision was not written down. Recorded here on 2026-12-21
- Decided by: Group G (confirmed by jade, Ng Thư, 2026-12-21)
- Spec: [spec-ADM](../spec/specs/spec-ADM.md) FR-007, FR-008 and §10 #24; [ADM079](../spec/screens/screen-spec-ADM079.md); [function list](../spec/docs/function-list.md) F-ADMIN-07, F-ADMIN-08

## Context

The specification asked the admin overview to show a status breakdown and activity figures for agencies, and status, verification and
activity by village and craft for workshops. The server returns these figures (`GET /api/adm/dashboard`), but `/admin` does not show them.

Until November the overview had two panels for this: agency accounts by status, and verified workshops by village, each with the number of active
ones. They left the web with the v3 interface on 2026-11-22, [#268](https://github.com/JustACertainBlue/dbiz3-team-g/pull/268) (commit `fd739d10`). The documents were not updated at that time.

## Decision

Change the specification, not the screen. `/admin` shows, for the chosen period:

- agencies: the total and how many wait for approval;
- workshops: the total, how many are active and how many wait for approval.

The full breakdown and the activity figures stay in the API and are not shown.

## Consequences

- F-ADMIN-07 and F-ADMIN-08 stay in the product with a smaller screen part, so the function list still has 86 functions.
- The API, its code and its tests do not change.
- An admin who needs the status of one agency or workshop opens the profile review list or the account list.
