# SYS-05: guidance for past booked tours

Agency booking detail already identified a past Hanoi tour date, but still displayed pre-trip instructions. The same date predicate now chooses a pending-confirmation/clarification message instead of preparation steps. Same-day/future tours retain preparation steps; booking status and the workshop's confirmation authority do not change.

The first history tab still contains On hold and Booked records, including past tours not yet confirmed. Rename its visible label from `Sắp tới` to `Chưa hoàn tất` without changing the `upcoming` URL, counts or filtering, so no pending record disappears. This is a deliberate wording deviation from mockup screen 05 to address the reported misleading label; no spec/data file was edited.

Changed files and reasons:
- Agency booking detail page: use the existing `pastBooked` predicate for next-step copy.
- `booking/agency-list.ts`: truthful label for the existing unfinished-status filter.
- `d25-booked-past-date-labels.test.ts`: fail before the change on preparation instructions after the tour date; verify the day boundary and unchanged Booked status.
- `v3-agency-list.test.ts`, `bkg137-status-tabs.test.ts`: assert the corrected visible label, preserving counts/filter contract.

Validation recorded in the PR. SYS-01 changes the chat action separately in the same page; that PR must also be reviewed. No automatic completion, PROD changes or deployed browser retest.
