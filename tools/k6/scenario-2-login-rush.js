// Scenario 2 - login rush (Scene 2 of the 25/11 video): 5 guests keep browsing while 10 virtual users log in again and again.
// Before M2 (bcryptjs on the main thread) the guest p95 went from ~28 ms to ~2.8 s. Threshold: guest pages p95 < 300 ms.
// Needs K6_LOGIN_EMAILS and K6_LOGIN_PASSWORD (local test accounts, see README). Correct passwords only.
import http from 'k6/http'
import { check, sleep } from 'k6'
import { BASE_URL, browseAsGuest, loginAccounts } from './lib/common.js'

const accounts = loginAccounts()
export const options = {
  scenarios: {
    guests: { executor: 'constant-vus', vus: 5, duration: '60s', exec: 'guest' },
    logins: { executor: 'constant-vus', vus: 10, duration: '60s', exec: 'login' },
  },
  thresholds: {
    'http_req_duration{page:explore}': ['p(95)<300'],
    'http_req_duration{page:experience}': ['p(95)<300'],
    'http_req_failed{scenario:guests}': ['rate<0.01'],
  },
}

export function guest() {
  for (const response of browseAsGuest()) check(response, { 'status 200': r => r.status === 200 })
  sleep(0.5)
}

export function login() {
  const email = accounts.emails[(__VU - 1) % accounts.emails.length]
  const response = http.post(`${BASE_URL}/api/auth/login`, JSON.stringify({ email, password: accounts.password }),
    { headers: { 'Content-Type': 'application/json' }, tags: { page: 'login' } })
  // 200 = logged in. 503 = workers busy (honest "try later"); never 401 for a correct password.
  check(response, { 'login 200 or 503, not 401': r => r.status === 200 || r.status === 503 })
}
