# ADR 0004 — Five functions are out of the product; the specification now says so

- Status: Accepted. The team agreed to drop them in person while building v3; recorded here on 2026-12-19
- Decided by: Group G (reasons stated by Ng Thư, 2026-12-19)
- Spec: the functions are removed from the [PRD](../prd.md), the [function list](../spec/docs/function-list.md) (91 → 86), the module specs and the diagrams

## Context

During the v3 interface work the team stopped offering five functions but did not update the documents at that time.
The web and the specification therefore disagreed until this change.

## Decision

| Function | Why it was dropped | When it left the web |
|---|---|---|
| F-ADMIN-05 Filter by village (Must), F-ADMIN-06 Filter by agency / provider (Should) | Users open the overview for a quick picture; the time filter is enough | 2026-11-22, [#268](https://github.com/JustACertainBlue/dbiz3-team-g/pull/268) |
| F-CHAT-04 Close chat (Should) | Not needed: one chat per agency–workshop pair simply continues | Decided 2026-11-21, removed 2026-11-22, [#268](https://github.com/JustACertainBlue/dbiz3-team-g/pull/268) |
| F-PROFILE-07 AI description refinement (Should) | Not needed: the workshop writes its own description | 2026-12-03, workshop profile (build log Entry 134) and experience form ([#325](https://github.com/JustACertainBlue/dbiz3-team-g/pull/325)) |
| F-MATCH-13 Detect the end of a chat (Should) | Not needed once chats are no longer closed | Never built ([checklist](../build/mvp-alpha-checklist.md) #54) |

Two rules were aligned with the web at the same time: a guest sees the starting price per guest, and an experience
stays editable while it has bookings (rows 4 and 52 of the [deviation list](../build/ui-v3-spec-deviations.md)).

## Kept in the specification

F-AUTH-19 (create a UBND account) and F-AUTH-20 (create a workshop account) stay. Their server code exists, but no
screen opens it since 2026-11-22. The team will reopen the screen when the email service that sends the first password
is connected. Reopened on 2026-12-20 as a popup on the account list, with email through Brevo (spec-AUT §10 #23); before that the team issued these accounts with `npm run db:provision-role-accounts`.

## Consequences

- UBND still sees only its own village; that comes from the session, not from a filter.
- Chats closed before the change stay readable.
- Some code and tests of the removed functions remain in the repository. No screen uses them.
- Build logs and older plans still mention these functions, because they record past work.
