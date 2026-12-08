/**
 * Xưởng H3, part 2 (screen 32): "Điểm nổi bật" with H2's HighlightsField, and the unit suffix + thousands dots in the three number boxes
 * (design 07/12: "200.000 ₫", "90 phút", "14 khách"). Written before the code.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

;(globalThis as { React?: typeof React }).React = React
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), useParams: () => ({ providerId: 'p1' }) }))

import ExperienceFormBody from '@/app/provider/[providerId]/experiences/ExperienceFormBody'
import { emptyContentForm } from '@/lib/prf/experience-content-form'
import { formatThousands, parseWholeNumber } from '@/lib/prf/number-format'

const base = 'src/app/provider/[providerId]/experiences'
const noop = () => {}
const image = (category: string, name: string) => ({ file_id: `f-${name}`, url: `/api/prf/media/${name}`, file_name: name, category, media_type: 'image/jpeg', file_size_bytes: 2_500_000, width_px: 1920, height_px: 1080 })
const body = (extra: Record<string, unknown> = {}, formExtra: Record<string, unknown> = {}) => renderToStaticMarkup(React.createElement(ExperienceFormBody, {
  formData: { name: 'Đan mây tre', categories: ['Workshop/Hands-on'], category_other: null, duration_minutes: 90, price_per_person: 200000, max_participants: 14, notice_period_hours: 24, experience_location_address: 'Phú Vinh', description: '', ...formExtra },
  setFormData: noop, hasActiveBookings: false, images: [image('Activity', 'a.jpg'), image('Space', 's.jpg'), image('Product', 'p.jpg')], setImages: noop, setUploading: noop,
  content: { ...emptyContentForm(), highlights: [{ title: 'Tự đan mây tre', sub: 'Có người hướng dẫn từng bước' }, { title: '', sub: '' }, { title: '', sub: '' }, { title: '', sub: '' }] },
  setContent: noop, slots: [{ label: '', start: '08:30', end: '', weekdays: [1] }], slotMode: 'edit',
  policy: { rules: [{ threshold_hours: 24, fee_percentage: 20 }] }, group: [], special: [], onPolicy: noop, onGroup: noop, onSpecial: noop, craftLine: '', ...extra,
} as never))

describe('number format helpers', () => {
  it('shows dots between thousands', () => {
    expect(formatThousands(200000)).toBe('200.000')
    expect(formatThousands(1234567)).toBe('1.234.567')
    expect(formatThousands(90)).toBe('90')
    expect(formatThousands(0)).toBe('')
  })
  it('reads "200.000" as 200000 and drops anything that is not a digit', () => {
    expect(parseWholeNumber('200.000')).toBe(200000)
    expect(parseWholeNumber('2a0b0.000 ₫')).toBe(200000)
    expect(parseWholeNumber('abc')).toBe(0)
    expect(parseWholeNumber('')).toBe(0)
    expect(parseWholeNumber('12,5')).toBe(125)
  })
})

describe('number boxes with a unit in the box', () => {
  const html = body()
  it('price shows 200.000 with the ₫ sign, duration "phút", capacity "khách"', () => {
    expect(html).toContain('value="200.000"')
    expect(html).toContain('value="90"')
    expect(html).toContain('value="14"')
    for (const unit of ['₫', 'phút', 'khách']) expect(html).toContain(`>${unit}</span>`)
  })
  it('the three boxes are text boxes with a numeric keypad, not type=number', () => {
    const ids = ['experience-field-4', 'experience-field-3', 'experience-field-5']
    for (const id of ids) {
      const tag = html.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`))?.[0] ?? ''
      expect(tag, id).toContain('inputMode="numeric"'); expect(tag, id).toContain('type="text"'); expect(tag, id).not.toContain('type="number"')
    }
  })
  it('locked by an active booking: the boxes stay disabled and keep the format', () => {
    const locked = body({ hasActiveBookings: true })
    expect(locked).toMatch(/<input[^>]*id="experience-field-4"[^>]*disabled=""[^>]*value="200.000"|<input[^>]*id="experience-field-4"[^>]*value="200.000"[^>]*disabled=""/)
  })
  it('saves whole numbers only: the change handler stores parseWholeNumber, not Number(text)', () => {
    const src = readFileSync(`${base}/ExperienceFormBody.tsx`, 'utf8')
    expect(src).toContain('parseWholeNumber')
    expect(src).not.toMatch(/set\(key, Number\(event\.target\.value\)\)/)
  })
})

describe('"Điểm nổi bật của trải nghiệm" uses the shared HighlightsField (view mode, pencil, four cells)', () => {
  const html = body()
  it('shows the view mode with the typed item and a pencil, no old inputs', () => {
    expect(html).toContain('Điểm nổi bật của trải nghiệm')
    expect(html).toContain('Sửa điểm nổi bật')
    expect(html).toContain('Tự đan mây tre'); expect(html).toContain('Có người hướng dẫn từng bước')
    expect(html).not.toContain('Ô 1 · Tiêu đề'); expect(html).not.toContain('Một dòng mô tả, vd')
  })
  it('the block sits after the photos and before "Giới thiệu"', () => {
    expect(html.indexOf('Ảnh</h2>') >= 0 || html.indexOf('images-title') >= 0).toBe(true)
    expect(html.indexOf('Điểm nổi bật của trải nghiệm')).toBeGreaterThan(html.indexOf('images-title'))
    expect(html.indexOf('Điểm nổi bật của trải nghiệm')).toBeLessThan(html.indexOf('Giới thiệu'))
  })
  it('imports the component of H2 and drops the old card; limits 80 / 160 come from the component', () => {
    const fields = readFileSync(`${base}/ExperienceContentFields.tsx`, 'utf8')
    const form = readFileSync(`${base}/ExperienceFormBody.tsx`, 'utf8')
    expect(form).toContain("@/app/ui-v3/HighlightsField")
    expect(fields).not.toContain('HighlightsCard')
    expect(readFileSync('src/app/ui-v3/HighlightsField.tsx', 'utf8')).toMatch(/titleMax = 80, subMax = 160/)
  })
  it('there is no computed prefill for an experience: view mode shows only what is typed', () => {
    const empty = body({ content: emptyContentForm() })
    expect(empty).toContain('Điểm nổi bật của trải nghiệm'); expect(empty).not.toContain('v3x-hl__text')
  })
})

import ExperienceUnitInput from '@/app/provider/[providerId]/experiences/ExperienceUnitInput'
describe('typing in a unit box (handler called as the browser would)', () => {
  const typed = (text: string) => {
    const got: number[] = []
    const el = ExperienceUnitInput({ id: 'x', value: 0, unit: '₫', onValue: v => got.push(v) }) as React.ReactElement<{ children: React.ReactElement<{ onChange: (e: unknown) => void }>[] }>
    el.props.children[0].props.onChange({ target: { value: text } })
    return got[0]
  }
  it('"200.000" is saved as 200000', () => expect(typed('200.000')).toBe(200000))
  it('pasted foreign text is dropped', () => { expect(typed('abc')).toBe(0); expect(typed('1x2y3')).toBe(123); expect(typed('-5')).toBe(5) })
  it('an old value is shown in the new format', () => expect(renderToStaticMarkup(React.createElement(ExperienceUnitInput, { id: 'x', value: 1500000, unit: '₫', onValue: noop }))).toContain('value="1.500.000"'))
})
