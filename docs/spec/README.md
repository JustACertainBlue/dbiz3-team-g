# Hanoi Artisan Bridge Specification Package

Group G, DBIZ3 Session4. Current revision: 20 December 2026, aligned with `main`. The differences between the approved screens and the mockups are listed in [ui-v3-spec-deviations.md](../build/ui-v3-spec-deviations.md); the removed functions in [ADR 0004](../adr/0004-removed-functions.md).

- [Shared actor, state and field contract](docs/consistency-contract.md)
- [Use Case table required by the lecturer](docs/architecture/use-case-diagram.md)
- [Function List](docs/function-list.md)
- [Screen List](docs/screen-list.md)
- [Current context](docs/architecture/context.md)
- [System Configuration proposal](docs/architecture/system%20configuration.md)
- [Usage Flow](docs/architecture/usage%20flow.md)
- [Sequence Diagrams](docs/architecture/sequence-diagram.md)
- [Traceability matrix](docs/traceability-matrix.md)
- Module Specs: `specs/spec-AUT.md`, `spec-PRF.md`, `spec-AIT.md`, `spec-EXP.md`, `spec-BKG.md`, `spec-ADM.md`, `spec-IAC.md`.
- Screen Specs: `screens/screen-spec-<ID>.md`; each spec references its existing PNG mockup in `screens/img/`.

Admin remains one actor with HDT/UBND subtypes. Use Case stays in table format. The DBIZ2 workbook, context DOCX and PNG mockups are preserved without modification. Stack/transport choices belong to Plan; unresolved field-design questions are listed in the shared contract. This revision does not add payment/staff-management features or change arrival/completion business rules.
