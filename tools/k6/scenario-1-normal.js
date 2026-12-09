// Scenario 1 - normal load: 5 guests browse /explore and an experience page.
// Run: k6 run tools/k6/scenario-1-normal.js   (BASE_URL defaults to http://localhost:3000)
import { check, sleep } from 'k6'
import { browseAsGuest } from './lib/common.js'

export const options = {
  scenarios: { guests: { executor: 'constant-vus', vus: 5, duration: '60s', exec: 'guest' } },
  thresholds: { 'http_req_duration{page:explore}': ['p(95)<300'], http_req_failed: ['rate<0.01'] },
}

export function guest() {
  for (const response of browseAsGuest()) check(response, { 'status 200': r => r.status === 200 })
  sleep(1)
}
