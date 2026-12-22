// The account flows with a real provider configured (HTTP calls faked): what is sent, and what stays when sending fails.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { withApplicationStore, fixtures, type ApplicationStore } from '@/lib/db/application-store'
import { demoRepository } from '@/lib/demo/json-repository'
import { demoSessionContextFor } from '@/lib/auth/session'
import { createManagedAccount, requestPasswordReset, resetManagedPassword, resetPassword } from '@/lib/auth/lifecycle'
import { registrationDelivery } from '@/lib/auth/registration-delivery'
import { resendRegistrationOtp, submitRegistration, verifyRegistration } from '@/lib/auth/registration-service'
import { reviewAgency } from '@/lib/auth/agency-review'
import { POST as forgot } from '@/app/api/auth/forgot-password/route'

const repo = () => demoRepository()
// The fixture store has no rollback across an atomic unit; PostgreSQL has. This copy restores the tables like a ROLLBACK.
const TABLES = ['user_accounts', 'villages', 'ubnd_village_assignments', 'agency_registration_requests', 'registration_submission_versions', 'registration_otp_challenges', 'registration_documents', 'stored_files', 'registration_resubmission_tokens', 'provider_profiles', 'provider_profile_versions', 'sessions', 'audit_logs']
let depth = 0
const transactional: ApplicationStore = { ...fixtures, atomic: async (keys, work) => {
  const before = depth === 0 ? repo().snapshot(TABLES) : undefined
  depth++
  try { return await fixtures.atomic(keys, work) }
  catch (error) { if (before) repo().transaction(tables => { for (const name of TABLES) tables[name] = before[name] }); throw error }
  finally { depth-- }
} }
const run = <T>(work: () => Promise<T>) => withApplicationStore(transactional, work)

type Sent = { to: string; subject: string; text: string }
let sent: Sent[] = [], failing = false
const input = { full_name: 'Applicant', email: 'real@mail.example.net', password: 'Secure123!', confirm_password: 'Secure123!', company_name: 'Synthetic Travel', company_type: 'Travel Agency', tax_id: '9998887771', location: { street: 'Street', ward: 'Ward', district: 'District', city_province: 'Hanoi' }, contact_information: { contact_person_name: 'Applicant', phone_number: '0912345678' }, team_size: 2, tour_types: ['Cultural/Heritage'], registration_documents: [{}] }
const files = () => [{ file_id: 'real-file', storage_key: 'private', file_name: 'a.pdf' }]
const code = () => /\b\d{6}\b/.exec(sent.at(-1)!.text)![0]
const submit = () => run(() => submitRegistration(input, files(), registrationDelivery()))
async function pending() { const { registration_request_id: id } = await submit(); await run(() => verifyRegistration(id, code())); return id }

beforeEach(() => {
  repo().reset(); sent = []; failing = false; depth = 0
  for (const [name, value] of Object.entries({ HAB_EMAIL_MODE: 'brevo', BREVO_API_KEY: 'k', HAB_EMAIL_FROM: 'no-reply@hab.example.net', HAB_PUBLIC_URL: 'https://hab.example.net' })) vi.stubEnv(name, value)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    if (failing) return new Response('{}', { status: 500 })
    const body = JSON.parse(String(init.body)); sent.push({ to: body.to[0].email, subject: body.subject, text: body.textContent }); return new Response('{}', { status: 201 })
  }))
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('registration', () => {
  it('sends the OTP to the applicant, and the code opens the account', async () => {
    await pending()
    expect(sent[0].to).toBe(input.email)
    expect(repo().find('user_accounts', row => row.email === input.email)?.account_status).toBe('Pending Approval')
  }, 15000)
  it('keeps nothing when sending fails, so the applicant can try again with the same email', async () => {
    failing = true
    await expect(submit()).rejects.toMatchObject({ status: 502, message: expect.stringMatching(/Chưa gửi được email/) })
    expect(repo().find('agency_registration_requests', row => row.email === input.email)).toBeUndefined()
    failing = false
    await expect(submit()).resolves.toMatchObject({ is_valid: true })
  }, 15000)
  it('a failed resend leaves the earlier code valid', async () => {
    const { registration_request_id: id } = await submit(); const first = code()
    failing = true
    await expect(run(() => resendRegistrationOtp(id, registrationDelivery()))).rejects.toMatchObject({ status: 502 })
    await expect(run(() => verifyRegistration(id, first))).resolves.toMatchObject({ otp_verified: true })
  }, 15000)
})

describe('password recovery', () => {
  const agency = 'recover@mail.example.net'
  beforeEach(() => { repo().update('user_accounts', row => row.email === 'thanhvien13@example.invalid', { email: agency }) })
  it('sends one link that resets the password', async () => {
    await run(() => requestPasswordReset(agency))
    await vi.waitFor(() => expect(sent).toHaveLength(1))
    const token = /token=([\w-]+)/.exec(sent[0].text)![1]
    await expect(run(() => resetPassword(token, 'Recovered123!', 'Recovered123!'))).resolves.toMatchObject({ success: true })
  }, 15000)
  it('answers the same for a known email, an unknown email and a failed send', async () => {
    const known = await run(() => requestPasswordReset(agency)), unknown = await run(() => requestPasswordReset('nobody@mail.example.net'))
    failing = true
    const failed = await run(() => requestPasswordReset(agency))
    expect(unknown).toEqual(known); expect(failed).toEqual(known)
    expect(sent.every(mail => mail.to === agency)).toBe(true)
  })
  it('FR-011: at most 5 requests per IP in 15 minutes, whatever the email', async () => {
    const ask = (email: string, ip: string) => run(() => forgot(new Request('http://localhost/api/auth/forgot-password', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify({ email }) })))
    for (let i = 0; i < 5; i++) expect((await ask(`n${i}@mail.example.net`, '203.0.113.7')).status).toBe(200)
    expect((await ask('n6@mail.example.net', '203.0.113.7')).status).toBe(429)
    expect((await ask('n6@mail.example.net', '203.0.113.8')).status).toBe(200)
    expect(JSON.stringify(repo().all('auth_rate_limits'))).not.toContain('203.0.113')
  })
})

describe('accounts made by an admin', () => {
  const ubnd = { name: 'Synthetic UBND', email: 'ubnd@mail.example.net', phone: '0912345678', village_name: 'Làng Email Thật' }
  it('F-AUTH-19 sends the temporary password', async () => {
    await run(async () => createManagedAccount(await demoSessionContextFor('hdt'), 'ubnd', ubnd))
    expect(sent[0].to).toBe(ubnd.email); expect(sent[0].text).toContain('https://hab.example.net/login')
  })
  it('F-AUTH-19 keeps neither account nor village when sending fails', async () => {
    failing = true
    await expect(run(async () => createManagedAccount(await demoSessionContextFor('hdt'), 'ubnd', ubnd))).rejects.toMatchObject({ status: 502 })
    expect(repo().find('user_accounts', row => row.email === ubnd.email)).toBeUndefined()
    expect(repo().find('villages', row => row.name === ubnd.village_name)).toBeUndefined()
  })
  it('F-AUTH-22 keeps the old password when sending fails', async () => {
    repo().update('user_accounts', row => row.email === 'thanhvien13@example.invalid', { email: 'reset@mail.example.net' })
    const before = repo().find('user_accounts', row => row.email === 'reset@mail.example.net')!
    failing = true
    await expect(run(async () => resetManagedPassword(await demoSessionContextFor('hdt'), before.user_id))).rejects.toMatchObject({ status: 502 })
    expect(repo().find('user_accounts', row => row.user_id === before.user_id)!.password_hash).toBe(before.password_hash)
  })
})

describe('FR-018 review results', () => {
  const review = (id: string, decision: string, comment = '') => run(async () => reviewAgency(await demoSessionContextFor('hdt'), id, 'registration', decision, comment))
  const stored = (id: string) => repo().all('notifications').filter(row => row.source_id === id).at(-1)!.email_delivery_status
  it.each([['Approve', ''], ['Reject', 'Giấy phép hết hạn']])('%s is emailed and recorded as Success', async (decision, comment) => {
    const id = await pending()
    expect((await review(id, decision, comment)).email_delivery_status).toBe('Success')
    expect(sent.at(-1)!.to).toBe(input.email); expect(sent.at(-1)!.text).toContain(comment); expect(stored(id)).toBe('Success')
  }, 15000)
  it('Request More Information emails the edit link', async () => {
    const id = await pending()
    await review(id, 'Request More Information', 'Bổ sung giấy phép')
    expect(sent.at(-1)!.text).toMatch(/https:\/\/hab\.example\.net\/register\/revise\?token=/); expect(sent.at(-1)!.text).toContain('Bổ sung giấy phép')
  }, 15000)
  it('a failed send keeps the decision, leaves no edit token and is recorded as Fail', async () => {
    const id = await pending(); failing = true
    expect((await review(id, 'Request More Information', 'Bổ sung')).email_delivery_status).toBe('Fail')
    expect(repo().all('agency_review_records').filter(row => row.registration_request_id === id)).toHaveLength(1)
    expect(repo().all('registration_resubmission_tokens').filter(row => row.registration_request_id === id)).toHaveLength(0)
    expect(stored(id)).toBe('Fail')
  }, 15000)
})