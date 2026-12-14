/**
 * Issue #208 — EXP070 Edit Experience shows the "Experience location address" input
 * (screen-spec-EXP070.md:40, §3 #14: `experience_location_address` — F-PROFILE-06, String; Optional for Update),
 * with the create form's checks (required text, at most 500 characters as ExperienceCreateSchema). Since H17 (decision 09/12,
 * deviation row 52 on SR-003 / BR-014) it is never locked: each Booking keeps its own address in conditions_snapshot.
 */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import ExperienceLocationField from '@/app/provider/[providerId]/experiences/ExperienceLocationField'

const render = () => renderToStaticMarkup(createElement(ExperienceLocationField, {
  value: 'Thôn 1, Bát Tràng, Gia Lâm', onChange: () => {},
}))
const input = (html: string) => html.match(/<input[^>]*>/)![0]

describe('#208 | EXP070 §3 #14 Experience location address', () => {
  it('no active booking: an editable, required text input of at most 500 characters, labelled', () => {
    const html = render()
    expect(html).toContain('Địa điểm tổ chức')
    expect(input(html)).toMatch(/type="text"/)
    expect(input(html)).toMatch(/\srequired=""/)
    expect(input(html)).toMatch(/maxLength="500"/i)
    expect(input(html)).toContain('value="Thôn 1, Bát Tràng, Gia Lâm"')
    expect(input(html)).not.toMatch(/disabled/)
    expect(html).not.toContain('Đang khóa')
  })

  it('H17: the field takes no lock (an On hold/Booked booking keeps its own address)', () => {
    const src = readFileSync('src/app/provider/[providerId]/experiences/ExperienceLocationField.tsx', 'utf8')
    expect(src).not.toMatch(/locked|disabled/)
  })

  // Mockup v3 (approved, screen 32): both forms render their sections through ExperienceFormBody; the requirement is unchanged.
  it('the EXP070 page renders the field from the loaded value, with no lock (H17)', () => {
    const body = readFileSync('src/app/provider/[providerId]/experiences/ExperienceFormBody.tsx', 'utf8')
    expect(body).toMatch(/<ExperienceLocationField\b[^>]*value=\{formData\.experience_location_address\}/)
    expect(body).not.toMatch(/<ExperienceLocationField\b[^>]*locked=/)
    const page = readFileSync('src/app/provider/[providerId]/experiences/[experienceId]/edit/page.tsx', 'utf8')
    expect(page).not.toContain('hasActiveBookings')
  })
})
