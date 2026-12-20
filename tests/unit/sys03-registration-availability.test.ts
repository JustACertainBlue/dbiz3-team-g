import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import RegistrationLayout from '@/app/register/layout'
import RegisterPage from '@/app/register/page'
import { registrationDelivery } from '@/lib/auth/registration-delivery'
;(globalThis as { React?: typeof React }).React = React

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/app/auth-v3/useHydrated', () => ({ useHydrated: () => true }))
afterEach(() => vi.unstubAllEnvs())

const markup = () => renderToStaticMarkup(RegistrationLayout({ children: React.createElement(RegisterPage) }))

describe('SYS-03 | registration delivery availability', () => {
  it('PROD does not promise OTP/results even if a local outbox flag is present', () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('HAB_EMAIL_MODE', 'dev-outbox')
    const html = markup()
    expect(html).not.toContain('Mã OTP xác minh sẽ gửi về email này')
    expect(html).not.toContain('Nhận email kết quả')
    expect(html).not.toContain('dev-outbox')
    expect(html).toContain('Đăng ký tạm thời chưa khả dụng')
    expect(html).toMatch(/<button type="submit"[^>]*disabled=""/)
    expect(() => registrationDelivery()).toThrow(/Email chưa được cấu hình/)
  })

  it('DEV without the explicit adapter is also unavailable', () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('HAB_EMAIL_MODE', '')
    expect(markup()).toContain('Đăng ký tạm thời chưa khả dụng')
    expect(() => registrationDelivery()).toThrow()
  })

  it('local outbox explains that it is a test and sends no real email', () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('HAB_EMAIL_MODE', 'dev-outbox')
    const html = markup()
    expect(html).toContain('Chế độ kiểm thử cục bộ')
    expect(html).toContain('không gửi email thật')
    expect(html).not.toContain('Nhận email kết quả')
    expect(typeof registrationDelivery()).toBe('function')
  })
})
