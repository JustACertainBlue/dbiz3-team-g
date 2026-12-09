/**
 * Xưởng E2 (screen 32): "Các ca trong ngày" is an editor, not a read-only list. Written before the change.
 * Time picker for the start, end and name derived from "Thời lượng mỗi ca", trash icon per slot, "Thêm ca", locked slots
 * explain why, empty state per mode, client-side checks (the server decides: experience-slots.ts).
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

;(globalThis as { React?: typeof React }).React = React
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), useParams: () => ({ providerId: 'p1' }) }))

import ExperienceFormBody from '@/app/provider/[providerId]/experiences/ExperienceFormBody'
import { emptyContentForm } from '@/lib/prf/experience-content-form'
import { slotEnd, slotProblem } from '@/lib/prf/slot-times'

const base = 'src/app/provider/[providerId]/experiences'
const noop = () => {}
const line = (start: string, extra: Record<string, unknown> = {}) => ({ label: '', start, end: '', weekdays: [1], ...extra })
const body = (slots: unknown[], mode: 'create' | 'edit' = 'edit', duration = 120) => renderToStaticMarkup(React.createElement(ExperienceFormBody, {
  formData: { name: 'Nặn gốm', categories: ['Sightseeing'], category_other: null, duration_minutes: duration, price_per_person: 150000, max_participants: 12, notice_period_hours: 24, experience_location_address: 'Bát Tràng', cancellation_rules_text: '', description: 'Mô tả đủ dài.' },
  setFormData: noop, hasActiveBookings: false, images: [], setImages: noop, setUploading: noop, content: emptyContentForm(), setContent: noop,
  slots, setSlots: noop, slotMode: mode, policy: { rules: [] }, group: [], special: [], onPolicy: noop, onGroup: noop, onSpecial: noop, craftLine: '',
} as never))

describe('slot times (client helpers)', () => {
  it('end = start + duration', () => { expect(slotEnd('09:00', 120)).toBe('11:00'); expect(slotEnd('13:30', 45)).toBe('14:15') })
  it('accepts a valid list', () => { expect(slotProblem(['09:00', '13:00'], 120)).toBeNull(); expect(slotProblem(['09:00', '11:00'], 120)).toBeNull() })
  it('refuses duplicates, overlaps, an empty time and a slot that runs past midnight', () => {
    expect(slotProblem(['09:00', '09:00'], 120)).toMatch(/trùng/)
    expect(slotProblem(['09:00', '10:00'], 120)).toMatch(/chồng/)
    expect(slotProblem(['09:00', ''], 120)).toMatch(/giờ bắt đầu/)
    expect(slotProblem(['23:00'], 120)).toMatch(/nửa đêm/)
  })
})

describe('slot editor', () => {
  const markup = body([line('09:00'), line('14:00')])
  it('a time picker per slot with the start; name and end are derived from the duration', () => {
    const inputs = markup.match(/<input[^>]*type="time"[^>]*>/g) ?? []
    expect(inputs.map(tag => tag.match(/value="([^"]*)"/)?.[1])).toEqual(['09:00', '14:00'])
    expect(markup).toContain('Ca sáng'); expect(markup).toContain('Ca chiều')
    expect(markup).toContain('09:00 – 11:00'); expect(markup).toContain('14:00 – 16:00')
  })
  it('the end follows "Thời lượng mỗi ca"', () => { expect(body([line('09:00')], 'edit', 45)).toContain('09:00 – 09:45') })
  it('a ✕ icon button "Xoá ca" per slot (design 07/12), and "Thêm ca" with an icon', () => {
    expect(markup.match(/<button[^>]*aria-label="Xoá ca"[^>]*><svg/g)).toHaveLength(2)
    expect(markup).toMatch(/<button[^>]*><svg[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/svg>Thêm ca<\/button>/)
  })
  it('the read-only wording is gone', () => {
    expect(markup).not.toContain('Chỉ xem'); expect(markup).not.toContain('nhắn đội nội dung')
  })
  it('a locked slot cannot be moved or deleted, and says why', () => {
    const locked = body([line('09:00', { locked_bookings: 2 }), line('14:00')])
    const inputs = locked.match(/<input[^>]*type="time"[^>]*>/g) ?? []   // React prints value last, so match whole tags
    expect(inputs.find(tag => tag.includes('value="09:00"'))).toContain('disabled=""')
    expect(inputs.find(tag => tag.includes('value="14:00"'))).not.toContain('disabled=""')
    expect(locked).toMatch(/<button[^>]*aria-label="Xoá ca"[^>]*title="Ca 09:00 đang có 2 đoàn, không đổi được"[^>]*aria-disabled="true"/)
  })
  it('edit with no slot warns; create with no slot asks for one', () => {
    expect(body([], 'edit')).toContain('Trải nghiệm chưa có ca nào, công ty lữ hành chưa gửi được yêu cầu đặt chỗ')
    expect(body([], 'create')).toContain('Thêm ít nhất một ca')
    expect(body([line('09:00')], 'edit')).not.toContain('chưa có ca nào')
  })
  it('shows the client-side problem of the current list', () => {
    expect(body([line('09:00'), line('10:00')])).toMatch(/role="alert"[^>]*>[^<]*chồng/)
  })
})

describe('pages send the slots', () => {
  it('new page: slots are sent as { start } and at least one is required before the request', () => {
    const source = readFileSync(`${base}/new/page.tsx`, 'utf8')
    expect(source).toMatch(/slots:\s*slots\.map\(/)
    expect(source).toMatch(/slotProblem\(/)
  })
  it('edit page: slots are sent only when the list changed (an old experience without slots is not forced to get one)', () => {
    const source = readFileSync(`${base}/[experienceId]/edit/page.tsx`, 'utf8')
    expect(source).toMatch(/slots:\s*slots\.map\(/)
    expect(source).toMatch(/slotsChanged|initialSlots/)
  })
})
