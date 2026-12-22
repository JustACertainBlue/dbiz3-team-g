import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

;(globalThis as { React?: typeof React }).React = React

const cookie = vi.hoisted(() => ({ account: 'agency' }))
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => ({ value: cookie.account }) }) }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  redirect: () => { throw new Error('redirect') },
  notFound: () => { throw new Error('notFound') },
}))

import { demoRepository } from '@/lib/demo/json-repository'
import AgencyBookingDetailPage from '@/app/agency/[agencyId]/bookings/[bookingId]/page'
import { createBooking } from '@/lib/booking/create-booking'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { addSlots } from '../helpers/slots'

const AGENCY_ID = '02e568d8-d65e-54b1-a554-b411150d1dcb'
const EXPERIENCE_ID = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
const html = async (element: Promise<React.ReactElement> | React.ReactElement) => renderToStaticMarkup(await element)
const at = { now: () => new Date('2026-11-20T09:00:00+07:00') }

let nth = 0
async function createHoldBooking() {
  const start = new Date(Date.parse('2026-11-23T09:00:00+07:00') + (nth++) * 7 * 86_400_000).toISOString()
  const created = await createBooking(DEMO_IDENTITIES.provider, {
    experience_id: EXPERIENCE_ID,
    agency_id: AGENCY_ID,
    start_at: start,
    duration: 60,
    group_size: 10,
    booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } },
  }, at)
  return created.booking_id
}

function extractPhoneInput(markup: string): string {
  const match = markup.match(/<input[^>]*id="v3a-ph"[^>]*>/)
  expect(match).not.toBeNull()
  return match![0]
}

describe('Travel Agency phone autofill on On-hold booking payment', () => {
  beforeEach(() => {
    demoRepository().reset()
    addSlots()
    cookie.account = 'agency'
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-21T09:00:00+07:00'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('auto-fills Số điện thoại from agency_profiles.contact_info across different bookings when user.phone and booking.contact_phone are empty', async () => {
    const repo = demoRepository()
    const agency = repo.find('agency_profiles', row => row.agency_id === AGENCY_ID)!
    repo.update('user_accounts', row => row.user_id === agency.user_id, { phone: '' })
    repo.update('agency_profiles', row => row.agency_id === AGENCY_ID, {
      contact_info: JSON.stringify({
        contact_person_name: 'Điều hành tour mẫu 1',
        phone_number: '+84912345678',
        business_email: 'agency@example.invalid',
      }),
    })

    const firstBookingId = await createHoldBooking()
    const secondBookingId = await createHoldBooking()

    const firstInput = extractPhoneInput(await html(AgencyBookingDetailPage({ params: { agencyId: AGENCY_ID, bookingId: firstBookingId } })))
    const secondInput = extractPhoneInput(await html(AgencyBookingDetailPage({ params: { agencyId: AGENCY_ID, bookingId: secondBookingId } })))

    expect(firstInput).toContain('value="+84912345678"')
    expect(secondInput).toContain('value="+84912345678"')
    expect(firstInput).toContain('required=""')
    expect(firstInput).not.toContain('readOnly')
  })

  it('keeps booking.contact_phone when already saved on the booking', async () => {
    const repo = demoRepository()
    const agency = repo.find('agency_profiles', row => row.agency_id === AGENCY_ID)!
    repo.update('agency_profiles', row => row.agency_id === AGENCY_ID, {
      contact_info: JSON.stringify({ phone_number: '+84912345678' }),
    })

    const bookingId = await createHoldBooking()
    repo.update('bookings', row => row.booking_id === bookingId, { contact_phone: '0987654321' })

    const input = extractPhoneInput(await html(AgencyBookingDetailPage({ params: { agencyId: AGENCY_ID, bookingId } })))
    expect(input).toContain('value="0987654321"')
  })

  it('leaves Số điện thoại empty with required validation when agency profile and user have no phone number', async () => {
    const repo = demoRepository()
    const agency = repo.find('agency_profiles', row => row.agency_id === AGENCY_ID)!
    repo.update('user_accounts', row => row.user_id === agency.user_id, { phone: '' })
    repo.update('agency_profiles', row => row.agency_id === AGENCY_ID, {
      contact_info: JSON.stringify({ contact_person_name: 'Điều hành tour mẫu 1' }),
    })

    const bookingId = await createHoldBooking()
    const input = extractPhoneInput(await html(AgencyBookingDetailPage({ params: { agencyId: AGENCY_ID, bookingId } })))

    expect(input).toContain('value=""')
    expect(input).toContain('required=""')
  })
})
