// Scenario 4 - database down (Scene 4 of the video): light constant load; the script prints what /livez, /readyz and a
// page answer every few seconds. While it runs: stop Postgres.app for ~30 s, then start it again.
//   Expected (needs the M1 observability endpoints): /livez stays 200, /readyz turns 503 while the database is down and
//   returns to 200 after it is back. Pages and APIs that need the database answer 5xx during the outage.
import http from 'k6/http'
import { sleep } from 'k6'
import { BASE_URL, EXPERIENCE_ID } from './lib/common.js'

export const options = { scenarios: { light: { executor: 'constant-vus', vus: 2, duration: '120s' } } }
const started = Date.now()

export default function () {
  const stamp = `${Math.round((Date.now() - started) / 1000)}s`.padStart(5)
  const live = http.get(`${BASE_URL}/livez`, { tags: { probe: 'livez' } })
  const ready = http.get(`${BASE_URL}/readyz`, { tags: { probe: 'readyz' } })
  const page = http.get(`${BASE_URL}/explore/experiences/${EXPERIENCE_ID}`, { tags: { probe: 'page' } })
  const api = http.get(`${BASE_URL}/api/explore/session`, { tags: { probe: 'api' } })
  if (__VU === 1) console.log(`${stamp}  livez=${live.status}  readyz=${ready.status}  page=${page.status}  api=${api.status}`)
  sleep(2)
}
