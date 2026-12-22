<!--
Sync Impact Report:
- Version change: v1.0.0 -> v1.1.0 (22/12/2026, see "Amendments"); earlier: initial template -> v1.0.0
- List of modified principles:
  - PRINCIPLE_1: I. The Spec is the Source of Truth
  - PRINCIPLE_2: II. Business Rules are Test-First (Non-Negotiable)
  - PRINCIPLE_3: III. Thin Vertical Slices
  - PRINCIPLE_4: IV. Synthetic Data and No Secrets
  - PRINCIPLE_5: V. Humans Approve Every Change
- Added sections: Core Principles, Governance
- Removed sections: Generic placeholder sections (SECTION_2, SECTION_3)
- Technology choices: Explicitly deferred to plan.md as required
- Follow-up TODOs: None
-->

# Hanoi Artisan Bridge Constitution

## Core Principles

### I. The Spec is the Source of Truth
Requirements come only from `docs/spec/`. Data structures come only from `data/` (Session 5 data model, schema and seed). If code and spec disagree, the code is wrong until the spec is changed by a human in `docs/spec/`. Never invent a requirement; mark it `[NEEDS CLARIFICATION]` and stop.

### II. Business Rules are Test-First (Non-Negotiable)
Every business rule (BR-xxx) and every acceptance scenario of the slice being built gets an automated test that is written and seen failing before the code that makes it pass.

### III. Thin Vertical Slices
Build one user story at a time, end to end (screen, logic, data), in priority order P1, P2, P3. A slice is done only when its tests pass and it runs from a clean clone with the commands in `quickstart.md`.

### IV. Synthetic Data and No Secrets
Only the seed data generated in `data/` is used. No real personal data, no API keys or passwords in any committed file; secrets live in `.env`.

*Exception (v1.1.0, 22/12/2026):* the phone numbers and email addresses of the 21 workshops on PROD are contact details the workshops published themselves, and each has a source link. A number without a public source is hidden before submission (22/12/2026). Prices, schedules and bookings stay synthetic. This file holds no number or email address.

### V. Humans Approve Every Change
The agent works on a branch, shows the changed files with a reason for each, and never pushes or merges. A teammate reviews every pull request before merge.

*Exception (v1.1.0, 22/12/2026):* in the final phase an agent sometimes pushes a feature branch and opens a pull request (never `main`, never a force-push, never a merge). Every such pull request still needs a review by someone other than its author before it is merged. Honest record (counted on 22/12/2026 with `gh pr list --repo JustACertainBlue/dbiz3-team-g --state merged --limit 2000 --json number,author,mergedAt,reviews`, keeping PRs merged up to 18/12/2026 and, among them, those with at least one COMMENTED, APPROVED or CHANGES_REQUESTED review by a login other than the PR author): 277 pull requests were merged up to 18/12/2026, and 18 of them had such a review, so this requirement was often not met in practice.

## Governance
Amend only by pull request reviewed by two members; bump the version (MAJOR when a principle is removed or redefined, MINOR when one is added, PATCH for wording). Technology choices are NOT part of the constitution; they belong in `plan.md`.

## Amendments
- **v1.1.0 (22/12/2026, MINOR):** two exceptions added, no principle removed or redefined. Principle IV: workshop contact details that the workshops published themselves, with source links, on PROD. Principle V: agent pushes of feature branches in the final phase, with review by a non-author still required. The five principles are otherwise unchanged. Follows `AGENTS.md` rule 5 and build log §4 row 46.
- **v1.0.0 (07/10/2026):** first version.

**Version**: 1.1.0 | **Ratified**: 2026-10-07 | **Last Amended**: 2026-12-22
