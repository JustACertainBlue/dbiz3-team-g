// The account pages say plainly when email is not ready (spec-AUT EARS 2026-11-07); one page state for a real provider, the local outbox and none.
import { afterEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
;(globalThis as { React?: typeof React }).React = React
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, replace: () => {} }), useSearchParams: () => new URLSearchParams(), usePathname: () => '/' }))
import RegistrationLayout from '@/app/register/layout'
import RegisterPage from '@/app/register/page'
import ForgotLayout from '@/app/forgot-password/layout'
import ForgotPasswordPage from '@/app/forgot-password/page'
import ForgotSentPage from '@/app/forgot-password/sent/page'

const inside = (Layout: React.ComponentType<{ children: React.ReactNode }>, Page: React.ComponentType) => renderToStaticMarkup(React.createElement(Layout, null, React.createElement(Page)))
const mode = (value: string) => { for (const [k, v] of Object.entries({ HAB_EMAIL_MODE: value, BREVO_API_KEY: 'k', HAB_EMAIL_FROM: 'a@hab.example.net', HAB_PUBLIC_URL: 'https://hab.example.net' })) vi.stubEnv(k, v) }
afterEach(() => vi.unstubAllEnvs())

describe('email not configured', () => {
  it('registration and recovery say so and promise no email', () => {
    mode('')
    const register = inside(RegistrationLayout, RegisterPage), forgot = inside(ForgotLayout, ForgotPasswordPage)
    for (const html of [register, forgot]) expect(html).toContain('chưa được cấu hình')
    expect(register).toContain('Đăng ký tạm thời chưa khả dụng'); expect(forgot).toContain('Tạm thời chưa dùng được')
    expect(register).not.toContain('Mã OTP xác minh sẽ gửi về email này.')
    expect(forgot).not.toContain('Chúng tôi sẽ gửi đường dẫn')
    expect(forgot).toMatch(/<input[^>]*name="email"[^>]*disabled=""/)
  })
})
describe('email configured', () => {
  it('a real provider shows the normal pages, without test wording', () => {
    mode('brevo')
    const register = inside(RegistrationLayout, RegisterPage), forgot = inside(ForgotLayout, ForgotPasswordPage), done = inside(ForgotLayout, ForgotSentPage)
    for (const html of [register, forgot, done]) expect(html).not.toMatch(/chưa được cấu hình|thử nghiệm|dev-outbox/)
    expect(register).toContain('Mã OTP xác minh sẽ gửi về email này.')
    expect(register).toContain('Xác minh email ›'); expect(register).toContain('Nhận email kết quả')
    expect(done).not.toContain('Chúng tôi đã gửi')
  })
  it('a real provider shows no notice bar above the registration form', () => { mode('brevo'); expect(inside(RegistrationLayout, RegisterPage)).not.toContain('role="note"') })
  it('the local outbox is named as a test mode', () => { mode('dev-outbox'); expect(inside(RegistrationLayout, RegisterPage)).toContain('thử nghiệm') })
})