/**
 * Experience form (screens 32/33), jade 22/12: a description of 8 characters showed the raw zod JSON
 * ([ { "code": "too_small", ... } ]) in the toast. The workshop now reads a Vietnamese sentence that names the field,
 * sees it at the field before sending, and "Thử lại" sends what is in the form now, not what failed.
 */
import { readFileSync } from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository } from '@/lib/demo/json-repository'
import { createExperience, type ExperienceError } from '@/lib/prf/experience-service'
import { DESCRIPTION_MAX, DESCRIPTION_MIN, descriptionProblem } from '@/lib/prf/experience-errors'
import { userMessage } from '@/lib/prf/user-message'
import { createToastStore } from '@/app/ui-v3/toast-store'
import ExperienceFormBody from '@/app/provider/[providerId]/experiences/ExperienceFormBody'
import { emptyContentForm } from '@/lib/prf/experience-content-form'

;(globalThis as { React?: typeof React }).React = React // classic JSX runtime under Vitest
const session = DEMO_IDENTITIES.provider
const image = (category: string) => ({ url: 'https://example.invalid/a.jpg', category, media_type: 'image/jpeg', file_size_bytes: 1000, width_px: 1600, height_px: 1200 })
const valid = () => ({
  name: 'Nặn gốm thủ công', description: 'Nặn cốc trên bàn xoay.', categories: ['Workshop/Hands-on'], duration_minutes: 90, price_per_person: 150000,
  max_participants: 25, notice_period_hours: 24, experience_location_address: 'Bát Tràng', cancellation_policy: { rules: [] },
  slots: [{ start: '09:00' }], images: [image('Activity'), image('Space'), image('Product')],
})
const refusal = async (change: Record<string, unknown>) => {
  const error = await createExperience(session, { ...valid(), ...change } as never).then(() => null, (cause: ExperienceError) => cause)
  expect(error, 'the save is refused').not.toBeNull()
  expect(error!.statusCode).toBe(400)
  expect(error!.message).not.toMatch(/[[\]{}]|"code"|too_small|too_big|invalid_type|must contain|Required|Expected/)
  return error!.message
}

describe('the server names the field in Vietnamese, never raw zod output', () => {
  beforeEach(() => demoRepository().reset())
  it.each([
    ['short description', { description: 'hi hello' }, 'Mô tả cần ít nhất 10 ký tự.'],
    ['long description', { description: 'a'.repeat(3001) }, 'Mô tả tối đa 3.000 ký tự.'],
    ['missing description', { description: undefined }, 'Mô tả chưa được điền.'],
    ['empty name', { name: '' }, 'Tên trải nghiệm chưa được điền.'],
    ['long name', { name: 'a'.repeat(256) }, 'Tên trải nghiệm tối đa 255 ký tự.'],
    ['price 0', { price_per_person: 0 }, 'Giá mỗi khách phải lớn hơn 0.'],
    ['price not a number (NaN is null in JSON)', { price_per_person: null }, 'Giá mỗi khách chưa được điền.'],
    ['price as text', { price_per_person: 'abc' }, 'Giá mỗi khách phải là số.'],
    ['duration with decimals', { duration_minutes: 90.5 }, 'Thời lượng mỗi ca phải là số nguyên.'],
    ['negative notice', { notice_period_hours: -1 }, 'Số giờ đặt trước không được nhỏ hơn 0.'],
    ['discount over 100', { group_discounts: [{ pax_threshold: 10, discount_percentage: 120 }] }, 'Giảm giá theo đoàn chưa hợp lệ.'],
    ['too few images', { images: [image('Activity')] }, 'Cần ít nhất 3 ảnh.'],
  ])('%s', async (_label, change, message) => {
    expect(await refusal(change)).toBe(message)
  })

  it('several fields: one sentence each, readable in the toast', async () => {
    const text = userMessage(await refusal({ description: 'hi hello', price_per_person: 0 }))
    expect(text).toBe('Mô tả cần ít nhất 10 ký tự. Giá mỗi khách phải lớn hơn 0.')
  })

  it('an image error keeps its own message, which the form translates', async () => {
    const message = await refusal({ images: [{ ...image('Activity'), width_px: 100 }, image('Space'), image('Product')] })
    expect(userMessage(message)).toMatch(/^Ảnh cần rộng ít nhất \d+ px\.$/)
  })

  it('userMessage never shows JSON, whatever sends it', () => {
    expect(userMessage('[ { "code": "too_small", "path": [ "description" ] } ]', 'Đã có lỗi xảy ra')).toBe('Đã có lỗi xảy ra')
    expect(userMessage('{"code":"x; y"}', 'Đã có lỗi xảy ra')).toBe('Đã có lỗi xảy ra')
  })
})

describe('the form shows the problem at the field', () => {
  it('uses the same limits as the server', () => {
    expect([DESCRIPTION_MIN, DESCRIPTION_MAX]).toEqual([10, 3000])
    expect(descriptionProblem('hi hello')).toBe('Mô tả cần ít nhất 10 ký tự.')
    expect(descriptionProblem('a'.repeat(10))).toBe('')
    expect(descriptionProblem('a'.repeat(3000))).toBe('')
    expect(descriptionProblem('a'.repeat(3001))).toBe('Mô tả tối đa 3.000 ký tự.')
  })

  const body = (descriptionError?: string) => {
    const none = () => {}
    const formData = { name: 'x', categories: ['Combo'], category_other: null, duration_minutes: 90, price_per_person: 1, max_participants: 1, notice_period_hours: 24, experience_location_address: '', cancellation_rules_text: '', description: 'hi hello' }
    return renderToStaticMarkup(React.createElement(ExperienceFormBody, { formData, setFormData: none, images: [], setImages: none, setUploading: none, content: emptyContentForm(), setContent: none,
      slots: [], setSlots: none, slotMode: 'create', policy: { rules: [] }, group: [], special: [], onPolicy: none, onGroup: none, onSpecial: none, craftLine: '', showExtraErrors: false, descriptionError } as never))
  }
  it('the message sits right under the Mô tả box and marks it', () => {
    const html = body('Mô tả cần ít nhất 10 ký tự.')
    expect(html).toMatch(/<textarea id="experience-description"[^>]*aria-invalid="true"[^>]*>hi hello<\/textarea><span[^>]*role="alert"[^>]*>Mô tả cần ít nhất 10 ký tự\.<\/span>/)
    expect(body()).not.toContain('aria-invalid="true"')
  })
  it('the add page checks before sending and moves to the field; the edit page adds no minimum the server does not have', () => {
    const add = readFileSync('src/app/provider/[providerId]/experiences/new/page.tsx', 'utf8')
    expect(add.indexOf('descriptionProblem(formData.description)')).toBeGreaterThan(-1)
    expect(add).toContain("getElementById('experience-description')?.focus()")
    expect(readFileSync('src/app/provider/[providerId]/experiences/[experienceId]/edit/page.tsx', 'utf8')).not.toContain('descriptionProblem')
  })
})

describe('"Thử lại"', () => {
  it.each(['new/page.tsx', '[experienceId]/edit/page.tsx'])('%s: sends the form as it is now, and a new failure replaces the old toast', page => {
    const source = readFileSync(`src/app/provider/[providerId]/experiences/${page}`, 'utf8')
    expect(source).toContain('saveAgain.current = () => { void save() }') // set again on every render
    expect(source).toContain('onRetry: retry ? () => saveAgain.current() : undefined')
    expect(source).toMatch(/toast\.dismiss\(failureToast\.current\)\s+failureToast\.current = toast\.error\(/)
  })
  it('dismissing the last failure before showing the next one leaves one toast', () => {
    const store = createToastStore()
    let last = 0
    for (const detail of ['Lỗi 1', 'Lỗi 2', 'Lỗi 3']) { store.dismiss(last); last = store.error('Chưa lưu được thay đổi', { detail }) }
    expect(store.getSnapshot().map(item => item.detail)).toEqual(['Lỗi 3'])
  })
})
