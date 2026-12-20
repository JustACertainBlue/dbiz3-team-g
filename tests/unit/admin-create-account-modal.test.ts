// Account list: "Tạo tài khoản" button (right side of the title row) and its popup, for HDT and UBND (human decision 2026-12-19).
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {} }), usePathname: () => '/admin/users', useSearchParams: () => new URLSearchParams() }))
import UsersPage from '@/app/admin/users/page'
import { CreateAccountForm, createAccountError, createAccountNotice } from '@/app/admin/users/CreateAccountModal'

const form = (kind: 'ubnd' | 'provider', email_configured = true) =>
  renderToStaticMarkup(createElement(CreateAccountForm, { options: { kind, email_configured, villages: [{ village_id: 'v', name: 'Bát Tràng' }] }, busy: false, onSubmit: () => {} }))

describe('create account popup', () => {
  it('the list has the button in the title row', () => {
    expect(renderToStaticMarkup(createElement(UsersPage))).toMatch(/<div class="av3-head"><h1>Quản lý tài khoản<\/h1><button[^>]*>Tạo tài khoản<\/button><\/div>/)
  })
  it.each(['ubnd', 'provider'] as const)('%s: name, email and password are required', kind => {
    const html = form(kind)
    for (const name of ['name', 'email', 'password']) expect(html).toMatch(new RegExp(`<input(?=[^>]*name="${name}")(?=[^>]*required)`))
    expect(html).toMatch(/<form[^>]*method="post"/)
  })
  it('only HDT is asked for the village (a UBND creates in its own village)', () => {
    expect(form('ubnd')).toMatch(/name="village_name"/)
    expect(form('provider')).not.toMatch(/village/)
  })
  it('without an email service the popup says so', () => {
    expect(form('ubnd', false)).toMatch(/Email chưa được cấu hình/)
    expect(form('ubnd')).not.toMatch(/Email chưa được cấu hình/)
  })
  it('the notice never claims an email that was not sent', () => {
    expect(createAccountNotice('a@example.invalid', 'Success')).toMatch(/Đã gửi/)
    expect(createAccountNotice('a@example.invalid', 'Fail')).toMatch(/chưa gửi được/)
    expect(createAccountNotice('a@example.invalid', 'Dev outbox')).toMatch(/chưa gửi email thật/)
  })
  it('server errors are shown in Vietnamese', () => {
    expect(createAccountError('Email already exists')).toBe('Email này đã được dùng cho một tài khoản khác.')
    expect(createAccountError('Village already has an assigned UBND')).toMatch(/đã có tài khoản UBND/)
  })
})
