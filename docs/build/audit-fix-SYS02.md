# SYS-02: AI recommendation to booking request context

The recommendation links lost the understood day/group size. Snapshot concrete, validated criteria from the profile on each matching response; persist them with that turn's cards. Both detail and schedule links now carry `date`/`guests`, which the existing detail query passes to the request form and group pricing. A multi-day range does not silently choose a day. Old dates remain visible for correction; the request form explains and blocks them, keeping the guest count. Availability and submit validation remain server-authoritative.

Changed files and reasons:
- `ai-matching/card-view.ts`: validate profile context and build contextual detail/schedule URLs.
- `ai-matching/matching-view.ts`: type the optional per-card context.
- `ai-matching/page.tsx`: snapshot context from the profile that produced each card, not later global chips.
- `ai-matching/turn-store.ts`: v2 cache rebuilds old contextless cards from server messages once, using the existing resume behavior; no stored server message is added or removed.
- `explore/v3/RequestButton.tsx`: preserve expired dates visibly, block submission/fetch for them and clear stale slot choices on date changes.
- Card-view, turn-store and `sys02-ai-booking-handoff` tests: validate query-to-form prefill, independent turns, cache invalidation, expired and invalid dates.

Regression: new context tests failed before implementation. Related local fixture tests, TypeScript and production build are recorded in the PR. No PROD data writes or deployed browser retest. A localStorage v1-only conversation will re-run the existing analysis on first reopen, so original browser-only assistant answers are no longer displayed from that old cache; server Agency messages remain intact.
