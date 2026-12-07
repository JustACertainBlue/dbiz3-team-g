# SYS-03: truthful registration availability

PROD cannot send registration email, yet the form promised OTP and result delivery. The UI now receives availability from the same server predicate as the existing delivery adapter. PROD (even with an outbox flag) and DEV without the adapter show an unavailable CTA, explain that the user need not enter/upload information, and offer Explore. The submit handler also refuses the unavailable path. Explicit local outbox mode explains test-code retrieval without promising real email or a review SLA.

Changed files and reasons:
- `lib/auth/registration-availability.ts`: one predicate matching the existing delivery contract.
- `registration-delivery.ts`: reuse that predicate; no new adapter or writes.
- Registration layout and new context provider: pass a server-derived boolean to the client; dynamic rendering avoids freezing environment-dependent availability at build time.
- Registration page: conditional copy, disabled CTA and submit guard; all stored field names stay intact.
- `sys03-registration-availability.test.ts`: reproduce false promises before the change; cover PROD, disabled DEV and local outbox without writing an outbox file.
- `v3-account-mockup.test.ts`: enumerate the nine email-dependent wording deviations; retain the other content/order checks.

SYS-04 remains separate: the team has no approved terms/privacy documents (human response 07 December). This PR does not invent legal copy or links and does not enable real email. Validation is recorded in the PR.
