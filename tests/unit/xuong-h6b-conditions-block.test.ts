import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

;(globalThis as { React?: typeof React }).React = React

const cookie = vi.hoisted(() => ({ account: 'guest' }))
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => ({ value: cookie.account }) }) }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
  redirect: () => { throw new Error('redirect') },
  notFound: () => { throw new Error('notFound') },
}))

import { demoRepository } from '@/lib/demo/json-repository'
import AgencyBookingDetailPage from '@/app/agency/[agencyId]/bookings/[bookingId]/page'
import ProviderBookingDetailPage from '@/app/provider/[providerId]/bookings/[bookingId]/page'
import { changeBookingStatus } from '@/lib/booking/change-status'
import { createBooking } from '@/lib/booking/create-booking'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { addSlots } from '../helpers/slots'

// H6b: the block "Điều kiện đã thống nhất" reads bookings.agreed_conditions on both booking details and is hidden when empty.
const PROVIDER_ID = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const AGENCY_ID = '02e568d8-d65e-54b1-a554-b411150d1dcb'
const LABEL = 'Điều kiện đã thống nhất'
const TEXT = 'Đoàn đến trước 08:50.'
const html = async (element: Promise<React.ReactElement> | React.ReactElement) => renderToStaticMarkup(await element)
const at = { now: () => new Date('2026-11-20T09:00:00+07:00') }

let nth = 0
async function booking(conditions: string | undefined) {
  const start = new Date(Date.parse('2026-11-23T09:00:00+07:00') + (nth++) * 7 * 86_400_000).toISOString() // one free Monday 09:00 each
  const created = await createBooking(DEMO_IDENTITIES.provider, {
    experience_id: 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69', agency_id: AGENCY_ID, start_at: start, duration: 60, group_size: 10,
    booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } },
    ...(conditions === undefined ? {} : { agreed_conditions: conditions }),
  }, at)
  return created.booking_id
}
const provider = (bookingId: string) => html(ProviderBookingDetailPage({ params: { providerId: PROVIDER_ID, bookingId } }))
const agency = (bookingId: string) => html(AgencyBookingDetailPage({ params: { agencyId: AGENCY_ID, bookingId } }))

describe('H6b | "Điều kiện đã thống nhất" on the booking details', () => {
  beforeEach(() => { demoRepository().reset(); addSlots(); vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-21T09:00:00+07:00')) })
  afterEach(() => { vi.useRealTimers() })

  it('workshop: a row after "Yêu cầu riêng của đoàn" with the exact text; absent when NULL or empty', async () => {
    cookie.account = 'provider'
    const withText = await provider(await booking(TEXT))
    expect(withText).toContain(LABEL)
    expect(withText).toContain(TEXT)
    expect(withText.indexOf('Yêu cầu riêng của đoàn')).toBeLessThan(withText.indexOf(LABEL))
    expect(await provider(await booking(undefined))).not.toContain(LABEL)
    const emptyId = await booking(TEXT)
    demoRepository().update('bookings', row => row.booking_id === emptyId, { agreed_conditions: '' })
    expect(await provider(emptyId)).not.toContain(LABEL)
  })

  it('agency On hold: a card above the booker form with the text; absent when NULL or empty', async () => {
    cookie.account = 'agency'
    const page = await agency(await booking(TEXT))
    expect(page).toContain(`<h2 id="v3a-cond" class="v3a-h2">${LABEL}</h2>`)
    expect(page).toContain(TEXT)
    expect(page.indexOf(LABEL)).toBeLessThan(page.indexOf('Thông tin người đặt</h2>'))
    expect(await agency(await booking(undefined))).not.toContain(LABEL)
    const emptyId = await booking(TEXT)
    demoRepository().update('bookings', row => row.booking_id === emptyId, { agreed_conditions: '' })
    expect(await agency(emptyId)).not.toContain(LABEL)
  })

  it('agency after payment (Booked): a line "Điều kiện đã thống nhất: …" in "Thông tin người đặt"; absent when NULL', async () => {
    cookie.account = 'agency'
    const id = await booking(TEXT)
    await changeBookingStatus(DEMO_IDENTITIES.provider, id, { target_status: 'Booked' }, at)
    const page = await agency(id)
    expect(page).toContain(`${LABEL}: ${TEXT}`)
    expect(page).not.toContain('id="v3a-cond"')
    const plain = await booking(undefined)
    await changeBookingStatus(DEMO_IDENTITIES.provider, plain, { target_status: 'Booked' }, at)
    expect(await agency(plain)).not.toContain(LABEL)
  })
})
