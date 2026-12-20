# Observability files (Grafana Cloud)

The app exposes Prometheus metrics at `GET /api/metrics` (Bearer `METRICS_TOKEN`; 404 while the token is unset). Grafana Cloud scrapes it every 60 s (Metrics Endpoint integration). Nothing here calls the Grafana API.

| File | Use |
|---|---|
| `grafana-dashboard.json` | Dashboard "Hanoi Artisan Bridge – Golden Signals" (15 panels: 11 and 12 are the SLO and the error budget left over 30 days; 13 to 15 are database reads by table and the 30-day egress projection, egress round 4). Grafana: Dashboards > New > Import > upload the file, pick your Prometheus data source for `DS_PROMETHEUS`. |
| `alert-rules.yaml` | Prometheus-format alert rules (8 alerts, `severity` page or ticket). Grafana: Alerting > Alert rules > Import (or paste into a Mimir ruler); if the import is not offered, create them by hand (section below). `AppDown` uses `scrape_job="hanoi-artisan-bridge"`: Grafana's own `job` label is `integrations/metrics_endpoint/<id>-metrics-endpoint-hanoi-artisan-bridge`. |
| `gen-route-templates.mjs` | Regenerates `src/lib/observability/route-templates.ts` after a page or API route is added or removed (a test fails until you do). |

## Metrics

| Name | Type | Labels |
|---|---|---|
| `http_requests_total` | counter | `method`, `route`, `status` |
| `http_request_duration_seconds` | histogram (0.025 … 10 s) | `method`, `route` |
| `db_pool_connections` | gauge | `state` = `total`, `idle`, `waiting` (read from the pool object, no query) |
| `hab_hold_expiry_runs_total` | counter | `result` = `ok`, `error` |
| `hab_hold_expiry_expired_total` | counter | none |
| `hab_hold_expiry_last_success_timestamp_seconds` | gauge | none; absent until the first success |
| `hab_db_up` | gauge | none; 1/0 from the last scanner tick or `/readyz`; absent until the first signal |
| `db_rows_read_total` | counter | `table` (persisted table name), `op` = `all`, `where`, `select`, `project`, `find_by`, `aggregate`, `hold`, `list`, `scoped_tx`, `legacy_tx`, `legacy_write` |
| `db_read_bytes_estimate_total` | counter | `table`; per returned cell 4 bytes + the UTF-8 bytes of the value as text (dates 24, json as JSON text). Column names are not counted (PostgreSQL sends them once per query). Counted in `AsyncPostgresStore.read()`, one pass over the cells |
| `nodejs_*`, `process_*` | default Node metrics, including `nodejs_eventloop_lag_*` | |

## Why there is no id label

Every distinct label value is a time series, and the free plan is limited. `route` is therefore the route template (`/api/iac/chats/:id/messages`), taken from a fixed list of pages and API routes; any other path is `other`, build assets are `static`. At most 150 (method, route) pairs are kept, the rest fall into `other`; methods other than GET, POST, PUT, PATCH, DELETE are `other`. No label ever holds a user id, e-mail, query string or full URL. Estimated size: about 800 to 1,000 series in use, about 1,800 as a theoretical ceiling.

## Logs

One JSON line per event on stdout/stderr: `timestamp` (UTC, ends in `Z`), `level`, `service`, `env`, `version`, `message`, `request_id`, extra fields, `error {type, message, stack}`. Secrets, cookies, chat text, file content, e-mail and phone numbers are removed (`src/lib/log/redact.ts`). Every response carries `X-Request-Id`; a client id is kept only if it is at most 64 characters of `[A-Za-z0-9_-]` (or a valid W3C `traceparent`). `LOG_LEVEL` sets the minimum level (default INFO).

## Endpoints

- `GET /livez`: 200 `{"status":"pass"}`; no database. Point Render's health check here.
- `GET /readyz`: `SELECT 1` with a 2 s timeout, cached 30 s; 200 or 503 `{"status":"fail","checks":{...}}`.
- `GET /api/metrics`: Prometheus text; 401 without a valid Bearer token, 404 without `METRICS_TOKEN`.

## Creating the rules by hand (Grafana-managed alerting)

Used on the team's Grafana Cloud Free stack (08/12), where the YAML import was not used. Runbook per alert: `docs/build/van-hanh-giam-sat.md`.

1. Alerting > Alert rules > New alert rule, one per entry of `alert-rules.yaml`. Query A = the `expr` exactly as written (comparison included), data source = the stack's Prometheus. Set the rule condition so that it fires when A returns a series (for example a Threshold expression "A is above 0", or a Reduce + Threshold on the comparison's result).
2. Folder `Hanoi Artisan Bridge`, evaluation group `hab`, interval `1m`, pending period = the rule's `for`.
3. Label `severity` = `page` or `ticket` (as in the YAML).
4. Contact point: choose it **directly in the rule** ("Select contact point"); the rules do not go through a notification policy.
5. Keep firing for = None.
6. Error state handling: Alerting for all rules. No data handling: **Alerting for `AppDown`** (a dead app has no `up` series worth reading), **Normal for the others**.
7. Annotations: copy `summary` and `runbook_url` from the YAML.

Six rules were created this way on 08/12. `HoldExpiryStalledAbsent` (the seventh) is added by hand later: it uses `absent(...)`, so its no-data handling should be Normal and its query returns 1 only when the series is missing.

## Email goes only to organization members

Grafana Cloud sends alert e-mail only to users who are members of the Grafana organization (otherwise: "not members of this organization"). The Free plan allows at most 3 users: invite teammates with the **Viewer** role, and put their addresses in the contact point.
