import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { SessionContext } from '@/lib/auth/session'
import AppHeader from '@/app/components/header/AppHeader'
import { chatActions, listPreview } from '@/app/messages/chat-view'
import CreateBookingForm from '@/app/provider/[providerId]/bookings/new/CreateBookingForm'

;(globalThis as { React?: typeof React }).React = React
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => '/messages' }))

// H19 A (design 12/12, screen 10-tin-nhan-toan-man-xuong / -cong-ty): full-screen messages for both roles.
const base: SessionContext = {
  authenticated: true, userId: 'u-1', role: null, adminType: null, agencyId: null, providerId: null,
  assignedVillageId: null, permissions: [], dataScope: null,
}
const provider: SessionContext = { ...base, role: 'Local_Provider', providerId: 'pv-1' }
const agency: SessionContext = { ...base, role: 'Tour_Agency', agencyId: 'ag-1' }
const css = readFileSync('src/app/messages/chat-v9.css', 'utf8')
const shell = readFileSync('src/app/shell.css', 'utf8')

describe('H19 A1: the nav spans the full width only on /messages', () => {
  it('both roles get hab-nav--full on /messages and never elsewhere', () => {
    for (const session of [provider, agency]) {
      expect(renderToStaticMarkup(React.createElement(AppHeader, { session, pathname: '/messages' }))).toContain('hab-nav--full')
      expect(renderToStaticMarkup(React.createElement(AppHeader, { session, pathname: '/explore' }))).not.toContain('hab-nav--full')
    }
    expect(renderToStaticMarkup(React.createElement(AppHeader, { session: provider, pathname: '/provider/pv-1/bookings' }))).not.toContain('hab-nav--full')
  })
  it('the full nav has no frame: padding 0 24px 0 16px', () => {
    expect(shell).toMatch(/\.hab-nav--full\s*\{[^}]*padding:\s*0 24px 0 16px/)
  })
})

describe('H19 A2/A4/A5: grid, own scroll areas, narrow screens', () => {
  it('360px list + rest, full height under the nav, no 1100px frame', () => {
    expect(css).toMatch(/\.ch9\.ch9--full\s*\{[^}]*grid-template-columns:\s*360px minmax\(0, 1fr\)/)
    expect(css).toMatch(/\.ch9\.ch9--full\s*\{[^}]*height:\s*calc\(100dvh - var\(--nav-h\)\)/)
    expect(css).toMatch(/\.ch9\.ch9--full\s*\{[^}]*max-width:\s*none/)
  })
  it('bubbles at most 620px / 70%', () => {
    expect(css).toMatch(/\.ch9--full \.ch9-row\s*\{[^}]*max-width:\s*min\(620px, 70%\)/)
  })
  it('below 900px: list or thread, one at a time (is-thread)', () => {
    expect(css).toMatch(/@media \(max-width: 899px\)\s*\{[^@]*\.ch9--full\.is-thread \.ch9-list[^}]*display:\s*none/)
    expect(readFileSync('src/app/messages/page.tsx', 'utf8')).toMatch(/ch9 ch9--full/)
  })
})

describe('H19 A3: header buttons', () => {
  it('workshop: "Tạo đặt chỗ" opens the form for this chat (company and experience locked by the page)', () => {
    expect(chatActions(provider, 'Active', { chatSessionId: 'c-1', experienceId: 'e-1' }))
      .toEqual([{ key: 'create_booking', label: 'Tạo đặt chỗ', href: '/provider/pv-1/bookings/new?chat=c-1' }])
  })
  it('company: "Xem trải nghiệm" of the chat; nothing when the chat has no experience', () => {
    expect(chatActions(agency, 'Active', { chatSessionId: 'c-1', experienceId: 'e-1' }))
      .toEqual([{ key: 'view_experience', label: 'Xem trải nghiệm', href: '/explore/experiences/e-1' }])
    expect(chatActions(agency, 'Active', { chatSessionId: 'c-1', experienceId: '' })).toEqual([])
  })
  it('list preview: own last message starts with "Bạn: "', () => {
    expect(listPreview({ last_message_preview: 'Xưởng nhận đoàn ca sáng được ạ.', last_message_mine: true })).toBe('Bạn: Xưởng nhận đoàn ca sáng được ạ.')
    expect(listPreview({ last_message_preview: 'Cảm ơn xưởng!', last_message_mine: false })).toBe('Cảm ơn xưởng!')
    expect(listPreview({ last_message_preview: 'Bạn đã tạo đặt chỗ', last_message_mine: true, last_message_kind: 'Booking Update' })).toBe('Bạn đã tạo đặt chỗ')
    expect(listPreview({})).toBe('')
  })
})

describe('H19 C: the create form with locked company and experience', () => {
  const experiences = [
    { experience_id: 'e-1', name: 'Khâu nón lá mini', duration_minutes: 90, max_participants: 20, price_per_person: 199500, conditions: { notice_period: 24, cancellation_policy: { a: 1 } } },
    { experience_id: 'e-2', name: 'Vẽ tranh lên nón', duration_minutes: 60, max_participants: 10, price_per_person: 150000, conditions: { notice_period: 24, cancellation_policy: { a: 1 } } },
  ]
  const render = (props: Record<string, unknown>) => renderToStaticMarkup(React.createElement(CreateBookingForm as never, {
    providerId: 'pv-1', experiences, initialAgency: { agency_id: 'ag-1', company_name: 'Công ty Lữ hành Mây Ngàn' }, ...props,
  }))

  it('from a request: company and experience are read-only text, the request note is shown for reference', () => {
    const html = render({ locked: { agency: true, experience: true }, requestNote: 'Đoàn học sinh lớp 8.', requestMessageId: 'm-1', initial: { experienceId: 'e-1', date: '2026-10-31', time: '09:00', guests: '12' } })
    expect(html).toContain('data-locked="agency"')
    expect(html).toContain('data-locked="experience"')
    expect(html).toContain('Công ty Lữ hành Mây Ngàn')
    expect(html).toContain('Khâu nón lá mini')
    expect(html).not.toMatch(/<select[^>]*id="ex"/)
    expect(html).toContain('Đoàn học sinh lớp 8.')
    expect(html).toContain('value="12"')
  })
  it('from the chat header without an experience: only the company is locked', () => {
    const html = render({ locked: { agency: true, experience: false } })
    expect(html).toContain('data-locked="agency"')
    expect(html).not.toContain('data-locked="experience"')
    expect(html).toMatch(/<select[^>]*id="ex"/)
  })
  it('from "Lịch sử đặt chỗ": nothing locked', () => {
    const html = render({ initialAgency: undefined })
    expect(html).not.toContain('data-locked')
  })
})
