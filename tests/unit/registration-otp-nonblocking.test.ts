import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'

// M2: the OTP check used bcrypt.compareSync inside the registration transaction (event loop blocked and the DB lock held
// for ~250 ms). It now runs before the transaction, through the password pool, and the transaction re-checks that the
// challenge is the one that was verified.
vi.mock('@/lib/auth/password', async original => {
  const real = await original<typeof import('@/lib/auth/password')>()
  return { ...real, verifyPassword: vi.fn(real.verifyPassword) }
})
import { verifyPassword } from '@/lib/auth/password'
import { PasswordBusyError } from '@/lib/auth/password-pool'
import { submitRegistration, verifyRegistration, resendRegistrationOtp, type OtpDelivery } from '@/lib/auth/registration-service'
import { demoRepository } from '@/lib/demo/json-repository'

const input = { full_name: 'Agency Otp', email: 'otp-nonblocking@example.invalid', password: 'Secure123!', confirm_password: 'Secure123!', company_name: 'Otp Agency', company_type: 'Travel Agency', tax_id: '9999999977', location: { street: 'Street', ward: 'Ward', district: 'District', city_province: 'Hanoi' }, contact_information: { contact_person_name: 'Agency Otp', phone_number: '0912345678' }, team_size: 2, tour_types: ['Cultural/Heritage'], registration_documents: [{}] }
const files = [{ file_id: 'otp-file', storage_key: 'registration-documents/otp-file', file_name: 'certificate.pdf', media_type: 'application/pdf', file_size_bytes: '50' }]
const challenges = (id: string) => demoRepository().all('registration_otp_challenges').filter(row => row.registration_request_id === id)
const wrongFor = (code: string) => (code === '100000' ? '100001' : '100000')
async function start() {
  let code = ''
  const { registration_request_id: id } = await submitRegistration(input, files, message => { code = message.otp })
  return { id, code }
}
beforeEach(() => { demoRepository().reset(); vi.mocked(verifyPassword).mockClear() })

describe('M2 | OTP verification off the main thread', () => {
  it('registration-service no longer uses compareSync', () => {
    expect(readFileSync('src/lib/auth/registration-service.ts', 'utf8')).not.toMatch(/compareSync|from 'bcryptjs'/)
  })

  it('an expired, locked or missing challenge is refused BEFORE any hashing', async () => {
    const { id, code } = await start()
    const set = (patch: Record<string, string>) => demoRepository().update('registration_otp_challenges', row => row.registration_request_id === id, patch)
    await set({ expires_at: new Date(Date.now() - 1000).toISOString() })
    await expect(verifyRegistration(id, code)).rejects.toThrow('Expired OTP')
    await set({ expires_at: new Date(Date.now() + 60_000).toISOString(), attempt_count: '5' })
    await expect(verifyRegistration(id, code)).rejects.toThrow('Maximum Attempts Exceeded')
    await set({ invalidated_at: new Date().toISOString() })
    await expect(verifyRegistration(id, code)).rejects.toThrow('Verification Failed')
    const hashedForVerify = vi.mocked(verifyPassword).mock.calls.length
    expect(hashedForVerify).toBe(0)
  }, 30_000)

  it('a challenge replaced while the code is being checked is refused without counting an attempt', async () => {
    const { id, code } = await start()
    const real = vi.mocked(verifyPassword).getMockImplementation()!
    vi.mocked(verifyPassword).mockImplementationOnce(async (plain, hash) => {
      const result = await real(plain, hash)
      await resendRegistrationOtp(id, (() => {}) as OtpDelivery) // new challenge, old one invalidated, while we were hashing
      return result
    })
    await expect(verifyRegistration(id, code)).rejects.toThrow('Verification Failed')
    expect(challenges(id).map(row => row.attempt_count)).toEqual(['0', '0'])
    expect(demoRepository().find('agency_registration_requests', row => row.registration_request_id === id)?.current_status).toBe('Awaiting OTP')
  }, 30_000)

  it('two concurrent wrong codes count two attempts', async () => {
    const { id, code } = await start()
    const settled = await Promise.allSettled([verifyRegistration(id, wrongFor(code)), verifyRegistration(id, wrongFor(code))])
    expect(settled.every(result => result.status === 'rejected')).toBe(true)
    expect(challenges(id).find(row => !row.invalidated_at)?.attempt_count).toBe('2')
  }, 30_000)

  it('concurrent wrong codes never push the counter past 5, and the right code is then refused', async () => {
    const { id, code } = await start()
    const settled = await Promise.allSettled(Array.from({ length: 8 }, () => verifyRegistration(id, wrongFor(code))))
    const reasons = settled.map(result => (result.status === 'rejected' ? (result.reason as Error).message : 'ok'))
    expect(challenges(id).find(row => !row.invalidated_at)?.attempt_count).toBe('5')
    expect(reasons.filter(reason => reason === 'Invalid OTP')).toHaveLength(4)
    expect(reasons.filter(reason => reason === 'Maximum Attempts Exceeded')).toHaveLength(4)
    await expect(verifyRegistration(id, code)).rejects.toThrow('Maximum Attempts Exceeded')
  }, 60_000)

  it('two concurrent entries of the right code complete one registration only', async () => {
    const { id, code } = await start()
    const settled = await Promise.allSettled([verifyRegistration(id, code), verifyRegistration(id, code)])
    expect(settled.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    expect(demoRepository().all('user_accounts').filter(row => row.email === input.email)).toHaveLength(1)
  }, 30_000)

  it('busy workers propagate as PasswordBusyError and do not count an attempt', async () => {
    const { id, code } = await start()
    vi.mocked(verifyPassword).mockRejectedValueOnce(new PasswordBusyError('queue full'))
    await expect(verifyRegistration(id, code)).rejects.toBeInstanceOf(PasswordBusyError)
    expect(challenges(id).find(row => !row.invalidated_at)?.attempt_count).toBe('0')
    expect((await verifyRegistration(id, code)).otp_verified).toBe(true) // the same code still works afterwards
  }, 30_000)
})
