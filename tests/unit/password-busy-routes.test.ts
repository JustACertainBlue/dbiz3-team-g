import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PasswordBusyError } from '@/lib/auth/password-pool'

// M2: when the password workers are saturated, the user sees "busy, try again", never "wrong password".
vi.mock('@/lib/auth/product-session', async original => ({ ...(await original<typeof import('@/lib/auth/product-session')>()), authenticateAccount: vi.fn() }))
vi.mock('@/lib/auth/lifecycle', async original => ({ ...(await original<typeof import('@/lib/auth/lifecycle')>()), changePassword: vi.fn() }))
vi.mock('@/lib/auth/registration-service', async original => ({ ...(await original<typeof import('@/lib/auth/registration-service')>()), verifyRegistration: vi.fn() }))

import { authenticateAccount } from '@/lib/auth/product-session'
import { changePassword } from '@/lib/auth/lifecycle'
import { verifyRegistration } from '@/lib/auth/registration-service'
import { POST as login } from '@/app/api/auth/login/route'
import { POST as change } from '@/app/api/auth/change-password/route'
import { POST as verifyOtp } from '@/app/api/register/verify-otp/route'

const json = (body: unknown) => new Request('http://localhost/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
const MESSAGE = 'Hệ thống đang bận, vui lòng thử lại'
beforeEach(() => vi.clearAllMocks())

describe('M2 | busy password workers answer 503, not "invalid credentials"', () => {
  it('login', async () => {
    vi.mocked(authenticateAccount).mockRejectedValue(new PasswordBusyError('queue full'))
    const response = await login(json({ email: 'a@example.test', password: 'whatever' }))
    expect(response.status).toBe(503)
    expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0)
    const body = await response.json()
    expect(body.error.message).toBe(MESSAGE)
    expect(body.error.code).toBe('SERVER_BUSY')
    expect(JSON.stringify(body)).not.toMatch(/INVALID_CREDENTIALS|Invalid credentials/)
  })
  it('change password', async () => {
    vi.mocked(changePassword).mockRejectedValue(new PasswordBusyError('timeout'))
    const response = await change(json({ current_password: 'a', new_password: 'b', confirm_password: 'b' }))
    expect(response.status).toBe(503)
    expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0)
    expect((await response.json()).error_message).toBe(MESSAGE)
  })
  it('verify OTP', async () => {
    vi.mocked(verifyRegistration).mockRejectedValue(new PasswordBusyError('timeout'))
    const response = await verifyOtp(json({ registration_request_id: '00000000-0000-4000-8000-000000000000', otp_code: '123456' }))
    expect(response.status).toBe(503)
    expect(Number(response.headers.get('Retry-After'))).toBeGreaterThan(0)
    expect((await response.json()).error_message).toBe(MESSAGE)
  })
})
