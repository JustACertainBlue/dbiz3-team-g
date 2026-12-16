// Prints the parts of SNAPSHOT_DATABASE_URL that are safe to share (never the password itself).
import nextEnv from '@next/env'
nextEnv.loadEnvConfig(process.cwd(), false, { info() {}, error() {} })
const raw = process.env.SNAPSHOT_DATABASE_URL
if (!raw) { console.log('SNAPSHOT_DATABASE_URL is not set'); process.exit(1) }
let url
try { url = new URL(raw) } catch { console.log('Not a valid URI (check for unencoded @ # / ? in the password)'); process.exit(1) }
const password = (() => { try { return decodeURIComponent(url.password) } catch { return null } })()
console.log({
  user: decodeURIComponent(url.username),
  host: url.hostname,
  port: url.port || '5432',
  database: url.pathname.slice(1),
  password_length: password === null ? 'bad %-encoding' : password.length,
  password_has_placeholder_brackets: password ? /^\[.*\]$/.test(password) : false,
  extra_at_signs_in_uri: (raw.match(/@/g) || []).length - 1,
})
