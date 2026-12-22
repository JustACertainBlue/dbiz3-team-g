# Screen Spec: BKG138 Booking Detail

| Field | Value |
|---|---|
| Screen ID | `BKG138` |
| Screen name | Booking Detail |
| Actor | Tour Agency |
| Priority | Must |
| Belongs to module | `spec-BKG.md` |
| Mockup image | `img/BKG138.png` |
| Status | Revised — pending human approval |

## 1. Purpose

Displays the Agency's booking details and the current collaboration status with the Local Provider.

The controls and decisions below define the current screen specification.

## 2. Mockup

![BKG138](img/BKG138.png)

## 3. Element inventory

| # | Element | Type | Content / data source | Required | Validation |
|---|---|---|---|---|---|
| 1 | Booking Detail | Heading | Booking Detail | No | Static screen title |
| 2 | Own booking details and latest update | Read-only panel | F-SCHED-07 — permitted output fields only | No | Actor-specific field visibility; optional missing values omitted. Never expose tokens, password hashes, session values or internal delivery diagnostics. |
| 3 | Chat (display label “Nhắn tin”; behaviour and function name unchanged, 2026-11-08) | Button / navigation | Agency chat | No | Enabled only when the linked permission/validation guard succeeds |
| 4 | Back | Button / navigation | Booking History | No | Enabled only when the linked permission/validation guard succeeds |
| 5 | Complete payment (“Hoàn tất thanh toán”) | Form | `contact_name`, `contact_phone` — F-SCHED-05; On hold only | Yes | Name up to 120 characters; valid phone number. The status does not change |
| 6 | Cancel (“Huỷ đặt chỗ”) | Button with confirmation | `cancellation_reason` — F-SCHED-05; On hold or Booked. A Booked Booking, or an On hold Booking whose payment was reported, first shows paid amount, refund % and refund amount; after that cancel, the refund request goes to the Local Provider as a card in Chat (BR-021) | Yes | Reason required |
| 7 | Refund received | Button | Cancelled, after the Local Provider confirmed the refund was sent — F-SCHED-05 | No | Enabled only when the linked permission/validation guard succeeds |
| 8 | Experience name | Link | Experience of the Booking — F-SCHED-07 | No | Opens the Experience detail |
| 9 | Message the workshop to change the date or group size (“Nhắn xưởng để đổi ngày hoặc số khách”) | Button | Agency chat | No | Shown as a button, not as a text link |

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
| 1 | Chat (“Nhắn tin”) | Select | Agency chat | COM048 |
| 2 | Back | Select | Booking History | BKG137 |
| 3 | Complete payment / Cancel / Refund received | Select | Saves, shows the new state and writes one card in Chat | stay |
| 4 | Experience name | Select | Experience detail | DSC033 |
| 5 | Message the workshop to change the date or group size | Select | Agency chat | COM048 |

Shared avatar navigation for authenticated actors: My Account → ACC129; My Business → PRF019 (Agency) / PRF127 (Provider), omitted for Admin without a business; Logout → AUT026. Agency main navigation uses EXP017/AIT121/BKG137/SCH141/COM048; Provider uses DSH018/EXP067/BKG133/COM065 (the schedule is on DSH018); Admin uses ADM079/ADM095. Guest has EXP120 and AUT009/REG003; its AI link leads to AUT009.

## 6. Screen-level rules

| Rule ID | Rule | Source |
|---|---|---|
| SR-001 | Check action permission and resource scope on every protected request; hiding a button alone is insufficient. Read-only screens have no mutation controls. | AUT FR-016 |
| SR-003 | The Agency cannot edit or confirm a Booking. Refund amounts follow spec-BKG BR-021 to BR-024. | spec-BKG BR-002 |
| SR-002 | Validate the inputs and render outputs exactly as the linked module contracts; server/context fields are not freely editable form controls. | Linked FR table |
| SR-004 | In "Hoàn tất thanh toán", `contact_phone` is prefilled: the phone already saved on the Booking, else the phone in the Agency profile, else the account phone. The field stays editable. | F-SCHED-05; PR #433 (2026-12-22) |

## 7. Linked requirements

| Module | FR ID | Function ID | Screen responsibility |
|---|---|---|---|
| BKG | FR-007 | F-SCHED-07 | View Booking Detail |
| BKG | FR-005 | F-SCHED-05 | Report payment, cancel, confirm refund received |

## 8. Responsive and accessibility notes

- Smallest supported width: 360px
- What collapses or stacks on a narrow screen: the two-column layout (main content left, status/financial/contact panels right) stacks to a single column
- Text that must remain readable (contrast, minimum size): "[Updated by Provider]" tags and the update banner must remain visually distinct (not color alone) so changes are not missed by colorblind users

## 9. Decisions and review

Use the approved Function List and [shared consistency contract](../docs/consistency-contract.md). No new feature is implied by decorative legacy mockup copy. Human approval of this revision is pending; technical Plan choices remain separately identified.

## Completion checklist

- [x] Linked functions have corresponding module FR and IO contracts.
- [x] Inputs name their validation and required/optional condition.
- [x] Default, empty, loading, error and success states are defined.
- [x] Navigation targets use existing Screen IDs.
- [ ] Human approval of the revised specification.
