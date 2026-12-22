// A refused registration (HTTP 422 before any OTP is sent) must say why next to the field it is about. On 22/12 two
// sign-ups on the live site were refused and the applicant only noticed that the OTP screen never opened.
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { registrationFailure } from '@/app/register/failure'
import { publicRefusal } from '@/lib/auth/registration-refusal'
import { RegistrationError, submitRegistration } from '@/lib/auth/registration-service'
import { POST } from '@/app/api/register/route'
import { POST as verifyOtp } from '@/app/api/register/verify-otp/route'
import { POST as resubmit } from '@/app/api/register/resubmit/route'

vi.mock('@/lib/auth/registration-files', () => ({ saveRegistrationFiles: vi.fn(async () => [{ file_id: 'f', storage_key: 'k' }]), discardRegistrationFiles: vi.fn(async () => {}) }))
vi.mock('@/lib/auth/registration-service', async original => ({ ...await original<object>(), submitRegistration: vi.fn(), verifyRegistration: vi.fn(async () => { throw new RegistrationError('Tax ID already registered') }) }))
vi.mock('@/lib/auth/lifecycle', async original => { const real = await original<typeof import('@/lib/auth/lifecycle')>(); return { ...real, resubmitRegistration: vi.fn(async () => { throw new real.AuthError('Tax ID already registered', 409) }) } })
vi.mock('@/lib/auth/registration-delivery', () => ({ registrationDelivery: () => () => {} }))
afterEach(() => vi.restoreAllMocks())

describe('registrationFailure', () => {
  it.each([
    ['Documents must be PDF, JPEG or PNG.', 'registration_documents', /PDF, JPG hoặc PNG/],
    ['Upload 1–5 documents, up to 10 MB each.', 'registration_documents', /tối đa 10 MB/],
  ])('%s is shown on the field %s', (message, field, text) => {
    const failure = registrationFailure({ is_valid: false, message })
    expect(failure.errors[field]).toMatch(text)
    expect(failure.message).toMatch(text)
  })
  it.each([
    ['Email already exists', ['email']],
    ['Tax ID already registered', ['tax_id']],
    ['Email already exists; Tax ID already registered', ['email', 'tax_id']],
  ])('%s marks only the fields with the problem, with advice and without saying that they are registered (jade, 22/12)', (reason, fields) => {
    const failure = registrationFailure({ message: publicRefusal(reason) })
    expect(Object.keys(failure.errors)).toEqual(fields)
    for (const text of [failure.message, ...Object.values(failure.errors)]) expect(text).not.toMatch(/đã (được|bị|có)|tồn tại|trùng/)
    if (failure.errors.email) expect(failure.errors.email).toMatch(/nhập email khác/)
    if (failure.errors.tax_id) expect(failure.errors.tax_id).toMatch(/so lại từng số/)
  })
  it('other refusals pass through', () => { expect(publicRefusal('Invalid OTP')).toBe('Invalid OTP') })
  it('keeps the field errors of the server validation', () => {
    const failure = registrationFailure({ validation_errors: [{ field: 'full_name', message: 'Full name is required' }] })
    expect(failure.errors).toEqual({ full_name: 'Vui lòng nhập họ và tên.' })
  })
  it('a failed email send marks no field and says that the email was not sent', () => {
    expect(registrationFailure({ message: 'Chưa gửi được email. Vui lòng thử lại sau.' })).toEqual({ errors: {}, message: 'Chưa gửi được email. Vui lòng thử lại sau.' })
  })
  it('an unknown answer still gives a message', () => {
    expect(registrationFailure({}).message).toMatch(/Chưa gửi được hồ sơ/)
    expect(registrationFailure(null).message).toMatch(/Chưa gửi được hồ sơ/)
  })
})

describe('register page', () => {
  const page = readFileSync('src/app/register/page.tsx', 'utf8')
  it('shows the reason under the submit button, so nobody has to scroll up for it (jade, 22/12)', () => {
    expect(page.match(/\{globalError &&/g)).toHaveLength(1)
    expect(page.indexOf('{globalError &&')).toBeGreaterThan(page.indexOf('<button type="submit"'))
  })
})

describe('POST /api/register', () => {
  it.each([['Email already exists', 'Use another login email'], ['Tax ID already registered', 'Check the Tax ID']])('%s: the answer is neutral and only the log has the reason, without personal data', async (reason, answer) => {
    vi.mocked(submitRegistration).mockRejectedValueOnce(new RegistrationError(reason))
    const lines: string[] = []
    for (const level of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation((...args) => { lines.push(args.join(' ')) })
    vi.spyOn(process.stdout, 'write').mockImplementation(chunk => { lines.push(String(chunk)); return true })
    const form = new FormData()
    for (const [name, value] of Object.entries({ full_name: 'Synthetic Person', email: 'someone@mail.example.net', password: 'Secure123!', confirm_password: 'Secure123!', company_name: 'Synthetic Travel', company_type: 'Travel Agency', tax_id: '9998887771', team_size: '2', 'location[street]': 'S', 'location[ward]': 'W', 'location[district]': 'D', 'location[city_province]': 'Hanoi', 'contact_information[contact_person_name]': 'P', 'contact_information[phone_number]': '0912345678', 'tour_types[]': 'Cultural/Heritage' })) form.append(name, value)
    form.append('registration_documents', new File(['%PDF-1.4'], 'a.pdf', { type: 'application/pdf' }))
    const response = await POST(new Request('http://localhost/api/register', { method: 'POST', body: form }))
    expect(response.status).toBe(422)
    const line = lines.find(text => text.includes('registration refused'))
    expect(line).toContain(reason)
    expect(await response.json()).toEqual({ is_valid: false, message: answer })
    expect(lines.join('\n')).not.toMatch(/someone@mail|9998887771|Synthetic Person/)
  })
})

describe('the other public registration routes', () => {
  const post = (body: unknown) => new Request('http://localhost/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  it('verify-otp and resubmit are neutral too', async () => {
    const answers = [await verifyOtp(post({ registration_request_id: '00000000-0000-4000-8000-000000000000', otp_code: '123456' })), await resubmit(post({ token: 't', data: {} }))]
    for (const answer of answers) expect((await answer.json()).error_message).toBe('Check the Tax ID')
  })
})
