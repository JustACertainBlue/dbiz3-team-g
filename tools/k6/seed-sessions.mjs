// Fills `sessions` with N synthetic rows in a LOCAL throw-away database so scenario 3 can show the lookup cost.
// Usage:  HAB_LOCAL_PG_URL=postgresql://<you>@localhost:5432/hab_tmp_m2 node tools/k6/seed-sessions.mjs 50000
//         add --clear to delete the rows this script added (they carry the token_hash prefix "k6seed-").
// Refuses any host other than localhost / 127.0.0.1 / ::1 and any database name that is not hab_*tmp*, *scratch* or *egress*.
import pg from 'pg'

const url = process.env.HAB_LOCAL_PG_URL
const count = Number(process.argv.find(arg => /^\d+$/.test(arg)) ?? 0)
const clear = process.argv.includes('--clear')
if (!url) { console.error('Set HAB_LOCAL_PG_URL (localhost only).'); process.exit(1) }
const target = new URL(url)
if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(target.hostname)) { console.error(`Refusing: host ${target.hostname} is not local.`); process.exit(1) }
const database = decodeURIComponent(target.pathname.slice(1))
if (!/^hab_[a-z0-9_]*(egress|scratch|tmp)[a-z0-9_]*$/.test(database)) { console.error('Refusing: the database must be a throw-away one (hab_*tmp*, hab_*scratch*, hab_*egress*).'); process.exit(1) }
if (!clear && !(count > 0)) { console.error('Give the number of rows, e.g. 50000.'); process.exit(1) }

const client = new pg.Client({ connectionString: url })
await client.connect()
try {
  const name = (await client.query('SELECT current_database() AS name')).rows[0].name
  if (name !== database) throw new Error('Database name mismatch')
  if (clear) {
    const done = await client.query(`DELETE FROM sessions WHERE token_hash LIKE 'k6seed-%'`)
    console.log(`Deleted ${done.rowCount} synthetic session rows from ${database}.`)
  } else {
    const user = (await client.query(`SELECT user_id FROM user_accounts WHERE role_code = 'Tour_Agency' ORDER BY user_id LIMIT 1`)).rows[0]
    if (!user) throw new Error('No Tour_Agency account in this database (load the seed first).')
    // Half expired, half revoked-or-live: the shape a long-running server accumulates. All rows are synthetic.
    await client.query(`INSERT INTO sessions (session_id, user_id, role_context, token_hash, expires_at, revoked_at, created_at)
      SELECT gen_random_uuid(), $1, 'Tour_Agency', 'k6seed-' || g,
             now() - interval '1 day' + (g % 3) * interval '1 hour', CASE WHEN g % 2 = 0 THEN now() - interval '2 days' END, now() - interval '3 days'
      FROM generate_series(1, $2::int) AS g`, [user.user_id, count])
    const total = (await client.query('SELECT count(*)::int AS n FROM sessions')).rows[0].n
    console.log(`Added ${count} synthetic session rows to ${database}; sessions now has ${total} rows.`)
  }
} finally { await client.end() }
