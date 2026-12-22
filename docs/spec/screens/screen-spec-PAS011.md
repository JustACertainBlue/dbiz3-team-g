# Screen Spec: PAS011 Enter Registered Email

| Field | Value |
|---|---|
| Screen ID | `PAS011` |
| Screen name | Enter Registered Email |
| Actor | All Actors |
| Priority | Must |
| Belongs to module | `spec-AUT.md` |
| Mockup image | `img/PAS011.png` |
| Status | Revised — pending human approval |

## 1. Purpose

User enters their registered email address to request a password reset link. Form includes: Email input field, "Send Reset Link" button, "Back to Login" link.

The controls and decisions below define the current screen specification.

## 2. Mockup

![PAS011](img/PAS011.png)

## 3. Element inventory

| # | Element | Type | Content / data source | Required | Validation |
|---|---|---|---|---|---|
| 1 | Enter Registered Email | Heading | Enter Registered Email | No | Static screen title |
| 2 | Email | Input | `email` — F-AUTH-11 | Yes | email (Email; Required) |
| 3 | Send reset link | Button / navigation | Always return generic result whether email exists or not | No | Enabled only when the linked permission/validation guard succeeds |

## 4. States

| State | What the user sees | Trigger |
|---|---|---|
| Default | Permitted data or a prefilled form; role-specific actions only | Authorized screen load |
| Empty | No records/optional values shown with explanatory text; never infer availability from absent bookings | Successful response with no data |
| Loading | Skeleton/progress; mutation actions disabled while their request is pending | Fetch/upload/save in progress |
| Error | Defined field errors or fetch failure with Retry; no successful transition or partial mutation is shown | Validation, permission or service failure |
| Success / confirmation | Refreshed read-only data or saved result; navigate only after successful linked action | Successful read/mutation |

## 5. Interactions and navigation

| # | Element | User action | System response | Goes to screen |
|---|---|---|---|---|
| 1 | Send reset link | Select | Always return generic result whether email exists or not | PAS014 |

Shared avatar navigation for authenticated actors: My Account → ACC129; My Business → PRF019 (Agency) / PRF127 (Provider), omitted for Admin without a business; Logout → AUT026. Agency main navigation uses EXP017/AIT121/BKG137/SCH141/COM048; Provider uses DSH018/EXP067/BKG133/COM065 (the schedule is on DSH018); Admin uses ADM079/ADM095. Guest has EXP120 and AUT009/REG003; its AI link leads to AUT009.

## 6. Screen-level rules

| Rule ID | Rule | Source |
|---|---|---|
| SR-001 | Check action permission and resource scope on every protected request; hiding a button alone is insufficient. Read-only screens have no mutation controls. | AUT FR-016 |
| SR-002 | Validate the inputs and render outputs exactly as the linked module contracts; server/context fields are not freely editable form controls. | Linked FR table |
| SR-003 | Unknown and known emails produce the same visible result. Recovery token and delivery status are internal, not exposed in UI. | Function List and shared consistency contract |

## 7. Linked requirements

| Module | FR ID | Function ID | Screen responsibility |
|---|---|---|---|
| AUT | FR-010 | F-AUTH-10 | Display password recovery form |
| AUT | FR-011 | F-AUTH-11 | Validate email, generate token & send recovery email |

## 8. Responsive and accessibility notes

- Smallest supported width: 360px
- What collapses or stacks on a narrow screen: dark branding panel stacks above the form; step indicator remains horizontal but may shrink
- Text that must remain readable (contrast, minimum size): step numbers ≥12px, form text ≥14px

## 9. Decisions and review

Use the approved Function List and [shared consistency contract](../docs/consistency-contract.md). No new feature is implied by decorative legacy mockup copy. Human approval of this revision is pending; technical Plan choices remain separately identified.

## Completion checklist

- [x] Linked functions have corresponding module FR and IO contracts.
- [x] Inputs name their validation and required/optional condition.
- [x] Default, empty, loading, error and success states are defined.
- [x] Navigation targets use existing Screen IDs.
- [ ] Human approval of the revised specification.
