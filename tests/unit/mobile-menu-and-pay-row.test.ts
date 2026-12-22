/**
 * jade, 22/12 (phone screenshots of the live site):
 * 1. The phone menu repeated "Tin nhắn" next to the message icon of the bar: only the icon stays.
 * 2. Screen 06 on a phone: "Hoàn tất thanh toán" (primary, wider) and "Huỷ đặt chỗ" share one row.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }))
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { SessionContext } from '@/lib/auth/session'
import AppHeader from '@/app/components/header/AppHeader'
import BookerForm from '@/app/agency/[agencyId]/bookings/[bookingId]/BookerForm'

;(globalThis as { React?: typeof React }).React = React

const base: SessionContext = {
  authenticated: true, userId: 'u-1', role: null, adminType: null, agencyId: null, providerId: null,
  assignedVillageId: null, permissions: [], dataScope: null,
}
const guest: SessionContext = { ...base, authenticated: false, userId: null }
const agency: SessionContext = { ...base, role: 'Tour_Agency', agencyId: 'ag-1' }
const provider: SessionContext = { ...base, role: 'Local_Provider', providerId: 'pv-1' }
const hdt: SessionContext = { ...base, role: 'ADMIN', adminType: 'HDT' }
const ubnd: SessionContext = { ...base, role: 'ADMIN', adminType: 'UBND', assignedVillageId: 'v-1' }

/** The bar and the account part of the open phone menu, rendered separately. */
function phone(session: SessionContext) {
  const html = renderToStaticMarkup(React.createElement(AppHeader, { session, pathname: '/account', unread: 2, mobileMenuOpen: true }))
  const account = html.match(/<div class="hab-menu__account">([\s\S]*?)<\/div>/)?.[1] ?? ''
  return {
    bar: html.match(/<header[\s\S]*?<\/header>/)?.[0] ?? '',
    entries: [...account.matchAll(/<(a|button)\b[^>]*>([^<]*)<\/\1>/g)].map(m => m[2]),
  }
}

describe('phone menu: messages only through the icon of the bar', () => {
  it.each([['agency', agency], ['provider', provider]] as const)('%s: the icon with its unread count stays, the text item is gone', (_name, session) => {
    const { bar, entries } = phone(session)
    expect(bar.match(/href="\/messages"/g)).toHaveLength(1)
    expect(bar).toContain('aria-label="Tin nhắn, 2 tin chưa đọc"')
    expect(bar).toMatch(/class="hab-nav__badge"[^>]*>2</)
    expect(entries).toEqual(['Tài khoản của tôi', 'Doanh nghiệp của tôi', 'Đăng xuất'])
  })
  it('guest and admin have neither, as before', () => {
    expect(phone(guest).entries).toEqual(['Đăng nhập', 'Đăng ký tài khoản'])
    for (const session of [hdt, ubnd]) expect(phone(session).entries).toEqual(['Tài khoản của tôi', 'Đăng xuất'])
    for (const session of [guest, hdt, ubnd]) expect(phone(session).bar).not.toContain('href="/messages"')
  })
  it('no media rule hides the icon', () => {
    const css = readFileSync('src/app/shell.css', 'utf8')
    expect(css).not.toMatch(/\.hab-nav__msg[^{}]*\{[^}]*display:\s*none/)
  })
})

describe('screen 06 on a phone: payment buttons on one row', () => {
  const html = renderToStaticMarkup(React.createElement(BookerForm, { bookingId: 'b1', companyName: 'C', email: 'e@example.invalid', contactName: '', contactPhone: '', note: '', saved: false, amount: 1500000, code: 'HAB-TEST01' }))
  const css = readFileSync('src/app/agency/[agencyId]/bookings/[bookingId]/agency-booking-v3.css', 'utf8')
  const phoneRules = css.match(/@media \(max-width:767px\)\{([\s\S]*?)\n\}/)?.[1] ?? ''
  it('keeps the order and styles: primary "Hoàn tất thanh toán", then the outline "Huỷ đặt chỗ"', () => {
    const row = html.match(/<div class="v3a-actions v3a-actions--pay">([\s\S]*?)<\/div>/)?.[1] ?? ''
    expect([...row.matchAll(/class="([^"]*)"[^>]*>([^<]*)<\/button>/g)].map(m => [m[1], m[2]])).toEqual([
      ['v3a-btn v3a-btn--p', 'Hoàn tất thanh toán'], ['v3a-btn v3a-btn--d', 'Huỷ đặt chỗ'],
    ])
  })
  it('below 768 px the buttons fill the row on one line each, the primary one growing more', () => {
    expect(phoneRules).toMatch(/\.v3a-actions--pay>\.v3a-btn\{[^}]*flex:1 1 auto;[^}]*white-space:nowrap/)
    expect(phoneRules).toMatch(/\.v3a-actions--pay>\.v3a-btn--p\{flex-grow:2\}/)
  })
  it('on one row "Huỷ đặt chỗ" stands left and "Hoàn tất thanh toán" right (jade, 22/12); only the button moves, not the open cancel form', () => {
    expect(css).toMatch(/@media \(min-width:355px\) and \(max-width:767px\)\{\.v3a-actions--pay>\.v3a-btn--d\{order:-1\}\}/)
    expect(css.match(/v3a-actions--pay/g)).toHaveLength(4)
  })
})
