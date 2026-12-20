/**
 * H29 Việc 2a (Khánh Linh 20/12, decisions Q1 + Q2): /agency/[id] stays public as spec-PRF FR-001 says (no login redirect),
 * but a Guest and another Agency get the four public fields only (name, type, location, team size). The API
 * (filterAgencyFields) is the guard; the page draws only the sections it received, and the edit pencil only for the company.
 */
import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { filterAgencyFields } from '@/lib/prf/visibility'
import CompanyProfileView from '@/app/auth-v3/CompanyProfileView'
import { agencyOwnerSession, guestSession, hdtSession, providerSession, ubndSession } from '../prf/helpers/mockSession'

;(globalThis as { React?: typeof React }).React = React
const AGENCY = {
  agency_id: 'agency-h29', agency_name: 'Du lịch Sông Hồng', company_type: 'Tour Operator',
  location: { street: '1 Phố Huế', ward: 'Hàng Bài', district: 'Hoàn Kiếm', city_province: 'Hà Nội' }, team_size: 12,
  contact: { contact_person_name: 'Người liên hệ', phone_number: '+84900000000', business_email: 'lienhe@dulich.test' },
  tax_id: '0100000000', tour_types: ['Cultural'], description: 'Chuyên tour di sản.', images: [], account_status: 'Approved',
}
const page = async (session: ReturnType<typeof guestSession>) =>
  renderToStaticMarkup(React.createElement(CompanyProfileView, { agency: (await filterAgencyFields(session, AGENCY)) as never, agencyId: AGENCY.agency_id }))

describe('H29 agency profile: API fields per actor (FR-001)', () => {
  it.each([['guest', guestSession], ['another agency', () => agencyOwnerSession('agency-other')]] as const)('%s: public fields only', async (_who, session) => {
    const data = await filterAgencyFields(session(), AGENCY) as Record<string, unknown>
    expect(Object.keys(data).sort()).toEqual(['agency_name', 'company_type', 'location', 'team_size', 'viewer_is_owner'])
  })

  it.each([['provider', providerSession], ['UBND', ubndSession]] as const)('%s: public fields plus contact', async (_who, session) => {
    const data = await filterAgencyFields(session(), AGENCY)
    expect(data.contact).toEqual(AGENCY.contact)
    expect(data.tax_id).toBeUndefined()
  })

  it.each([['HDT', hdtSession], ['owner', () => agencyOwnerSession(AGENCY.agency_id)]] as const)('%s: full detail with description', async (_who, session) => {
    const data = await filterAgencyFields(session(), AGENCY)
    expect(data.description).toBe(AGENCY.description)
    expect(data.tax_id).toBe(AGENCY.tax_id)
  })
})

describe('H29 agency profile page: draws only what the API gave', () => {
  it('guest: name, type, address, team size; no introduction, tour types, contact or edit pencil', async () => {
    const html = await page(guestSession())
    expect(html).toContain('Du lịch Sông Hồng')
    expect(html).toContain('Số nhân viên')
    for (const hidden of ['Giới thiệu', 'chưa cập nhật phần giới thiệu', 'Loại tour', 'Liên hệ', 'Chỉnh sửa hồ sơ công ty', 'Mã số thuế']) expect(html).not.toContain(hidden)
  })

  it('another agency: same as a guest', async () => {
    const html = await page(agencyOwnerSession('agency-other'))
    for (const hidden of ['Giới thiệu', 'Loại tour', 'Liên hệ', 'Chỉnh sửa hồ sơ công ty']) expect(html).not.toContain(hidden)
  })

  it('provider: contact shown, still no introduction or edit pencil', async () => {
    const html = await page(providerSession())
    expect(html).toContain('Liên hệ')
    expect(html).toContain('+84900000000')
    expect(html).not.toContain('Giới thiệu')
    expect(html).not.toContain('Chỉnh sửa hồ sơ công ty')
  })

  it('owner: every section and the edit pencil', async () => {
    const html = await page(agencyOwnerSession(AGENCY.agency_id))
    for (const shown of ['Giới thiệu', 'Chuyên tour di sản.', 'Loại tour', 'Liên hệ', 'Chỉnh sửa hồ sơ công ty', 'Mã số thuế']) expect(html).toContain(shown)
  })
})
