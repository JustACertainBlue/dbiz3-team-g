<!-- DBIZ3-SNAPSHOT source=docs/spec/specs/spec-ADM.md sha256=59e5cbe532946140077c78b0e7199fdd5202441a48aeba9e4887a2c6624d50cf taken=2026-12-21T04:06Z -->
<!-- Read-only copy for Spec Kit. Do not edit here. Edit docs/spec/specs/spec-ADM.md, then run:
     uv run tools/start_feature.py --refresh -->

# Spec Document: Admin Dashboard

| **Field**                 | **Value**                                                                                                                      |
|---------------------------|--------------------------------------------------------------------------------------------------------------------------------|
| Module ID                 | ADM                                                                                                                            |
| Module name               | Admin Dashboard                                                                                                                |
| Spec version | v0.2 — consistency revision |
| Author (team member)      | Group G                                                                                                                        |
| Date | 28/09/2026 |
| Status | Revised — pending human approval |
| Approved by (Client role) | Pending human approval |
| DBIZ2 source              | Function List rows **F-ADMIN-01 .. F-ADMIN-04, F-ADMIN-07 .. F-ADMIN-10**; Use Case **UC-ADM-01**; Screen ADM095, ADM117, ADM118, VER146, VER119, ADM079 |

Shared actor/state/field definitions: [Consistency Contract](../docs/consistency-contract.md). Exact current Function contracts are in §5/5.1. Technical choices and unresolved field-design questions are explicitly separated there.

**1. Purpose and scope (mandatory)**

> The Admin Dashboard provides HDT and UBND administrators with summarized operational information about Agencies, Local Providers, Bookings and Agency–Provider collaboration within their authorized data scope. It supports role-based monitoring through metric cards, charts and a time filter without granting Booking lifecycle control or profile-edit authority.

**In scope**

- Display role-specific Admin Dashboard.

- Load dashboard metrics according to Admin scope.

- Show summary metric cards.

- Filter metrics by time period.

- View Agency metrics.

- View Local Provider metrics.

- View Booking metrics.

- View Agency–Provider collaboration metrics.

**Out of scope**

- Creating, updating, confirming, cancelling or completing Bookings.

- Editing Agency or Local Provider profile content.

- Creating or managing user accounts; this belongs to Authentication, Access & User Management.

- Verifying Agency registration or Local Provider profile.

- Editing Experience content.

- Direct drill-down entity management unless separately defined by another module.

- Global system configuration.

- Ranking/AI analytics from Explore or AI Matching.

**Depends on**

| **Dependency**                                     | **Purpose**                                                                       |
|----------------------------------------------------|-----------------------------------------------------------------------------------|
| **AUT – Authentication, Access & User Management** | Provides HDT/UBND role and authorized data scope.                                 |
| **PRF – Profile Management**                       | Supplies Agency and Provider profile/status information used by metrics.          |
| **BKG – Schedule / Booking Management**            | Supplies Booking status, Booking records and Booking-based activity data.         |
| **CHAT – In-app Chat**                             | May contribute to Provider activity metrics where Chat interactions are included. |

**2. Actors (mandatory)**

| **Actor**               | **Role in this module**                                                                                         | **Where it comes from** |
|-------------------------|-----------------------------------------------------------------------------------------------------------------|-------------------------|
| **HDT Admin**           | Views platform-wide dashboard metrics | F-ADMIN-01–04, 07–10           |
| **UBND Admin**          | Views dashboard metrics restricted to its assigned village                                                      | F-ADMIN-01–04, 07–10           |
| **System**              | Loads, aggregates, filters, calculates and presents dashboard metrics                                           | F-ADMIN-01–03           |
| **Authentication/RBAC** | Supplies role and assigned-village scope used by dashboard filtering                                            | F-AUTH-15/16            |

**3. User scenarios and acceptance criteria (mandatory)**

Because the final Use Case contains only **one Admin Dashboard use case**, the dashboard capabilities are covered under one main user scenario.

## **US-1 (P1): View Admin Dashboard — UC-ADM-01**

**Journey.** As an HDT or UBND Admin, I want to view operational metrics within my permitted scope so that I can monitor platform or village activity.

### **Acceptance scenarios**

1.  Given an HDT Admin opens the Dashboard, when data loads, then platform-wide permitted metrics and controls are displayed.

2.  Given an UBND Admin opens the Dashboard, when data loads, then metrics are restricted to the Admin's assigned village.

3.  Given a time filter is applied, then all applicable metric cards/charts/lists refresh for that period.

7.  The Total Agencies card shows the total and the Agencies waiting for approval within the permitted scope; the status breakdown and activity are available from the dashboard API only.

8.  The Total Providers card shows the total, the active Providers and those waiting for approval within the permitted scope; status and verification by village and activity are available from the dashboard API only.

9.  Booking metrics display status counts, trends and permitted Booking list records.

10. Collaboration metrics display Agency–Provider collaboration frequency within the permitted scope.

11. Dashboard monitoring must not allow HDT or UBND to manipulate Booking lifecycle or profile content.

UC-ADM-01 maps to all F-ADMIN functions.

### **Edge cases**

- No records exist for the selected time period.

- UBND has no Booking activity in its assigned village.

- A selected Agency has no collaboration with the selected Provider.

- Previous-period data does not exist, so a trend percentage cannot be calculated.

- One or more metric sources return no data.

- The selected period has no data.

- An Admin's village assignment changes while the Dashboard is open.

- Booking/account status values change while aggregated metrics are being calculated.

- EARS (2026-11-08, hosted version, issue #93): IF an Admin applies a Custom date range, THEN THE SYSTEM SHALL count records from 00:00 of start_date to the end of end_date in Asia/Ho_Chi_Minh, both days included (FR-004).

### Consistency acceptance examples

| AC ID | Given / When | Expected result |
|---|---|---|
| AC-ADM-SCOPE | UBND request names another village | Backend rejects/forces assigned scope; no cross-village data. |
| AC-ADM-PAIR | One Agency has10 Booked bookings with one Provider | Frequency10, distinct pair count1; these are not Total Bookings substitutes. |

**4. Flows (mandatory)**

**4.1 Usage flow**

```mermaid
graph TD
  A["Admin ADM079"] --> R{"admin_type"}
  R -->|HDT| H["Platform-wide data"]
  R -->|UBND| U["Fixed assigned village"]
  H --> D["Load cards/charts/trend/booking list/top10 pairs"]
  U --> D
  D --> F["Change the period → refresh permitted metrics"]
  F --> D
  A --> M["ADM095 account management"]
```

**4.2 Sequence for the main flow**
```mermaid
sequenceDiagram
    actor Admin
    participant UI as ADM079
    participant API as Backend
    participant DB as Database
    Note over Admin,UI: UC-ADM-01#59; one actor ADMIN, subtype HDT/UBND
    Admin->>UI: Select the time period
    UI->>API: loadDashboardMetrics (F-ADMIN-01..04, 07..10)
    API->>API: Check ADMIN and admin_type#59; force assigned village for UBND
    alt Unauthorized scope or invalid date range
        API-->>UI: Permission/validation error#59; no unauthorized data
    else Permitted scope
        API->>DB: Aggregate account status, profile status, activity, bookings and distinct pairs
        DB-->>API: Scoped metrics, booking trend/list, top10 collaboration pairs
        API-->>UI: Four cards, charts, result tables and the time filter
        Note over UI: No invented drill-down#59; metric tables read-only
    end
```
**5. Functional requirements (mandatory)**

| FR ID | Function List ID | Requirement — system MUST | Actor | Priority |
|---|---|---|---|---|
| FR-001 | F-ADMIN-01 | Load and display main dashboard interface with metric cards, charts, and filters. Layout adapts based on user role: HDT sees the platform-wide view. UBND sees only its own village. Dashboard shows: summary cards (agency count, provider count, booking count), charts (booking status breakdown, collaboration frequency), and the time filter. | System | Must |
| FR-002 | F-ADMIN-02 | Query and aggregate all metrics data based on user role and the selected period. Calls backend APIs to fetch: Agency counts + status breakdown, Provider counts by village + status breakdown, Booking counts by status, Collaboration data (agency-provider pairs). HDT fetches platform-wide data. UBND fetches data for assigned village only (scoped query). | System | Must |
| FR-003 | F-ADMIN-03 | Display summary metric cards at the top of the Dashboard:<br><br>Total Agencies<br>Total Providers<br>Total Bookings<br>Active Collaborations<br><br>Each card shows headline value, optional trend versus the comparable previous period, and a supporting sub-label.<br>Active Collaboration = one unique Agency–Provider pair having at least one Booking currently in On hold or Booked status within the selected reporting scope.<br><br>Comparable previous period = the immediately preceding period with the same number of calendar days as the selected current period. | System | Must |
| FR-004 | F-ADMIN-04 | Apply time period filter to all dashboard metrics. Filter options: Last 7 days, Last 30 days, Custom date range. When filter applied → all metrics recalculate and charts update. Default: Last 30 days.<br>Custom range: start_date and end_date are calendar days in Asia/Ho_Chi_Minh and both are included — from 00:00 of start_date to the end of end_date (issue #93).<br>Maximum range: 31 days, both days included (2026-12-19). If the Admin selects more than 31 days, the filter is not applied, the current data stays, and a red inline message under the date fields says "Chỉ chọn được trong vòng 31 ngày". A longer range given in the URL is cut to its last 31 days. | Admin HDT/UBND | Should |
| FR-007 | F-ADMIN-07 | Provide Agency metrics. The dashboard screen shows the total number of Agencies and how many wait for approval (Total Agencies card). The account-status breakdown (Pending Approval, Approved, Rejected, Disabled) and the Agency activity metrics for the selected reporting period are returned by the dashboard API only and are not shown on the screen (earlier team decision, documented on 2026-12-21, spec-ADM §10 #24). Metrics are read-only. | Admin HDT/UBND | Must |
| FR-008 | F-ADMIN-08 | Provide Provider metrics. The dashboard screen shows the total number of Providers, how many are active and how many wait for approval (Total Providers card). Account status (Active / Disabled) and profile verification (Draft / Pending Verification / Verified / Revision Required) by village, and the activity distribution by craft type, are returned by the dashboard API only and are not shown on the screen (earlier team decision, documented on 2026-12-21, spec-ADM §10 #24). Metrics are read-only. | Admin HDT/UBND | Must |
| FR-009 | F-ADMIN-09 | Display: (1) Booking status breakdown (On hold, Booked, Completed, Cancelled) with counts + percentages as stacked bar/donut chart. (2) Booking count trend line over selected time period (daily/weekly/monthly granularity) as line chart. (3) Booking list table for the selected period with sortable columns (Date, Agency, Provider, Experience, Status, Price). All metrics follow the time period and the data scope of the Admin. HDT platform-wide, UBND own village only.<br><br>Trend granularity is derived automatically from the selected date range:<br>- 1–31 days: Daily<br>- 32–180 days: Weekly<br>- more than 180 days: Monthly. | Admin HDT/UBND | Must |
| FR-010 | F-ADMIN-10 | Display Agency–Provider collaboration frequency as a ranked list of the top 10 collaborating pairs. Each row shows Agency name, Provider name, Booking count and last collaboration date. Collaboration frequency counts Booked and Completed Bookings only; On hold and Cancelled Bookings do not contribute to the collaboration count. The list may be sorted by Frequency or Recency. HDT sees platform-wide collaboration data; UBND sees only collaborations involving Local Providers within its assigned village. | Admin HDT/UBND | Should |

**5.1 Input / Output contract**

| FR ID | Input fields and validation | Required | Output fields | Notes |
|---|---|---|---|---|
| FR-001 | role (Enum[ADMIN]; Required — from session)<br>admin_type (Enum[HDT, UBND]; Required — from session)<br>assigned_village_id (ID; Optional — UBND only) | As specified per field | dashboard_view (UI View; Required — role-specific layout) | Same contract as F-ADMIN-01; optional fields are not required. |
| FR-002 | role (Enum[ADMIN]; Required — from session)<br>admin_type (Enum[HDT, UBND]; Required — from session)<br>assigned_village_id (ID; Optional — UBND only)<br>date_from, date_to (Date; Optional — default last 30 days) | As specified per field | metrics (Object; Required), with:<br>- agency_counts_by_status (Map<Enum, Integer>; Required)<br>- provider_counts_by_village_and_status (Array<Object>; Required)<br>- booking_counts_by_status (Map<Enum, Integer>; Required)<br>- collaboration_pairs (Array<Object>; Required) | Same contract as F-ADMIN-02; optional fields are not required. |
| FR-003 | metrics (Object; Required) | As specified per field | metric_cards (Array<Object>; Required), each with:<br>- label (Enum[Total Agencies, Total Providers, Total Bookings, Active Collaborations]; Required)<br>- value (Integer; Required)<br>- trend_pct (Decimal; Optional — none without a comparable previous period)<br>- trend_direction (Enum[Up, Down, Flat]; Optional)<br>- sub_label (String; Required) | Same contract as F-ADMIN-03; optional fields are not required. |
| FR-004 | period_preset (Enum[Last 7 days, Last 30 days, Custom]; Required — default Last 30 days)<br>start_date (Date; Optional — Custom only)<br>end_date (Date; Optional — Custom only) | As specified per field; start_date to end_date at most 31 days, both days included | filtered_metrics (Object; Required) | Same contract as F-ADMIN-04; optional fields are not required. |
| FR-007 | agency_status_breakdown (Map<Enum[Pending Approval, Approved, Rejected, Disabled], Integer>; Required)<br>activity_data (Array<Object>; Required — an Agency is Active when it performs at least one Request Quote, Chat action, or participates in at least one Booking during the selected reporting period) | As specified per field | status_chart_data (Array<Object{status, count, pct}>; Required)<br><br>activity_distribution (Array<Object>; Required)<br><br>active_agency_count (Integer; Required)<br><br>trend_pct (Decimal; Optional) | Same contract as F-ADMIN-07; optional fields are not required. |
| FR-008 | provider_account_status_by_village (Array<Object{village_id, account_status: Enum[Active, Disabled], count}>; Required)<br>provider_verification_status_by_village (Array<Object{village_id, verification_status: Enum[Draft, Pending Verification, Verified, Revision Required], count}>; Required)<br>activity_data (Array<Object>; Required) | As specified per field | account_status_village_matrix (Array<Object>; Required)<br><br>verification_status_village_matrix (Array<Object>; Required)<br><br>activity_distribution (Array<Object{<br>  craft_type,<br>  activity_type: Enum[Quote Request, Chat, Booking],<br>  count<br>}>; Required)<br><br>active_provider_count (Integer; Required — Provider with at least one Quote Request received, Chat interaction, or Booking during the selected reporting period)<br><br>booking_count (Integer; Required) | Same contract as F-ADMIN-08; optional fields are not required. |
| FR-009 | status_counts (Map<Enum[On hold, Booked, Completed, Cancelled], Integer>; Required)<br>time_series (Array<Object{period_start: Date, count: Integer}>; Required — granularity derived from the selected date range)<br>booking_records (Array<Object>; Required) | As specified per field | status_chart_data (Array<Object{status, count, pct}>; Required)<br>trend_chart_data (Array<Object{period_start, count}>; Required)<br>booking_table (Array<Object{date, agency_name, provider_name, experience_name, status, price}>; Required) | Same contract as F-ADMIN-09; optional fields are not required. |
| FR-010 | collaboration_data (Array<Object{<br>  agency_id,<br>  provider_id,<br>  booking_count<br>}>; Required — booking_count includes Booked and Completed Bookings only; On hold and Cancelled do not count as completed collaboration activity) | As specified per field | top_pairs (Array<Object{<br>  agency_name,<br>  provider_name,<br>  booking_count,<br>  last_date<br>}>; Required — maximum 10 pairs)<br><br>sort_by (Enum[Frequency, Recency]; Required)<br><br>visualization_type (Enum[Ranked List]; Required — MVP) | Same contract as F-ADMIN-10; optional fields are not required. |

**5.2 Business rules**

| **Rule ID** | **Rule**                                                                                                             | **Why it exists**                                                              |
|-------------|----------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------|
| **BR-001**  | HDT Dashboard scope is platform-wide.                                                                                | Reflects HDT's platform administration role.                                   |
| **BR-002**  | UBND Dashboard scope is limited to its assigned village.                                                             | Enforces administrative data scope.                                            |
| **BR-005**  | Dashboard metrics must respect the selected time period and the data scope of the Admin.                                | Keeps cards/charts/lists consistent.                                           |
| **BR-006**  | Dashboard access is monitoring/read-only with respect to profile and Booking lifecycle data.                         | Prevents analytics screens becoming operational-control screens.               |
| **BR-007**  | Booking metrics use the canonical Booking statuses defined by the Booking module.                                    | Maintains cross-module consistency.                                            |
| **BR-008**  | UBND Agency metrics include only Agencies relevant to/interacting with the UBND's assigned village.                  | Maintains local scope.                                                         |
| **BR-009**  | UBND Provider metrics include only Providers in the assigned village.                                                | Maintains local scope.                                                         |
| **BR-010**  | UBND Booking and collaboration metrics include only records associated with its assigned village.                    | Prevents cross-village exposure.                                               |
| **BR-011**  | Trend percentages may be omitted when a valid comparison period does not exist.                                      | Prevents misleading trend values.                                              |
| **BR-012**  | Dashboard metric rows/cards do not imply entity drill-down unless a separate screen/function explicitly supports it. | Prevents introducing F-ADMIN-11/12 functionality that is not in current scope. |
| **BR-013**  | Dashboard does not grant HDT/UBND access to F-SCHED-07 operational Booking Detail.                                   | Separates monitoring from Booking operations.                                  |
| **BR-015**  | An Active Agency is an Agency that performs at least one Request Quote, Chat action, or participates in at least one Booking during the selected reporting period. | Defines activity independently from account status. |
| **BR-016**  | An Active Provider is a Provider that receives at least one Quote Request, participates in a Chat interaction, or has at least one Booking during the selected reporting period. | Defines Provider activity consistently across metrics. |
| **BR-017**  | An Active Collaboration metric-card pair is an Agency–Provider pair with at least one On hold or Booked Booking in the selected reporting scope. | Defines the current active-collaboration card metric. |
| **BR-018**  | Collaboration frequency in F-ADMIN-10 counts Booked and Completed Bookings only. On hold and Cancelled Bookings do not contribute to the collaboration count. | Separates collaboration-frequency history from the Active Collaborations card. |
| **BR-019**  | Booking trend granularity is Daily for 1–31 days, Weekly for 32–180 days, and Monthly for ranges longer than 180 days. | Keeps trend aggregation deterministic. |

**6. Key entities (mandatory)**

| **Entity**                            | **Attributes from Input/Output**                                                  | **Relationships**               |
|---------------------------------------|-----------------------------------------------------------------------------------|---------------------------------|
| **Dashboard View**                    | role, assigned_village_id, layout                                                 | belongs to Admin session        |
| **Dashboard Filter**                  | time period                                   | applied to Dashboard metrics    |
| **Metric Card**                       | label, value, trend_pct, trend_direction, sub_label                               | derived from aggregated metrics |
| **Agency Metric**                     | status, activity distribution, active count, trend                                | aggregates Agency records       |
| **Provider Metric**                   | village, account status, verification status, craft type, capacity, booking count | aggregates Provider records     |
| **Booking Metric**                    | Booking status, count, percentage, time-series values                             | aggregates Booking records      |
| **Booking Monitoring Record**         | date, Agency, Provider, Experience, status, price                                 | belongs to Booking metric list  |
| **Collaboration Pair**                | agency_id, provider_id, booking_count, last_date                                  | links Agency and Provider       |
| **Algorithm-independent Time Series** | period_start, count/value                                                         | supports metric trend charts    |

**7. Screens involved**

| Screen ID | Screen name | Functions in this module |
|---|---|---|
| ADM079 | Admin Dashboard | F-ADMIN-01, F-ADMIN-02, F-ADMIN-03, F-ADMIN-04, F-ADMIN-07, F-ADMIN-08, F-ADMIN-09, F-ADMIN-10 |

**8. Success criteria (mandatory)**

| **SC ID**  | **Criterion**                                                                                 | **How it is measured**                                                                   |
|------------|-----------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------|
| **SC-001** | HDT sees platform-wide metrics while UBND sees only assigned-village data.                    | Compare the same Dashboard using HDT and UBND accounts.                                  |
| **SC-002** | UBND cannot leave its village scope.                                                         | Request data of another village from an UBND account.                                  |
| **SC-004** | Changing the time period updates all applicable Dashboard metrics consistently.               | Compare cards/charts/lists before and after filter change.                               |
| **SC-005** | Booking status counts equal the records shown for the same scope and period.                  | Reconcile summary counts with Booking source data.                                       |
| **SC-007** | UBND never receives Provider/Booking/collaboration records outside its assigned village.      | Test with cross-village data.                                                            |
| **SC-008** | Dashboard actions cannot change Booking lifecycle or profile content.                         | Attempt operational mutations from Dashboard context.                                    |
| **SC-009** | Metrics with no valid previous comparison period do not show fabricated trend values.         | Test a first/empty comparison period.                                                    |
| **SC-010** | Collaboration ranking counts Booked and Completed Bookings only, excludes On hold and Cancelled Bookings, and returns at most the top 10 Agency–Provider pairs for the permitted scope. | Compare ranked collaboration output against known Booking records and scope. |

**9. Assumptions**

- ADM079 is the single main screen for all F-ADMIN-01–04, 07–10 dashboard capabilities.

- HDT and UBND use the same Dashboard screen with role-specific layout and data scope.

- Dashboard metrics are read-only analytics outputs.

- Admin Booking monitoring does not reuse the operational Booking Detail screen F-SCHED-07.

- A missing previous comparison period results in no trend rather than an assumed 0%.

- F-ADMIN-03 references drill-down behavior in older wording, but drill-down/entity-detail functionality is not treated as part of this module because no F-ADMIN-11/12 exists.

- The current Admin sequence includes period updates and all metric outputs.

- The current Usage Flow is broader than this module and includes Account Management/Profile/Booking monitoring steps belonging partly to other modules.

- ADM095, ADM117, ADM118, VER146 and VER119 are included as related screens in the Admin journey, but their account-management and verification business logic remains owned by Authentication / Profile Management rather than F-ADMIN-01 .. F-ADMIN-04, F-ADMIN-07 .. F-ADMIN-10.

## Clarifications

- 2026-11-04 #22: An Agency is relevant to a UBND village when it has a Booking, Quote Request or Chat with a Provider in that village.

**10. Open questions**

| **\#** | **Question**                                                                                                                                                                   | **Blocking?** | **Owner**  | **Status** | **Answer/Question**                                                                                                                                         |
|--------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|---------------|------------|------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------|
| 1 | What exactly defines an **Active Agency** in F-ADMIN-03/F-ADMIN-07? | No | BA | Closed | An Agency that performs at least one Request Quote, Chat action, or participates in at least one Booking during the selected reporting period. |
| 2 | F-ADMIN-07 uses Agency statuses Pending, Approved, Active, Disabled, but Authentication uses Pending Approval, Approved, Rejected, Disabled. Which status set is canonical? | No | BA | Closed | The Authentication set is canonical: Pending Approval, Approved, Rejected, Disabled. |
| 3 | Should Rejected Agencies appear in Agency metrics? | No | BA | Closed | Rejected remains part of the canonical account-status breakdown. No separate exclusion from activity metrics is defined by the current Function List. |
| 4 | Does “Active Agency” mean account status or recent Booking/interaction activity? | No | BA | Closed | It refers to recent interaction activity (Bookings/Chats), not just the account status. |
| 5 | Provider metrics mention verified vs unverified, while Profile Management uses Pending Verification / Verified / Revision Required. Which categories should Dashboard display? | No | BA | Closed | Use the Profile Management set: Draft, Pending Verification, Verified, and Revision Required. |
| 6 | How should Provider capacity be grouped in activity distribution? | No | BA | Closed | Superseded / not used in the current Function List. Provider activity distribution is reported by craft_type and activity_type [Quote Request, Chat, Booking]. |
| 9 | For Booking trend charts, is daily/weekly/monthly granularity user-selected or derived automatically from date range? | No | UI/UX / BA | Closed | Derived automatically: 1–31 days = Daily; 32–180 days = Weekly; more than 180 days = Monthly. |
| 10 | Which Booking statuses count as an Agency–Provider **collaboration** in F-ADMIN-10? | No | BA | Closed | Booked and Completed. On hold and Cancelled do not count toward F-ADMIN-10 collaboration frequency. |
| 11 | Is a Quote/Chat without a Booking considered a collaboration? | No | BA | Closed | No. Only actual Bookings count as a collaboration for these metrics. |
| 12 | Should F-ADMIN-10 show top 10, top 20, or a configurable number of pairs? | No | UI/UX | Closed | Top 10 pairs. |
| 13 | Which visualization is used for Collaboration Metrics in MVP: heatmap, network graph or ranked list? | No | UI/UX | Closed | Ranked list (simplest and most effective for MVP). |
| 14 | F-ADMIN-03 and F-ADMIN-07 mention clickable/drill-down rows while entity drill-down is outside current F-ADMIN scope. Should clickability be removed? | No | BA / UI | Closed | Yes, remove clickability. Entity drill-down is out of scope for the MVP dashboard. |
| 15 | Does F-ADMIN-09 Booking list open a read-only monitoring summary, remain non-clickable, or link to another existing screen? | No | BA / UI | Closed | Remain non-clickable. It acts strictly as a read-only monitoring summary list. |
| 16 | What exactly qualifies as “account activity” mentioned in ADM079 Screen Overview? | No | BA | Closed | Logins, profile updates, and booking/chat initiations. |
| 17 | F-ADMIN-02 defaults to Last 30 days. Are all-time counts in F-ADMIN-03 exempt from that filter, or should every card respect the period? | No | BA | Closed | Every card must respect the selected time period filter to ensure data consistency across the dashboard. |
| 18 | How is “Active Collaborations” on the metric card defined? | No | BA | Closed | The number of unique Agency–Provider pairs that have at least one On hold or Booked Booking in the selected reporting scope. |
| 19 | Should Provider activity count Chat interactions, Bookings, or both? F-ADMIN-08 mentions both. | No | BA | Closed | Quote Request, Chat and Booking are separate Provider activity types. A Provider is Active when at least one of these activities occurs during the selected reporting period. |
| 20 | Should the Module 6 Sequence Diagram be expanded to include the time filter and F-ADMIN-07–10 metric retrieval? | No | BA | Closed | Yes. Current sequence includes period requests, metrics, booking trend/list and top10 pairs. |
| 22 | BR-008 limits UBND Agency metrics to Agencies "relevant to/interacting with" the assigned village. Which interactions count? | No | BA | **Closed** | An Agency is relevant to the village when it has at least one Booking, Quote Request or Chat with a Provider in that village (the same activity types as BR-015). A Quote Request is linked to the Provider of its Experience. Decided by Vũ Khánh Linh (linhkhanh-vu), 2026-11-04. |
| 23 | The live overview (`/admin`) differs from FR-003, FR-009, FR-010 and ADM079: it shows monthly bookings, a chat-to-completion funnel, the five workshops and the five agencies with most bookings, and the confirmed bookings of the month. It has no booking table, no status chart and no top-10 pair list. `GET /api/adm/dashboard` still returns those. Change the spec to the live screen, or add them to the screen? | Yes (F-ADMIN-03, F-ADMIN-09, F-ADMIN-10) | BA / UI/UX | **Closed** | Found on 2026-12-20. Decided by jade, 2026-12-21: the screen follows the specification. `/admin` shows the four cards with the change from the previous period, then three tabs: charts (daily bookings, statuses, funnel), the top 10 pairs, and the booking table. The two lists of five are removed. |
| 24 | FR-007, FR-008 and ADM079 elements 9 and 10 (status breakdown and activity of Agencies and Providers) are returned by `GET /api/adm/dashboard`, but `/admin` shows only the totals, the active workshops and the profiles waiting for approval. Add them to the screen, or leave them in the API only? | Yes (F-ADMIN-07, F-ADMIN-08) | BA / UI/UX | **Closed** | Team decision made earlier (the panels left the web on 2026-11-22, #268), documented on 2026-12-21: they stay in the API and are not shown on the screen. FR-007, FR-008 and ADM079 changed; see [ADR 0005](../../adr/0005-agency-provider-breakdown-api-only.md). |

**11. Traceability to DBIZ2**

| **Spec section**               | **DBIZ2 source**           | **Location**                                                                                                                                                   |
|--------------------------------|----------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------|
| **1. Purpose**                 | Schematic design 1.1 / 1.2 | **sheet Schematic1, sections 1.1 System Objectives and 1.2 System Main Functions – Admin Dashboard**                                                            |
| **4.1 Usage flow**             | Usage Flow figure          | **sheet Schematic2, Admin flow: “View Admin Dashboard” → “Role == HDT?” → Admin actions → “View all Profiles (Read-only Mode)” → “View all Booking Statuses”** |
| **4.2 Sequence**               | Sequence Diagram figure    | **sheet Schematic2, Module 6: Admin Dashboard – UC-ADM-01 View Dashboard**                                                                                     |
| **5. Functional requirements** | Function List              | **sheet FL&Cost1, F-ADMIN-01 .. F-ADMIN-04, F-ADMIN-07 .. F-ADMIN-10**                                                                                                                   |
| **7. Screens**                 | Screen List                | sheet ST, ADM095, ADM117, ADM118, VER146, VER119, ADM079                                                                                                       |
