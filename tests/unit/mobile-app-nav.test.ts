import { describe, expect, it } from 'vitest'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import type { SessionContext } from '../../src/lib/auth/session'
import { activeTab, mobilePage, mobileTabs } from '../../src/app/components/nav/mobile-nav'
import { MobileTabs } from '../../src/app/components/nav/MobileNav'
import { accountLinks, navItems } from '../../src/app/components/nav/nav-model'

// Phone frame of the approved mobile mockup (01/01): bottom tabs per role, green top bar, full-screen pages without tabs.
const session = (extra: Partial<SessionContext>) => ({ authenticated: true, role: null, userId: 'u1', agencyId: null, providerId: null, adminType: null, mustChangePassword: false, ...extra }) as unknown as SessionContext
const agency = session({ role: 'Tour_Agency', agencyId: 'a1' } as Partial<SessionContext>)
const provider = session({ role: 'Local_Provider', providerId: 'p1' } as Partial<SessionContext>)
const hdt = session({ role: 'ADMIN', adminType: 'HDT' } as Partial<SessionContext>)
const ubnd = session({ role: 'ADMIN', adminType: 'UBND' } as Partial<SessionContext>)
const guest = session({ authenticated: false } as Partial<SessionContext>)
const labels = (s: SessionContext) => mobileTabs(s).map(tab => tab.label)

describe('bottom tabs per role', () => {
  it('shows the tabs of the approved mockup', () => {
    expect(labels(agency)).toEqual(['Khám phá', 'Đặt chỗ', 'Ghép tour AI', 'Tin nhắn', 'Tài khoản'])
    expect(labels(provider)).toEqual(['Tổng quan', 'Đặt chỗ', 'Trải nghiệm', 'Tin nhắn', 'Tài khoản'])
    expect(labels(guest)).toEqual(['Khám phá', 'Làng nghề', 'Đăng nhập'])
    expect(labels(hdt)).toEqual(['Tổng quan', 'Duyệt hồ sơ', 'Tài khoản'])
  })
  it('sends each admin type to its own review list', () => {
    expect(mobileTabs(ubnd)[1].href).toBe('/admin/providers')
    expect(mobileTabs(hdt)[1].href).toBe('/admin/agencies')
  })
  it('selects the tab of the page, detail pages included', () => {
    expect(activeTab(mobileTabs(agency), '/agency/a1/bookings/b1')).toBe('/agency/a1/bookings')
    expect(activeTab(mobileTabs(agency), '/agency/a1/schedule')).toBe('/agency/a1/bookings')
    expect(activeTab(mobileTabs(agency), '/agency/a1')).toBe('/account')
    expect(activeTab(mobileTabs(provider), '/provider/p1/experiences/new')).toBe('/provider/p1/experiences')
    expect(activeTab(mobileTabs(hdt), '/admin/users')).toBe('/admin/users')
  })
  it('a temporary password keeps the shared header: no tabs', () => {
    const forced = { ...agency, mustChangePassword: true } as SessionContext
    expect(mobileTabs(forced)).toEqual([])
    expect(mobilePage('/account', forced).top).toBe('header')
  })
  // The phone menu button goes away, so nothing that was in the menu may be lost (jade's brief, 01/01).
  it('every menu link stays reachable without the menu button', () => {
    for (const s of [agency, provider, hdt, ubnd]) {
      const reach = new Set(mobileTabs(s).map(tab => tab.href))
      const from = ['/explore', '/account', '/admin', '/agency/a1/bookings', '/provider/p1/dashboard']
      for (const path of from) { const page = mobilePage(path, s); if (page.actions?.includes('calendar')) reach.add('/agency/a1/schedule'); if (page.actions?.includes('avatar')) reach.add('/account') }
      for (const item of navItems(s)) expect(reach, item.href).toContain(item.href)
      expect(reach).toContain('/account')
    }
    // "Doanh nghiệp của tôi" and "Đăng xuất" are on /account.
    expect(accountLinks(agency).map(link => link.href)).toContain('/account')
    const account = readFileSync('src/app/auth-v3/AccountView.tsx', 'utf8')
    expect(account).toContain('businessHref={account?.business_href}')
    expect(account).toContain('<LogoutButton />')
  })
})

describe('top bar and full-screen pages', () => {
  it('list pages have tabs; detail, payment and forms have a back arrow and no tabs', () => {
    expect(mobilePage('/agency/a1/bookings', agency)).toMatchObject({ top: 'bar', title: 'Lịch sử đặt chỗ', tabs: true })
    expect(mobilePage('/agency/a1/bookings/b1', agency)).toMatchObject({ back: '/agency/a1/bookings', tabs: false, bookingId: 'b1' })
    expect(mobilePage('/provider/p1/bookings/new', provider)).toMatchObject({ title: 'Tạo đặt chỗ', back: '/provider/p1/bookings', tabs: false })
    expect(mobilePage('/explore/experiences/x1', agency)).toMatchObject({ top: 'own', tabs: false })
    expect(mobilePage('/account', agency, 'password')).toMatchObject({ title: 'Đổi mật khẩu', back: '/account', tabs: false })
  })
  it('Ghép tour AI keeps its own layout and the shared header', () => {
    expect(mobilePage('/ai-matching', agency)).toEqual({ top: 'header', tabs: false })
  })
  it('another organisation\'s page keeps the shared header', () => {
    expect(mobilePage('/agency/other/bookings', agency).top).toBe('header')
  })
})

describe('rendered tabs', () => {
  it('marks the current tab, counts unread messages, and hides with a class', () => {
    const html = renderToStaticMarkup(h(MobileTabs, { session: agency, pathname: '/messages', unread: 2, hidden: true }))
    expect(html).toMatch(/<nav class="m-tabs m-tabs--hidden" aria-label="Menu chính"/)
    expect(html).toMatch(/aria-current="page"[^>]*href="\/messages"|href="\/messages"[^>]*aria-current="page"/)
    expect(html).toContain('aria-label="Tin nhắn, 2 tin chưa đọc"')
  })
})

describe('mobile-app.css', () => {
  const css = readFileSync('src/app/mobile-app.css', 'utf8')
  it('changes nothing from 768 px: outside the phone query it only hides the phone parts', () => {
    const outside = css.replace(/\/\*[\s\S]*?\*\//g, '').split('@media (max-width: 767px)')[0].trim()
    expect(outside).toMatch(/^\.m-top[^{]*\{ display: none !important; \}$/)
  })
  it('the tabs slide away in 180 ms, come back on focus and do not animate under reduced motion', () => {
    expect(css).toMatch(/\.m-tabs \{[^}]*transition: transform 180ms/)
    expect(css).toMatch(/\.m-tabs--hidden:not\(:focus-within\) \{ transform: translateY\(100%\); \}/)
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{ \.m-tabs \{ transition: none; \}/)
  })
  it('keeps the bars clear of the notch and the home bar', () => {
    expect(css).toContain('env(safe-area-inset-top)')
    expect(css).toContain('env(safe-area-inset-bottom)')
  })
})
