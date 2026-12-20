// Registration, OTP, resubmission and recovery pages show server and form errors in Vietnamese. The API keeps its English
// contract messages (spec-AUT §5.1), so the pages translate them.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { accountMessage, otpFailure } from '@/app/auth-v3/messages'
import { registrationSchema } from '@/lib/auth/registration-validation'

const VIETNAMESE = /[À-ỹ]/
const long = (n: number) => 'x'.repeat(n)
const INVALID = [
  { full_name: '', email: 'x', password: 'short', confirm_password: '', company_name: '', company_type: 'None', tax_id: '1', location: { street: '', ward: '', district: '', city_province: '' }, contact_information: { contact_person_name: '', phone_number: '1', business_email: 'x' }, team_size: 0, tour_types: [], registration_documents: [] },
  { full_name: long(101), email: `${long(250)}@mail.example.net`, password: long(65), confirm_password: 'other', company_name: long(256), company_type: 'TMC', tax_id: '1234567890', location: { street: 's', ward: 'w', district: 'd', city_province: 'c' }, contact_information: { contact_person_name: 'c', phone_number: '0912345678' }, team_size: 1.5, tour_types: ['Other'], registration_documents: [{}] },
  { full_name: 'A', email: 'a@mail.example.net', password: 'Secure123!', confirm_password: 'Secure124!', company_name: 'C', company_type: 'TMC', tax_id: '1234567890', location: { street: 's', ward: 'w', district: 'd', city_province: 'c' }, contact_information: { contact_person_name: 'c', phone_number: '0912345678' }, team_size: 1, tour_types: ['Other'], registration_documents: [{}] },
]

describe('accountMessage', () => {
  it('every rule of the registration form has a Vietnamese message', () => {
    const messages = INVALID.flatMap(input => { const parsed = registrationSchema.safeParse(input); return parsed.success ? [] : parsed.error.issues.map(issue => issue.message) })
    expect(messages.length).toBeGreaterThan(20)
    expect(messages.filter(message => !VIETNAMESE.test(accountMessage(message)))).toEqual([])
  })
  it.each(['Email already exists', 'Tax ID already registered', 'Invalid OTP', 'Expired OTP', 'Maximum Attempts Exceeded', 'Resend Limit Exceeded', 'Verification Failed', 'Registration document required',
    'Upload 1–5 documents, up to 10 MB each.', 'Documents must be PDF, JPEG or PNG.', 'Invalid or expired recovery link', 'Invalid or expired edit link', 'Passwords do not match', 'Invalid email',
    'Password must contain 8–64 characters, uppercase, lowercase, number and special character, with no whitespace', 'Check all company, contact and tour fields', 'Submission not found'])('server message %j', message => {
    expect(accountMessage(message)).toMatch(VIETNAMESE)
  })
  it('keeps a message that is already Vietnamese and replaces an unknown English one by the fallback', () => {
    expect(accountMessage('Chưa gửi được email. Vui lòng thử lại sau.')).toBe('Chưa gửi được email. Vui lòng thử lại sau.')
    expect(accountMessage('Failed to fetch', 'Lỗi mạng. Vui lòng thử lại.')).toBe('Lỗi mạng. Vui lòng thử lại.')
    expect(accountMessage(undefined, 'Không thể gửi lại mã.')).toBe('Không thể gửi lại mã.')
  })
})

describe('otpFailure', () => {
  it('counts down the attempts for a wrong code only', () => {
    expect(otpFailure('Invalid OTP', 1)).toBe('Mã OTP chưa đúng. Còn 4 lần thử.')
    expect(otpFailure('Expired OTP', 1)).not.toContain('lần thử')
    expect(otpFailure('Maximum Attempts Exceeded', 5)).toContain('Gửi lại mã')
  })
})

describe('the pages use the translation', () => {
  it.each(['register/page.tsx', 'register/otp/page.tsx', 'register/revise/page.tsx', 'reset-password/page.tsx', 'forgot-password/page.tsx'])('%s', page => {
    const source = readFileSync(`src/app/${page}`, 'utf8')
    expect(source).toContain('accountMessage(')
    expect(source).not.toMatch(/Please correct|Submission failed|Registration failed|An unexpected network error/)
  })
})
