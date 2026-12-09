# k6 load scenarios (local only)

These scripts reproduce the three load checks from the 25/11 review video against a **local copy** of the app. They stop
at once if `BASE_URL` contains `onrender.com` or `supabase`. Never point them at the Render web service or at Supabase.
Everything here is synthetic data on a throw-away local database.

## Install and prerequisites

```bash
brew install k6
```

You need a local copy running as in production: `npm run build && npm run start` (Node 22+), against a throw-away
PostgreSQL database (Postgres.app, database `hab_tmp_*`, migrations applied, seed loaded) through the local TLS proxy and
a `hab_app.*` login role, as in the earlier build-log entries (the app refuses unencrypted database connections).

## Test accounts (the password never goes into a file)

```bash
export K6_LOGIN_PASSWORD="$(openssl rand -base64 18)"
HAB_LOCAL_PG_URL=postgresql://<you>@localhost:5432/hab_tmp_m2 node tools/k6/seed-accounts.mjs 10   # prints an export line
export K6_LOGIN_EMAILS="..."   # paste the line it printed (synthetic addresses, not secrets)
```

`seed-accounts.mjs` refuses any host except localhost / 127.0.0.1 / ::1 and any database not named `hab_*tmp*`,
`hab_*scratch*` or `hab_*egress*`.

## Order of the runs

| # | Command | What it shows | Pass line |
|---|---|---|---|
| 1 | `k6 run tools/k6/scenario-1-normal.js` | 5 guests, `/explore` and an experience page | guest p95 < 300 ms |
| 2 | `k6 run tools/k6/scenario-2-login-rush.js` | + 10 users logging in repeatedly (correct password) | guest p95 < 300 ms; login 200 or 503, never 401 |
| 3 | `k6 run -e ROWS=12 tools/k6/scenario-3-sessions.js`; then `node tools/k6/seed-sessions.mjs 10000` and `k6 run -e ROWS=10000 ...`; then `node tools/k6/seed-sessions.mjs --clear`, `node tools/k6/seed-sessions.mjs 50000` and `k6 run -e ROWS=50000 ...` | `sessions` table size about 12 / 10 000 / 50 000 | p95 of the 50 000 run not above 2x the first run |
| 4 | `k6 run tools/k6/scenario-4-db-down.js` | stop Postgres.app after ~30 s, start it again after ~30 s more | `/livez` 200 throughout; `/readyz` 503 while down, 200 after (needs the M1 observability endpoints) |

For scenario 3 run the small case first, with no synthetic rows (`--clear` removes only the rows this script added). The
first run after a build is slower (cold caches): repeat a run before comparing.

## Where to read the results

- k6 prints `http_req_duration` with p(95) per tag at the end of each run (`{page:explore}`, `{page:experience}`, `{page:login}`).
- Event-loop lag of the app: `/api/metrics` (`nodejs_eventloop_lag_p99_seconds` once M1 is merged) or the local
  Grafana dashboard if you run Prometheus + Grafana. Without M1: `node --cpu-prof` or the `perf_hooks` test
  `tests/unit/password-event-loop.test.ts`.

## Before / after table (fill in, one local machine, same data)

| Scenario | Metric | Before M2 (`origin/main`) | After M2 |
|---|---|---|---|
| 1 normal | guest `/explore` p95 | | |
| 2 login rush | guest `/explore` p95 | | |
| 2 login rush | event-loop lag p99 | | |
| 3 sessions 12 rows | authed p95 | | |
| 3 sessions 10 000 rows | authed p95 | | |
| 3 sessions 50 000 rows | authed p95 | | |
| 4 DB down | `/readyz` while down | n/a | |

Note: Render free has about 0.1 CPU. Moving bcrypt to a worker keeps the *other* pages responsive during a login burst,
but it does not make a single login faster there; compare numbers from the local machine only.
