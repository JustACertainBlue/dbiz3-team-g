/**
 * Account list popup (human decision 2026-12-19, Ng Thu): HDT creates a UBND account and a UBND creates a Provider account
 * from name, email and a password the admin types. The account is saved first, then the credentials are emailed; a failed
 * email is reported apart from the account (screen-spec-ADM117 §3 #12). No email service: nothing is created (spec-AUT EARS, ADR 0001).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { demoSessionContextFor } from '@/lib/auth/session'
import { verifyPassword } from '@/lib/auth/password'
import { createAccountAndNotify } from '@/lib/auth/admin-create-account'
import { accountEmailConfigured, accountEmailSender, type AccountEmail } from '@/lib/email/account-email'
import { GET, POST } from '@/app/api/auth/users/create/route'

const repo = demoRepository()
const PASSWORD = 'Xuong#2026ok'
const ubndInput = { name: 'Cán bộ thử nghiệm', email: 'ubnd-moi@example.invalid', password: PASSWORD, village_name: 'Làng Thử Nghiệm Mới' }
const providerInput = { name: 'Xưởng thử nghiệm', email: 'xuong-moi@example.invalid', password: PASSWORD }
const account = (email: string) => repo.find('user_accounts', row => row.email === email)
const ok = async () => 'Success' as const
const post = (who: string, body: unknown) => POST(new Request('http://localhost/api/auth/users/create', {
  method: 'POST', headers: { 'content-type': 'application/json', cookie: `hab_demo_account=${who}` }, body: JSON.stringify(body) }))

beforeEach(async () => {
  repo.reset()
  // The demo UBND's village (Hạ Thái) is inactive in the seed; a Provider needs an active one.
  const village = (await demoSessionContextFor('ubnd')).assignedVillageId
  repo.update('villages', row => row.village_id === village, { is_active: 'true' })
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('create an account with a typed password', () => {
  it('HDT: an Active UBND account with its village; the typed password works and must be changed at first login', async () => {
    const sent: AccountEmail[] = []
    const result = await createAccountAndNotify(await demoSessionContextFor('hdt'), ubndInput, async mail => { sent.push(mail); return 'Success' })
    const row = account(ubndInput.email)!
    expect(row).toMatchObject({ role_code: 'ADMIN', admin_type: 'UBND', account_status: 'Active', must_change_password: 'true', full_name: ubndInput.name })
    expect(await verifyPassword(PASSWORD, row.password_hash)).toBe(true)
    expect(repo.find('ubnd_village_assignments', item => item.ubnd_user_id === row.user_id)).toBeDefined()
    expect(result.email_delivery_status).toBe('Success')
    expect(sent).toEqual([{ to: ubndInput.email, name: ubndInput.name, password: PASSWORD }])
  })

  it('UBND: an Active Provider with a Draft profile in the UBND\'s own village, whatever village the client sends', async () => {
    const session = await demoSessionContextFor('ubnd')
    const result = await createAccountAndNotify(session, { ...providerInput, village_id: '12eb6828-903d-44df-a4c1-b1564c6587c0' }, ok)
    expect(account(providerInput.email)).toMatchObject({ role_code: 'Local_Provider', account_status: 'Active' })
    expect(repo.find('provider_profiles', row => row.provider_id === result.provider_id)).toMatchObject({ village_id: session.assignedVillageId, verification_status: 'Draft' })
    expect(repo.find('provider_profile_versions', row => row.provider_id === result.provider_id)).toMatchObject({ business_name: providerInput.name, contact_information: '{}' })
  })

  it('the email goes out only after the account is saved, and a failed email keeps the account', async () => {
    let savedBeforeEmail = false
    const result = await createAccountAndNotify(await demoSessionContextFor('ubnd'), providerInput, async () => { savedBeforeEmail = !!account(providerInput.email); throw new Error('down') })
    expect(savedBeforeEmail).toBe(true)
    expect(result.email_delivery_status).toBe('Fail')
    expect(account(providerInput.email)).toBeDefined()
  })

  it.each(['Ngan#1', 'khonghoa#2026', 'KhongCoSo#', 'KhongDacBiet1', 'Co khoang#1'])('weak password %j is refused, nothing is saved or sent', async password => {
    const send = vi.fn(ok)
    await expect(createAccountAndNotify(await demoSessionContextFor('ubnd'), { ...providerInput, password }, send)).rejects.toMatchObject({ status: 400 })
    expect(account(providerInput.email)).toBeUndefined()
    expect(send).not.toHaveBeenCalled()
  })

  it('an email in use is refused (409) and nobody is emailed', async () => {
    const send = vi.fn(ok)
    await expect(createAccountAndNotify(await demoSessionContextFor('ubnd'), { ...providerInput, email: 'ThanhVien19@example.invalid' }, send)).rejects.toMatchObject({ status: 409 })
    expect(send).not.toHaveBeenCalled()
  })

  it.each(['agency', 'provider', 'guest'] as const)('%s is refused (403)', async who => {
    await expect(createAccountAndNotify(await demoSessionContextFor(who), providerInput, ok)).rejects.toMatchObject({ status: 403 })
  })
})

describe('API and email service', () => {
  it('no email service: 503 "Email chưa được cấu hình", no account', async () => {
    vi.stubEnv('HAB_EMAIL_MODE', '')
    const response = await post('ubnd', providerInput)
    expect(response.status).toBe(503)
    expect((await response.json()).error_message).toMatch(/Email chưa được cấu hình/)
    expect(account(providerInput.email)).toBeUndefined()
  })

  it('brevo mode needs both the key and the sender; GET reports it; production accepts it and still refuses dev-outbox', async () => {
    vi.stubEnv('HAB_EMAIL_MODE', 'brevo'); vi.stubEnv('BREVO_API_KEY', ''); vi.stubEnv('HAB_EMAIL_FROM', 'sender@example.invalid')
    expect(accountEmailConfigured()).toBe(false)
    vi.stubEnv('BREVO_API_KEY', 'test-key')
    const options = await GET(new Request('http://localhost/api/auth/users/create', { headers: { cookie: 'hab_demo_account=hdt' } }))
    expect(await options.json()).toMatchObject({ kind: 'ubnd', email_configured: true })
    vi.stubEnv('NODE_ENV', 'production')
    expect(accountEmailConfigured()).toBe(true)
    vi.stubEnv('HAB_EMAIL_MODE', 'dev-outbox')
    expect(accountEmailConfigured()).toBe(false)
  })

  it('brevo: one HTTPS call to the typed address with the login link, as plain text', async () => {
    vi.stubEnv('HAB_EMAIL_MODE', 'brevo'); vi.stubEnv('BREVO_API_KEY', 'test-key'); vi.stubEnv('HAB_EMAIL_FROM', 'sender@example.invalid')
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.invalid/')
    const call = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}', { status: 201 }))
    vi.stubGlobal('fetch', call)
    const response = await post('ubnd', providerInput)
    expect(response.status).toBe(200)
    const payload = await response.json()
    expect(payload.email_delivery_status).toBe('Success')
    expect(JSON.stringify(payload)).not.toContain(PASSWORD)
    expect(call).toHaveBeenCalledTimes(1)
    const [url, init] = call.mock.calls[0]
    expect(url).toBe('https://api.brevo.com/v3/smtp/email')
    expect((init.headers as Record<string, string>)['api-key']).toBe('test-key')
    const mail = JSON.parse(String(init.body))
    expect(mail).toMatchObject({ sender: { email: 'sender@example.invalid' }, to: [{ email: providerInput.email }] })
    expect(mail.htmlContent).toBeUndefined()
    expect(mail.textContent).toContain('https://app.example.invalid/login')
    expect(mail.textContent).toContain(PASSWORD)
  })

  it('brevo refuses the message: the sender throws without the password in the error', async () => {
    vi.stubEnv('HAB_EMAIL_MODE', 'brevo'); vi.stubEnv('BREVO_API_KEY', 'test-key'); vi.stubEnv('HAB_EMAIL_FROM', 'sender@example.invalid')
    vi.stubGlobal('fetch', async () => new Response('no', { status: 401 }))
    await expect(accountEmailSender()({ to: 'a@example.invalid', name: 'A', password: PASSWORD })).rejects.toThrow(/^Email service answered 401$/)
  })
})
