// Real email behind one adapter (ADR 0001 "email later"): the provider is chosen by HAB_EMAIL_MODE only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emailMode, publicUrl } from '@/lib/email/config'
import { accountEmailConfigured, accountEmailSender } from '@/lib/email/account-email'
import { sendEmail, EmailSendError } from '@/lib/email/send'
import { renderAuthEmail, renderOtpEmail } from '@/lib/email/templates'

const message = { to: 'applicant@mail.example.net', subject: 'Chủ đề', text: 'Nội dung', html: '<p>Nội dung</p>' }
const configure = (mode: string, key = 'test-key') => {
  vi.stubEnv('HAB_EMAIL_MODE', mode); vi.stubEnv('BREVO_API_KEY', mode === 'brevo' ? key : ''); vi.stubEnv('RESEND_API_KEY', mode === 'resend' ? key : '')
  vi.stubEnv('HAB_EMAIL_FROM', 'no-reply@hab.example.net'); vi.stubEnv('HAB_PUBLIC_URL', 'https://hab.example.net/')
}
beforeEach(() => { for (const name of ['HAB_EMAIL_MODE', 'BREVO_API_KEY', 'RESEND_API_KEY', 'HAB_EMAIL_FROM', 'HAB_EMAIL_FROM_NAME', 'HAB_PUBLIC_URL', 'NEXT_PUBLIC_APP_URL', 'RENDER_EXTERNAL_URL']) vi.stubEnv(name, '') })
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers() })

describe('email configuration', () => {
  it('is off by default and for an unknown provider', () => {
    expect(emailMode()).toBeNull()
    configure('smtp'); expect(emailMode()).toBeNull()
  })
  it('needs the key, the sender and the public address of the site', () => {
    configure('brevo'); expect(emailMode()).toBe('brevo')
    for (const name of ['BREVO_API_KEY', 'HAB_EMAIL_FROM', 'HAB_PUBLIC_URL']) { configure('brevo'); vi.stubEnv(name, ''); expect(emailMode(), name).toBeNull() }
  })
  it('uses the address Render sets when HAB_PUBLIC_URL is empty, and refuses plain http in production', () => {
    configure('brevo'); vi.stubEnv('HAB_PUBLIC_URL', ''); vi.stubEnv('RENDER_EXTERNAL_URL', 'https://hab.onrender.example')
    expect(emailMode()).toBe('brevo')
    vi.stubEnv('NODE_ENV', 'production'); vi.stubEnv('HAB_PUBLIC_URL', 'http://hab.example.net'); expect(emailMode()).toBeNull()
  })
  it('uses NEXT_PUBLIC_APP_URL (the setting of the account email) before the Render address, but not a laptop address in production', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.net/'); vi.stubEnv('RENDER_EXTERNAL_URL', 'https://hab.onrender.example')
    expect(publicUrl()).toBe('https://app.example.net')
    vi.stubEnv('NODE_ENV', 'production'); vi.stubEnv('NEXT_PUBLIC_APP_URL', 'http://localhost:3000')
    expect(publicUrl()).toBe('https://hab.onrender.example')
  })
  it('dev-outbox works outside production only; a real provider works in production', () => {
    vi.stubEnv('HAB_EMAIL_MODE', 'dev-outbox'); expect(emailMode()).toBe('dev-outbox')
    vi.stubEnv('NODE_ENV', 'production'); expect(emailMode()).toBeNull()
    configure('resend'); expect(emailMode()).toBe('resend')
  })
})

describe('sending', () => {
  it.each([
    ['brevo', 'https://api.brevo.com/v3/smtp/email', 'api-key', 'test-key'],
    ['resend', 'https://api.resend.com/emails', 'authorization', 'Bearer test-key'],
  ])('%s: one HTTPS request with the key in a header', async (mode, url, header, value) => {
    configure(mode)
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}', { status: 201 })); vi.stubGlobal('fetch', fetchMock)
    await sendEmail(message)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [calledUrl, init] = fetchMock.mock.calls[0]
    expect(calledUrl).toBe(url)
    expect(new Headers(init.headers).get(header)).toBe(value)
    expect(String(init.body)).not.toContain('test-key')
    expect(String(init.body)).toContain(message.to)
    expect(String(init.body)).toContain('no-reply@hab.example.net')
  })
  it('a refusal or a network error becomes EmailSendError without the key or the recipient', async () => {
    configure('brevo')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const reply of [async () => new Response('{"code":"unauthorized"}', { status: 401 }), async () => { throw new Error('connect failed test-key') }]) {
      vi.stubGlobal('fetch', vi.fn(reply))
      const error = await sendEmail(message).catch(cause => cause)
      expect(error).toBeInstanceOf(EmailSendError)
      expect(String(error.message)).not.toMatch(/test-key|applicant/)
    }
  })
  it('never sends to the reserved addresses of the synthetic seed', async () => {
    configure('brevo'); const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock)
    await expect(sendEmail({ ...message, to: 'thanhvien13@example.invalid' })).rejects.toBeInstanceOf(EmailSendError)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('the account email of the admin popup uses the same provider settings', () => {
  it.each([['brevo', 'https://api.brevo.com/v3/smtp/email'], ['resend', 'https://api.resend.com/emails']])('%s', async (mode, url) => {
    configure(mode); vi.stubEnv('HAB_PUBLIC_URL', ''); vi.stubEnv('RENDER_EXTERNAL_URL', 'https://hab.onrender.example')
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response('{}', { status: 201 })); vi.stubGlobal('fetch', fetchMock)
    expect(accountEmailConfigured()).toBe(true)
    await expect(accountEmailSender()({ to: message.to, name: 'A', password: 'Temp#2026ok' })).resolves.toBe('Success')
    expect(fetchMock.mock.calls[0][0]).toBe(url)
    expect(String(fetchMock.mock.calls[0][1].body)).toContain('https://hab.onrender.example/login')
  })
})

describe('texts', () => {
  beforeEach(() => configure('brevo'))
  it('links use the configured address, never a request header', () => {
    const mail = renderAuthEmail({ kind: 'password-reset', to: message.to, token: 'abc', path: '/reset-password?token=abc' })
    expect(mail.text).toContain('https://hab.example.net/reset-password?token=abc')
    expect(mail.text).toContain('15 phút')
  })
  it('the OTP mail shows the code and its 10 minutes', () => {
    const mail = renderOtpEmail({ to: message.to, otp: '123456' })
    expect(mail.text).toContain('123456'); expect(mail.text).toContain('10 phút')
    expect(mail.subject).not.toContain('123456')
  })
  it('a review comment is escaped in HTML', () => {
    const mail = renderAuthEmail({ kind: 'registration-rejected', to: message.to, comment: '<img src=x onerror=alert(1)>' })
    expect(mail.html).not.toContain('<img'); expect(mail.html).toContain('&lt;img')
  })
  it('an unknown kind is refused', () => { expect(() => renderAuthEmail({ kind: 'other', to: message.to })).toThrow() })
})