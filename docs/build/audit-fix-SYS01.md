# SYS-01: booking chat handoff

The Agency list/detail opened `/messages` without a selection, so the inbox selected the most recently active workshop instead of the booking's workshop. Reuse the existing `ChatOpenButton` and source=Booking API, which derives the Agency/Provider pair from the authorized booking, reuses its active chat or creates one under the existing IAC contract, and navigates with `chat_session_id`. Opening does not send a message.

Changed files and reasons:
- Agency booking list and detail pages: pass the booking id for all three chat actions.
- Their two CSS files: preserve the link/icon presentation for semantic buttons.
- `ChatOpenButton.tsx`: support icon children and accessible names; guard repeated clicks while opening.
- `d15-screen07-next-steps.test.ts`: regression rejects a bare inbox link (failed before the fix).
- `iac-chats-api.test.ts`: verify the returned chat belongs to the booking pair, carries its context, and sends no message; existing forbidden-actor cases remain.

Validation: 25 related tests passed before the extra pair assertions; final focused run, TypeScript and production build recorded in the PR. Initial TypeScript run found stale `.next/types` for the removed schedule page; `next build` regenerated them and passed. No PROD changes or browser verification of a deployed fix.
