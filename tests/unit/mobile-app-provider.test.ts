// Phone layout, workshop screens (approved mockup of 01/01/2027).
import React from 'react'
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { EXPERIENCE_STEPS, StepProgress, StepButtons } from '../../src/app/provider/[providerId]/experiences/ExperienceSteps'
import ExperienceFormBody from '../../src/app/provider/[providerId]/experiences/ExperienceFormBody'
import { mobilePage } from '../../src/app/components/nav/mobile-nav'
import { emptyContentForm } from '../../src/lib/prf/experience-content-form'

const noop = () => {}
const root = 'src/app/provider/[providerId]'

describe('experience form by steps', () => {
  it('has seven steps; the last one holds the policy and the questions', () => {
    expect(EXPERIENCE_STEPS).toHaveLength(7)
    const html = renderToStaticMarkup(React.createElement('div', null, React.createElement(ExperienceFormBody, {
      formData: { name: '', categories: [], category_other: null, duration_minutes: 60, price_per_person: 1, max_participants: 1, notice_period_hours: 24, experience_location_address: '', cancellation_rules_text: '', description: '' },
      setFormData: noop, images: [], setImages: noop, setUploading: noop, content: emptyContentForm(), setContent: noop, slots: [], setSlots: noop, slotMode: 'create',
      policy: { rules: [] }, group: [], special: [], onPolicy: noop, onGroup: noop, onSpecial: noop,
    })))
    // One top-level section per step plus the questions: the phone rules count children.
    let depth = 0, top = 0
    for (const tag of html.match(/<\/?section\b/g) ?? []) { if (tag === '<section') { if (depth === 0) top += 1; depth += 1 } else depth -= 1 }
    expect(top).toBe(8)
  })
  it('shows the step, and saves from any step only when editing', () => {
    const make = (step: number, canSave: boolean) => renderToStaticMarkup(React.createElement(StepProgress, { step, canSave, disabled: false }))
    expect(make(5, false)).toContain('Bước 5 trên 7')
    expect(make(5, false)).toContain('Giá và ca')
    expect(make(5, false)).not.toContain('type="submit"')
    expect(make(5, true)).toContain('type="submit"')
    expect(make(7, true)).not.toContain('type="submit"') // the bottom bar has it
  })
  it('goes back from step 2 and continues until step 6', () => {
    const make = (step: number) => renderToStaticMarkup(React.createElement(StepButtons, { step, onBack: noop, onNext: noop }))
    expect(make(1)).not.toContain('Quay lại')
    expect(make(1)).toContain('Tiếp tục')
    expect(make(7)).toContain('Quay lại')
    expect(make(7)).not.toContain('Tiếp tục')
  })
})

describe('workshop screens', () => {
  it('greets the workshop in the bar of Tổng quan only', () => {
    const session = { authenticated: true, role: 'Local_Provider', providerId: 'p1' } as never
    expect(mobilePage('/provider/p1/dashboard', session).greet).toBe(true)
    expect(mobilePage('/provider/p1/bookings', session).greet).toBeUndefined()
  })
  it('keeps company and experience read-only when the form comes from the chat, and lets the rest be edited', () => {
    const form = readFileSync(`${root}/bookings/new/CreateBookingForm.tsx`, 'utf8')
    expect(form.match(/data-locked="/g)).toHaveLength(2)
    expect(form).toContain('Bớt một khách')
    expect(form).toContain('Thêm một khách')
  })
  it('says when "Đoàn đã đến" opens', () => {
    expect(readFileSync(`${root}/bookings/[bookingId]/BookingActionsBar.tsx`, 'utf8')).toContain('Nút mở lúc')
  })
})
