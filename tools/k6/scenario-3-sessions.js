// Scenario 3 - sessions table size (Scene 3 of the video): the same guest + logged-in traffic with 12, 10 000 and 50 000
// rows in `sessions`. Load the rows first with `node tools/k6/seed-sessions.mjs <N>` (local database only), then run:
//   k6 run -e ROWS=12 tools/k6/scenario-3-sessions.js   (and again for 10000, 50000)
// Compare the printed p95 of the three runs: it must not grow more than 2x. (Fixed since #307: lookup by token_hash.)
// Needs K6_LOGIN_EMAILS and K6_LOGIN_PASSWORD. Each iteration logs in once, then reads pages WITH the session cookie.
import http from 'k6/http'
import { check, sleep } from 'k6'
import { BASE_URL, EXPERIENCE_ID, loginAccounts } from './lib/common.js'

const accounts = loginAccounts()
export const options = {
  scenarios: { sessions: { executor: 'constant-vus', vus: 5, duration: '45s' } },
  thresholds: { 'http_req_duration{page:authed}': ['p(95)<500'], http_req_failed: ['rate<0.01'] },
}

export function setup() {
  const jar = {}
  accounts.emails.slice(0, 5).forEach((email, index) => {
    const response = http.post(`${BASE_URL}/api/auth/login`, JSON.stringify({ email, password: accounts.password }), { headers: { 'Content-Type': 'application/json' } })
    const cookie = response.cookies.hab_session && response.cookies.hab_session[0]
    if (cookie) jar[index] = cookie.value
  })
  return jar
}

export default function (jar) {
  const token = jar[(__VU - 1) % Object.keys(jar).length]
  const headers = { Cookie: `hab_session=${token}` }
  for (const path of ['/explore', `/explore/experiences/${EXPERIENCE_ID}`, '/api/auth/session']) {
    check(http.get(`${BASE_URL}${path}`, { headers, tags: { page: 'authed' } }), { 'status 200': r => r.status === 200 })
  }
  sleep(0.3)
}

export function handleSummary(data) {
  const p95 = data.metrics['http_req_duration{page:authed}'].values['p(95)']
  return { stdout: `\nsessions rows=${__ENV.ROWS || '?'}  authed-page p95 = ${p95.toFixed(1)} ms\n` }
}
