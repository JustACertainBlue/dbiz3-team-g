import { describe, expect, it, vi } from 'vitest'
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }))
import React from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import CreateBookingForm from '@/app/provider/[providerId]/bookings/new/CreateBookingForm'
import { remoteListState } from '@/app/ui-v3/combobox-logic'

// Xưởng H8 #4 (Khánh Linh, 08/12): company searched on the server, experience locked until a company is chosen, new sentence, price in ₫.
const experience = { experience_id: 'e1', name: 'Nặn gốm', duration_minutes: 60, max_participants: 12, price_per_person: 200000, conditions: { notice_period: 24, cancellation_policy: { a: 1 } }, rules: [] }
const experience2 = { ...experience, experience_id: 'e2', name: 'Đan mây' }
const hours = [1, 2, 3, 4, 5, 6].map(weekday => ({ weekday, local_start: '08:00:00', local_end: '17:00:00' }))
const slots = [{ experience_id: 'e1', start: '09:00', end: '10:00', label: 'Ca sáng', weekdays: [1, 2, 3, 4, 5, 6] }]
const NOW = '2026-11-30T08:00:00+07:00'
const agency = { agency_id: 'a1', company_name: 'Công ty A' }
const render = (props: Record<string, unknown> = {}) => renderToStaticMarkup(React.createElement(CreateBookingForm, {
  providerId: 'p1', experiences: [experience, experience2], slots, availability: { hours, bookings: [], nowIso: NOW }, ...props,
} as never))
const tag = (markup: string, id: string) => markup.match(new RegExp(`<(?:input|select|button)[^>]*id="${id}"[^>]*>`))?.[0] ?? ''

describe('company box', () => {
  it('is a combobox with the placeholder "Tìm công ty lữ hành", enabled even when no company is known', () => {
    const markup = render()
    expect(tag(markup, 'ag')).toContain('role="combobox"'); expect(tag(markup, 'ag')).toContain('placeholder="Tìm công ty lữ hành"'); expect(tag(markup, 'ag')).not.toContain('disabled')
    expect(markup).not.toContain('đã trò chuyện')
  })
  it('opens with the company of the link or the request card already chosen', () => {
    expect(render({ initialAgency: agency })).toContain('value="Công ty A"')
  })
  it('asks the server: /api/bkg/agencies?q=, no list of companies is passed to the page', () => {
    const source = readFileSync('src/app/provider/[providerId]/bookings/new/CreateBookingForm.tsx', 'utf8')
    expect(source).toContain('/api/bkg/agencies?q=')
    expect(source).toContain('loadOptions=')
    expect(source).not.toMatch(/agencies\??:/)
    expect(source).toContain('Chưa có công ty lữ hành nào')
  })
  it('the list state: nothing yet, options, empty list, nothing for the text, error', () => {
    expect(remoteListState({ loaded: false, failed: false, text: '', count: 0 })).toBe('pending')
    expect(remoteListState({ loaded: true, failed: false, text: '', count: 20 })).toBe('options')
    expect(remoteListState({ loaded: true, failed: false, text: '', count: 0 })).toBe('empty')
    expect(remoteListState({ loaded: true, failed: false, text: 'zz', count: 0 })).toBe('none')
    expect(remoteListState({ loaded: true, failed: true, text: '', count: 0 })).toBe('error')
  })
})

describe('experience box', () => {
  it('no company yet: disabled, "Chọn công ty lữ hành trước", nothing chosen', () => {
    const markup = render()
    expect(tag(markup, 'ex')).toContain('disabled')
    expect(markup).toMatch(/<select[^>]*id="ex"[\s\S]*?<option value="" selected="">Chọn công ty lữ hành trước<\/option>/)
    expect(markup).not.toMatch(/<option value="e1" selected/)
  })
  it('a company chosen: enabled, "Chọn trải nghiệm" first and selected, the workshop experiences follow', () => {
    const markup = render({ initialAgency: agency })
    expect(tag(markup, 'ex')).not.toContain('disabled')
    expect(markup).toMatch(/<select[^>]*id="ex"[\s\S]*?<option value="" selected="">Chọn trải nghiệm<\/option><option value="e1">Nặn gốm<\/option><option value="e2">Đan mây<\/option>/)
  })
  it('opened from a request card: company and experience are chosen', () => {
    const markup = render({ initialAgency: agency, initial: { experienceId: 'e2', date: '2026-12-01', time: '09:00', guests: '5' } })
    expect(markup).toMatch(/<option value="e2" selected="">Đan mây<\/option>/)
  })
  it('changing the company keeps the experience (the company handler only sets the company)', () => {
    const source = readFileSync('src/app/provider/[providerId]/bookings/new/CreateBookingForm.tsx', 'utf8')
    expect(source).toMatch(/onChange=\{setAgencyId\}/)
  })
})

describe('day, time, guests and the button wait for an experience', () => {
  it('none chosen: date, time, guests and "Tạo và giữ chỗ" are disabled, no day note, no price default', () => {
    const markup = render({ initialAgency: agency })
    for (const id of ['dt', 'tm', 'gs']) expect(tag(markup, id), id).toContain('disabled')
    expect(markup).toMatch(/<button[^>]*type="submit"[^>]*disabled=""[^>]*>Tạo và giữ chỗ<\/button>/) // H27: the real hold once a time is chosen (was "… 72 giờ")
    expect(markup).not.toContain('Ngày này xưởng còn trống'); expect(markup).not.toContain('Không còn ngày trống')
    expect(tag(markup, 'pp')).toContain('value=""')
  })
  it('chosen: they are enabled and the price and the day follow the experience', () => {
    const markup = render({ initialAgency: agency, initial: { experienceId: 'e1' } })
    for (const id of ['dt', 'tm', 'gs']) expect(tag(markup, id), id).not.toContain('disabled')
    expect(markup).toContain('Ngày này xưởng còn trống')
    expect(tag(markup, 'pp')).toContain('value="200.000"')
  })
})

describe('sentence and price', () => {
  it('the sentence under the conditions box is the corrected one', () => {
    const markup = render({ initialAgency: agency, initial: { experienceId: 'e1' } })
    expect(markup).toContain('Công ty lữ hành thấy nội dung này ở chi tiết đặt chỗ.')
    expect(markup).not.toContain('cùng thông báo giữ chỗ')
  })
  it('"Giá mỗi khách" shows 200.000 with ₫ inside, like the experience form', () => {
    const markup = render({ initialAgency: agency, initial: { experienceId: 'e1' } })
    expect(markup).toMatch(/<span class="v3h3-unit"><input id="pp"[^>]*inputMode="numeric"[^>]*value="200.000"[^>]*\/><span class="v3h3-unit__sfx" aria-hidden="true">₫<\/span>/)
  })
  it('a typed price keeps digits only and feeds the total', () => {
    const markup = render({ initialAgency: agency, initial: { experienceId: 'e1', guests: '10', perGuest: '250000', discount: '0' } })
    expect(markup).toContain('value="250.000"'); expect(markup).toContain('2.500.000')
  })
})

describe('the page', () => {
  const page = readFileSync('src/app/provider/[providerId]/bookings/new/page.tsx', 'utf8')
  it('does not read agencies or chats to build a list', () => {
    expect(page).not.toContain('chattedAgencies'); expect(page).not.toMatch(/\.all\(/)
  })
})
