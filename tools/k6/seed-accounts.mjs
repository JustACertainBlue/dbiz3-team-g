// Gives N seed Tour_Agency accounts of a LOCAL throw-away database the password in K6_LOGIN_PASSWORD (bcrypt cost 12,
// like real accounts) so the k6 scenarios can log in. The password is read from the environment and never printed or stored.
// Usage:  export K6_LOGIN_PASSWORD="$(openssl rand -base64 18)"
//         HAB_LOCAL_PG_URL=postgresql://<you>@localhost:5432/hab_tmp_m2 node tools/k6/seed-accounts.mjs 10
// It prints the synthetic e-mail addresses as an `export K6_LOGIN_EMAILS=...` line (addresses are not secret).
import bcrypt from 'bcryptjs'
import pg from 'pg'

const url = process.env.HAB_LOCAL_PG_URL, password = process.env.K6_LOGIN_PASSWORD
const count = Number(process.argv.find(arg => /^\d+$/.test(arg)) ?? 10)
if (!url || !password) { console.error('Set HAB_LOCAL_PG_URL and K6_LOGIN_PASSWORD.'); process.exit(1) }
const target = new URL(url)
if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(target.hostname)) { console.error(`Refusing: host ${target.hostname} is not local.`); process.exit(1) }
const database = decodeURIComponent(target.pathname.slice(1))
if (!/^hab_[a-z0-9_]*(egress|scratch|tmp)[a-z0-9_]*$/.test(database)) { console.error('Refusing: the database must be a throw-away one (hab_*tmp*, hab_*scratch*, hab_*egress*).'); process.exit(1) }

const client = new pg.Client({ connectionString: url })
await client.connect()
try {
  const hash = await bcrypt.hash(password, 12)
  const rows = (await client.query(`SELECT u.user_id, u.email FROM user_accounts u JOIN agency_profiles a ON a.user_id = u.user_id
    WHERE u.role_code = 'Tour_Agency' AND u.account_status IN ('Active','Approved') ORDER BY u.email LIMIT $1`, [count])).rows
  if (!rows.length) throw new Error('No active Tour_Agency account found.')
  await client.query(`UPDATE user_accounts SET password_hash = $1, must_change_password = false WHERE user_id = ANY($2::uuid[])`, [hash, rows.map(row => row.user_id)])
  console.error(`Set the K6_LOGIN_PASSWORD password on ${rows.length} accounts of ${database}.`)
  console.log(`export K6_LOGIN_EMAILS="${rows.map(row => row.email).join(',')}"`)
} finally { await client.end() }
