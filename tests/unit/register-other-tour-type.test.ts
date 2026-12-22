// jade, 22/12: ticking "Khác" must open a box to type the tour type. The text is stored in the same list as "Other: <text>".
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { registrationSchema } from '@/lib/auth/registration-validation'
import { otherText, setOtherText, tidyTourTypes } from '@/lib/auth/tour-types'
import { accountMessage } from '@/app/auth-v3/messages'
import { tourLabel } from '@/app/auth-v3/labels'
import { tourTypes } from '@/app/admin/_v3/profile-format'
import OtherTourField from '@/app/auth-v3/OtherTourField'
import CompanyEditView from '@/app/auth-v3/CompanyEditView'
import ReviseView from '@/app/auth-v3/ReviseView'
;(globalThis as { React?: typeof React }).React = React

const input = (tour_types: string[]) => ({ full_name: 'A', email: 'a@mail.example.net', password: 'Secure123!', confirm_password: 'Secure123!', company_name: 'C', company_type: 'TMC', tax_id: '1234567890', location: { street: 's', ward: 'w', district: 'd', city_province: 'c' }, contact_information: { contact_person_name: 'c', phone_number: '0912345678' }, team_size: 1, tour_types, registration_documents: [{}] })
const refusal = (types: string[]) => { const parsed = registrationSchema.safeParse(input(types)); return parsed.success ? null : parsed.error.issues.map(issue => [issue.path.join('.'), accountMessage(issue.message)]) }
const view = (types: string[]) => renderToStaticMarkup(React.createElement(OtherTourField, { id: 'other_tour_type', types, onChange: () => {} }))

describe('"Khác" needs its text', () => {
  it('is refused without text, on its own field, in Vietnamese', () => {
    for (const types of [['Other'], ['Culinary', 'Other: ']]) expect(refusal(types)).toEqual([['other_tour_type', 'Vui lòng ghi rõ loại tour khác.']])
  })
  it('is accepted with text, up to 100 characters', () => {
    expect(refusal(['Culinary', 'Other: Du lịch tâm linh'])).toBeNull()
    expect(refusal([`Other: ${'x'.repeat(100)}`])).toBeNull()
    expect(refusal([`Other: ${'x'.repeat(101)}`])).not.toBeNull()
    expect(refusal(['Du lịch tâm linh'])).not.toBeNull()
  })
  it('the other types need no text', () => { expect(refusal(['Culinary'])).toBeNull() })
})

describe('the box', () => {
  it('opens only when "Khác" is ticked and shows what was typed', () => {
    expect(view(['Culinary'])).toBe('')
    expect(view(['Other'])).toContain('<input')
    expect(view(['Other: Du lịch tâm linh'])).toContain('value="Du lịch tâm linh"')
  })
  it('typing replaces the entry and never doubles it; spaces are tidied when sending', () => {
    const typed = setOtherText(['Culinary', 'Other'], ' Tâm linh ')
    expect(otherText(typed)).toBe(' Tâm linh ')
    expect(tidyTourTypes(typed)).toEqual(['Culinary', 'Other: Tâm linh'])
    expect(tidyTourTypes(setOtherText(typed, ''))).toEqual(['Culinary', 'Other'])
  })
})

describe('the text is shown wherever tour types are', () => {
  it('Sở (admin) and the company page', () => {
    expect(tourTypes(['Culinary', 'Other: Tâm linh'])).toBe('Ẩm thực; Khác: Tâm linh')
    expect(tourLabel('Other: Tâm linh')).toBe('Khác: Tâm linh')
    expect(tourLabel('Other')).toBe('Khác')
  })
  it('the company edit page and the resubmission form keep it', () => {
    const form = { company_name: 'X', tax_id: '0107000002', company_type: 'TMC', street: '', ward: '', district: '', city_province: '', description: '', team_size: 1, contact_person_name: 'A', phone_number: '0900000000', business_email: '', tour_types: ['Other: Tâm linh'] }
    const edit = renderToStaticMarkup(React.createElement(CompanyEditView, { form, setForm: () => {}, saving: false, hydrated: true, message: null, onSubmit: () => {}, agencyId: 'a' }))
    expect(edit.match(/type="checkbox"/g)).toHaveLength(7)
    expect(edit).toContain('value="Tâm linh"')
    const data = { comments: '', full_name: 'A', email: '', company_name: 'X', company_type: 'TMC', tax_id: '1234567890', team_size: 1, tour_types: ['Other: Tâm linh'], location: {}, contact_information: {} }
    const revise = renderToStaticMarkup(React.createElement(ReviseView as unknown as React.FC<Record<string, unknown>>, { data, setData: () => {}, files: [], setFiles: () => {}, confirmed: false, setConfirmed: () => {}, hydrated: true, busy: false, error: '', submit: () => {} }))
    expect(revise).toContain('<option value="Other: Tâm linh" selected="">Khác</option>')
    expect(revise).toContain('value="Tâm linh"')
  })
})
