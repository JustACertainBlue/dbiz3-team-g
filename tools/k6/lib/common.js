// Shared by every scenario. Local use only: a BASE_URL that points at Render or Supabase stops the run.
import http from 'k6/http'

export const BASE_URL = (__ENV.BASE_URL || 'http://localhost:3000').replace(/\/+$/, '')
if (/onrender\.com|supabase/i.test(BASE_URL)) {
  throw new Error('Refusing to run: BASE_URL points at Render or Supabase. These scenarios are for a local copy only (http://localhost:3000).')
}
// Seed experience (synthetic data, see data/seed): any Verified/Published experience id works.
export const EXPERIENCE_ID = __ENV.EXPERIENCE_ID || 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'

export function browseAsGuest() {
  const list = http.get(`${BASE_URL}/explore`, { tags: { page: 'explore' } })
  const detail = http.get(`${BASE_URL}/explore/experiences/${EXPERIENCE_ID}`, { tags: { page: 'experience' } })
  return [list, detail]
}

/** Login accounts come from the environment only: K6_LOGIN_EMAILS (comma separated) and K6_LOGIN_PASSWORD. Nothing is stored in a file. */
export function loginAccounts() {
  const emails = (__ENV.K6_LOGIN_EMAILS || '').split(',').map(value => value.trim()).filter(Boolean)
  if (!emails.length || !__ENV.K6_LOGIN_PASSWORD) {
    throw new Error('Set K6_LOGIN_EMAILS and K6_LOGIN_PASSWORD (see tools/k6/README.md, step "Test accounts").')
  }
  return { emails, password: __ENV.K6_LOGIN_PASSWORD }
}
