/**
 * H26 (Khánh Linh 13/12, item 3): a company's business e-mail that is fake (h21 definition, src/lib/contact/fake-contact.ts) is not
 * shown on /agency/[agencyId] to anyone but the company itself. The owner still sees the value, with a short note asking to update it;
 * the edit form is unchanged. No data is changed: the API leaves the key out of the response for every other viewer.
 */
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { filterAgencyFields, type AgencyProfileInput } from '@/lib/prf/visibility'
import CompanyProfileView from '@/app/auth-v3/CompanyProfileView'
import { agencyOwnerSession, guestSession, hdtSession, providerSession, ubndSession, SEED_IDS } from '../prf/helpers/mockSession'

;(globalThis as { React?: typeof React }).React = React

const NOTE = 'Email này chưa phải email thật, hãy cập nhật trong hồ sơ.'
const profile = (email: string): AgencyProfileInput => ({
  agency_id: SEED_IDS.agency1, agency_name: 'Công ty Du lịch Sông Hồng', company_type: 'TMC', team_size: 12,
  contact: { contact_person_name: 'Chu Nhật Minh', phone_number: '+84912345678', business_email: email },
})
const otherAgency = () => agencyOwnerSession('00000000-0000-4000-8000-0000000000aa')
const html = (data: Awaited<ReturnType<typeof filterAgencyFields>>) =>
  renderToStaticMarkup(React.createElement(CompanyProfileView, { agency: data as never, agencyId: SEED_IDS.agency1 }))

describe('H26: fake business e-mail of a company is hidden from everyone but the company itself', () => {
  // H29 (decision Q2, FR-001): another agency no longer gets the contact at all (tests/unit/h29-agency-profile.test.ts).
  it.each([['provider', providerSession], ['UBND', ubndSession], ['HDT', hdtSession]] as const)(
    'API for %s leaves a fake business_email out, keeps the rest of the contact', async (_who, session) => {
      const data = await filterAgencyFields(session(), profile('ops@example.invalid'))
      expect(data.contact).toBeDefined()
      expect(data.contact!.business_email).toBeUndefined()
      expect(data.contact!.phone_number).toBe('+84912345678')
      expect(data.viewer_is_owner).toBe(false)
      expect(html(data)).not.toContain('Email công việc')
      expect(html(data)).not.toContain('example.invalid')
    })

  it.each([['a guest', guestSession], ['another agency', otherAgency]] as const)('API for %s gives no contact at all', async (_who, session) => {
    const data = await filterAgencyFields(session(), profile('ops@example.invalid'))
    expect(data.contact).toBeUndefined()
    expect(html(data)).not.toContain('example.invalid')
  })

  it('the company itself still gets the value, and the page shows it with the note', async () => {
    const data = await filterAgencyFields(agencyOwnerSession(SEED_IDS.agency1), profile('ops@example.invalid'))
    expect(data.contact!.business_email).toBe('ops@example.invalid')
    expect(data.viewer_is_owner).toBe(true)
    const page = html(data)
    expect(page).toContain('Email công việc')
    expect(page).toContain('ops@example.invalid')
    expect(page).toContain(NOTE)
  })

  it.each([['provider', providerSession], ['HDT', hdtSession], ['owner', () => agencyOwnerSession(SEED_IDS.agency1)]] as const)(
    'a real business e-mail is shown to %s, without the note', async (_who, session) => {
      const data = await filterAgencyFields(session(), profile('lienhe@dulichsonghong.vn'))
      expect(data.contact!.business_email).toBe('lienhe@dulichsonghong.vn')
      const page = html(data)
      expect(page).toContain('lienhe@dulichsonghong.vn')
      expect(page).not.toContain(NOTE)
    })

  it('the stored profile object is not changed (no data change)', async () => {
    const input = profile('ops@example.invalid')
    await filterAgencyFields(providerSession(), input)
    expect(input.contact!.business_email).toBe('ops@example.invalid')
  })
})
