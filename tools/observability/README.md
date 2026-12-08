# Observability files (Grafana Cloud)

The app exposes Prometheus metrics at `GET /api/metrics` (Bearer `METRICS_TOKEN`; 404 while the token is unset). Grafana Cloud scrapes it every 60 s (Metrics Endpoint integration). Nothing here calls the Grafana API.

| File | Use |
|---|---|
| `grafana-dashboard.json` | Dashboard "Hanoi Artisan Bridge – Golden Signals". Grafana: Dashboards > New > Import > upload the file, pick your Prometheus data source for `DS_PROMETHEUS`. |
| `alert-rules.yaml` | Prometheus-format alert rules (6 alerts, `severity` page or ticket). Grafana: Alerting > Alert rules > Import (or paste into a Mimir ruler). Change `job="hanoi-artisan-bridge"` in `AppDown` to the job name of your scrape. |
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
| `nodejs_*`, `process_*` | default Node metrics, including `nodejs_eventloop_lag_*` | |

## Why there is no id label

Every distinct label value is a time series, and the free plan is limited. `route` is therefore the route template (`/api/iac/chats/:id/messages`), taken from a fixed list of pages and API routes; any other path is `other`, build assets are `static`. At most 150 (method, route) pairs are kept, the rest fall into `other`; methods other than GET, POST, PUT, PATCH, DELETE are `other`. No label ever holds a user id, e-mail, query string or full URL. Estimated size: about 800 to 1,000 series in use, about 1,800 as a theoretical ceiling.

## Logs

One JSON line per event on stdout/stderr: `timestamp` (UTC, ends in `Z`), `level`, `service`, `env`, `version`, `message`, `request_id`, extra fields, `error {type, message, stack}`. Secrets, cookies, chat text, file content, e-mail and phone numbers are removed (`src/lib/log/redact.ts`). Every response carries `X-Request-Id`; a client id is kept only if it is at most 64 characters of `[A-Za-z0-9_-]` (or a valid W3C `traceparent`). `LOG_LEVEL` sets the minimum level (default INFO).

## Endpoints

- `GET /livez`: 200 `{"status":"pass"}`; no database. Point Render's health check here.
- `GET /readyz`: `SELECT 1` with a 2 s timeout, cached 30 s; 200 or 503 `{"status":"fail","checks":{...}}`.
- `GET /api/metrics`: Prometheus text; 401 without a valid Bearer token, 404 without `METRICS_TOKEN`.
