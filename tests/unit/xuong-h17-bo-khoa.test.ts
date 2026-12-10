/**
 * Xưởng H17 part A (decision of Khánh Linh, 09/12; deviation row 52 on BR-014 / F-PROFILE-06 / SR-003). Written before the change.
 * - "Sửa trải nghiệm" no longer locks price, duration, max guests, location or discounts while a Booking is On hold / Booked.
 * - Each Booking keeps its own terms: create-booking writes price_per_person, group_discounts and location_address into
 *   bookings.conditions_snapshot; every reader takes the snapshot first and the Experience only when a key is missing.
 * - The E2 duration lock goes: old Bookings keep their own duration_minutes / end_at; overlap and capacity use each Booking's end_at.
 * - update-booking checks group_size > max_participants only when the group size changes.
 */
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { providerSession, SEED_IDS } from '../prf/helpers/mockSession'
import { createBooking } from '@/lib/booking/create-booking'
import { updateBooking } from '@/lib/booking/update-booking'
import { bookingView } from '@/lib/booking/booking-view'
import { rulesOf } from '@/lib/booking/group-price'
import { bookingTerms } from '@/lib/booking/booking-terms'
import { createExperience, updateExperience, type ExperienceInput } from '@/lib/prf/experience-service'
import { parseSlots } from '@/lib/explore/vocabulary'
import { emptyContentForm } from '@/lib/prf/experience-content-form'
import ExperienceFormBody from '@/app/provider/[providerId]/experiences/ExperienceFormBody'
import ExperienceLocationField from '@/app/provider/[providerId]/experiences/ExperienceLocationField'

const owner = DEMO_IDENTITIES.provider
const AGENCY = DEMO_IDENTITIES.agency.agencyId
const MONDAY = '2026-12-14', NEXT_MONDAY = '2026-12-21'
const now = () => new Date('2026-12-04T09:00:00+07:00')
const image = (category: string, name: string) => ({ url: `https://img.test/${name}.jpg`, category, media_type: 'image/jpeg', file_size_bytes: 1_000_000, width_px: 1920, height_px: 1080 })
const base = (extra: Record<string, unknown> = {}): ExperienceInput => ({
  name: 'Nặn gốm vuốt tay', description: 'Trải nghiệm kỹ thuật vuốt gốm thủ công với nghệ nhân.', category: 'Workshop/Hands-on',
  duration_minutes: 120, price_per_person: 250000, max_participants: 10, notice_period_hours: 24,
  experience_location_address: 'Thôn Giang Cao, Bát Tràng, Gia Lâm, Hà Nội',
  group_discounts: [{ pax_threshold: 5, discount_percentage: 10 }],
  images: [image('Activity', 'a'), image('Space', 's'), image('Product', 'p')], slots: [{ start: '09:00' }, { start: '13:00' }], ...extra,
} as ExperienceInput)
const status = (promise: Promise<unknown>) => promise.then(() => 200, (error: { statusCode?: number }) => error.statusCode ?? 500)
const message = (promise: Promise<unknown>) => promise.then(() => '', (error: Error) => error.message)
const make = async (extra: Record<string, unknown> = {}) => (await createExperience(owner, base(extra))).experience_id
const book = (experienceId: string, startAt: string, duration = 120, groupSize = 5) => createBooking(owner, {
  experience_id: experienceId, agency_id: AGENCY, start_at: startAt, duration, group_size: groupSize,
  booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } },
}, { now })
const bookingRow = (id: string) => demoRepository().all('bookings').find(row => row.booking_id === id)!
const experienceRow = (id: string) => demoRepository().all('experiences').find(row => row.experience_id === id)!
const ruleRows = (id: string) => demoRepository().all('experience_discount_rules').filter(row => row.experience_id === id)
const snapshot = (id: string) => JSON.parse(bookingRow(id).conditions_snapshot) as Record<string, unknown>
const viewOf = (bookingId: string) => {
  const booking = bookingRow(bookingId)
  return bookingView({ booking, experience: experienceRow(booking.experience_id), rules: rulesOf(ruleRows(booking.experience_id), booking.experience_id), providerName: '', agencyName: '', now: now() })
}

describe('H17 A | the server accepts every field while a Booking is active (BR-014 lock removed)', () => {
  beforeEach(() => demoRepository().reset())
  const BOOKED_EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69' // seed: has Booked Bookings
  const batTrang = providerSession(SEED_IDS.provider1Verified, SEED_IDS.provider1VerifiedUserId)

  for (const [field, value, stored] of [
    ['price_per_person', 99000, '99000'], ['max_participants', 3, '3'], ['experience_location_address', 'Địa chỉ khác', 'Địa chỉ khác'],
  ] as const) {
    it(`${field} changes although Booked Bookings exist`, async () => {
      expect(demoRepository().all('bookings').some(row => row.experience_id === BOOKED_EXPERIENCE && row.status === 'Booked')).toBe(true)
      await expect(updateExperience(BOOKED_EXPERIENCE, batTrang, { [field]: value })).resolves.toMatchObject({ updated: true })
      expect(experienceRow(BOOKED_EXPERIENCE)[field]).toBe(stored)
    })
  }
  it('group discounts change although Booked Bookings exist', async () => {
    await updateExperience(BOOKED_EXPERIENCE, batTrang, { group_discounts: [{ pax_threshold: 8, discount_percentage: 15 }] })
    expect(rulesOf(ruleRows(BOOKED_EXPERIENCE), BOOKED_EXPERIENCE)).toEqual([{ pax: 8, pct: 15 }])
  })
})

describe('H17 A | the form has no lock banner and no locked field', () => {
  const page = readFileSync('src/app/provider/[providerId]/experiences/[experienceId]/edit/page.tsx', 'utf8')
  const body = readFileSync('src/app/provider/[providerId]/experiences/ExperienceFormBody.tsx', 'utf8')
  it('no "tạm khoá" banner and no hasActiveBookings state on the edit page', () => {
    expect(page).not.toContain('tạm khoá')
    expect(page).not.toContain('hasActiveBookings')
  })
  it('the payload always carries price, duration and max guests', () => {
    expect(page).toMatch(/duration_minutes: Number\(formData\.duration_minutes\)/)
    expect(page).not.toMatch(/!hasActiveBookings \?/)
  })
  it('ExperienceFormBody and ExperienceLocationField take no lock prop', () => {
    expect(body).not.toMatch(/hasActiveBookings|locked/)
    expect(readFileSync('src/app/provider/[providerId]/experiences/ExperienceLocationField.tsx', 'utf8')).not.toMatch(/locked/)
  })
  it('rendered: price, duration, max guests and location inputs are enabled', () => {
    const html = renderToStaticMarkup(createElement(ExperienceFormBody as never, {
      showExtraErrors: false, craftLine: '', formData: { name: 'x', categories: ['Workshop/Hands-on'], category_other: null, description: '', duration_minutes: 120, price_per_person: 200000, max_participants: 10, notice_period_hours: 24, experience_location_address: 'Thôn 1' },
      setFormData: () => {}, images: [], setImages: () => {}, setUploading: () => {}, content: emptyContentForm(), setContent: () => {}, slots: [], setSlots: () => {}, slotMode: 'edit',
      policy: { rules: [{ threshold_hours: 24, fee_percentage: 10 }] }, group: [{ pax_threshold: 7, discount_percentage: 7 }], special: [], onPolicy: () => {}, onGroup: () => {}, onSpecial: () => {},
    } as never))
    for (const id of ['experience-field-4', 'experience-field-3', 'experience-field-5']) expect(html.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`))?.[0], id).not.toMatch(/disabled/)
    const discounts = html.slice(html.indexOf('Giảm giá'), html.indexOf('Giảm giá') + 4000)
    expect(discounts).not.toMatch(/disabled=""/)
    const location = renderToStaticMarkup(createElement(ExperienceLocationField as never, { value: 'Thôn 1', onChange: () => {} } as never))
    expect(location.match(/<input[^>]*>/)![0]).not.toMatch(/disabled/)
  })
})

describe('H17 A | each Booking keeps its own price, discounts and location (conditions_snapshot)', () => {
  beforeEach(() => demoRepository().reset())

  it('create-booking writes the three keys next to the two condition keys', async () => {
    const id = await make()
    const { booking_id } = await book(id, `${MONDAY}T09:00:00+07:00`)
    expect(snapshot(booking_id)).toEqual({
      notice_period_hours: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 },
      price_per_person: 250000, group_discounts: [{ pax_threshold: 5, discount_percentage: 10 }], location_address: 'Thôn Giang Cao, Bát Tràng, Gia Lâm, Hà Nội',
    })
  })

  it('after the workshop changes price, discounts and location, the old Booking still shows its own', async () => {
    const id = await make()
    const { booking_id } = await book(id, `${MONDAY}T09:00:00+07:00`)
    const before = viewOf(booking_id)
    await updateExperience(id, owner, { price_per_person: 400000, group_discounts: [{ pax_threshold: 2, discount_percentage: 30 }], experience_location_address: 'Chỗ mới' }, { now })
    const after = viewOf(booking_id)
    expect(after.price).toEqual(before.price)
    expect(after.price.perGuest).toBe(250000)
    expect(after.price.discountPct).toBe(10)
    expect(after.price.adjustment).toBe(0)
    expect(after.address).toBe('Thôn Giang Cao, Bát Tràng, Gia Lâm, Hà Nội')
  })

  it('a Booking without the keys (made before H17) still reads the Experience', async () => {
    const id = await make()
    const { booking_id } = await book(id, `${MONDAY}T09:00:00+07:00`)
    demoRepository().update('bookings', row => row.booking_id === booking_id, { conditions_snapshot: JSON.stringify({ notice_period_hours: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } }) })
    await updateExperience(id, owner, { experience_location_address: 'Chỗ mới' }, { now })
    expect(viewOf(booking_id).address).toBe('Chỗ mới')
    expect(viewOf(booking_id).price.perGuest).toBe(250000)
  })

  it('bookingTerms: snapshot key by key, experience for a missing key', () => {
    const experience = { price_per_person: '300000.00', experience_location_address: 'Experience address' }
    const rows = [{ experience_id: 'e', rule_kind: 'Group Discount', pax_threshold: '4', discount_percentage: '5' }]
    expect(bookingTerms({ experience_id: 'e', conditions_snapshot: JSON.stringify({ price_per_person: 100000 }) }, experience, rows))
      .toEqual({ perGuest: 100000, rules: [{ pax: 4, pct: 5 }], address: 'Experience address' })
    expect(bookingTerms({ experience_id: 'e', conditions_snapshot: JSON.stringify({ group_discounts: [], location_address: 'Own' }) }, experience, rows))
      .toEqual({ perGuest: 300000, rules: [], address: 'Own' })
    expect(bookingTerms({ experience_id: 'e', conditions_snapshot: 'not json' }, experience, rows))
      .toEqual({ perGuest: 300000, rules: [{ pax: 4, pct: 5 }], address: 'Experience address' })
  })

  it('update-booking keeps the three keys when the conditions are replaced', async () => {
    const id = await make()
    const { booking_id } = await book(id, `${MONDAY}T09:00:00+07:00`)
    await updateBooking(owner, booking_id, { booking_conditions: { notice_period: 48, cancellation_policy: { before_hours: 48, refund_percent: 50 } } }, { now })
    expect(snapshot(booking_id)).toEqual({
      notice_period_hours: 48, cancellation_policy: { before_hours: 48, refund_percent: 50 },
      price_per_person: 250000, group_discounts: [{ pax_threshold: 5, discount_percentage: 10 }], location_address: 'Thôn Giang Cao, Bát Tràng, Gia Lâm, Hà Nội',
    })
  })

  it('the provider edit-booking page prices from the Booking terms, not the Experience row', () => {
    const edit = readFileSync('src/app/provider/[providerId]/bookings/[bookingId]/edit/page.tsx', 'utf8')
    expect(edit).toContain('bookingTerms(')
    expect(edit).not.toMatch(/listPrice: Number\(experience\.price_per_person\)/)
  })
})

describe('H17 A | lowering max guests below an existing group', () => {
  beforeEach(() => demoRepository().reset())

  it('the old Booking can still be edited when its group size does not change; growing it is refused', async () => {
    const id = await make()
    const { booking_id } = await book(id, `${MONDAY}T09:00:00+07:00`, 120, 8)
    await updateExperience(id, owner, { max_participants: 5 }, { now })
    expect(await status(updateBooking(owner, booking_id, { agreed_conditions: 'Mang theo áo mưa' }, { now }))).toBe(200)
    expect(await status(updateBooking(owner, booking_id, { group_size: 8 }, { now }))).toBe(200)
    expect(await message(updateBooking(owner, booking_id, { group_size: 9 }, { now }))).toMatch(/max_participants/)
    expect(bookingRow(booking_id).group_size).toBe('8')
  })

  it('a new Booking above the new maximum is refused', async () => {
    const id = await make()
    await updateExperience(id, owner, { max_participants: 5 }, { now })
    expect(await message(book(id, `${MONDAY}T13:00:00+07:00`, 120, 6))).toMatch(/max_participants|full/)
  })
})

describe('H17 A | duration changes although a slot has future Bookings (E2 duration lock removed)', () => {
  beforeEach(() => demoRepository().reset())
  const slots = (id: string) => parseSlots(demoRepository().all('experience_slots').filter(row => row.experience_id === id))

  it('the slots get the new end; the old Booking keeps its own duration and end', async () => {
    const id = await make()
    const { booking_id } = await book(id, `${MONDAY}T09:00:00+07:00`)
    expect(await status(updateExperience(id, owner, { duration_minutes: 60 }, { now }))).toBe(200)
    expect(slots(id).map(slot => slot.end)).toEqual(['10:00', '14:00'])
    expect(bookingRow(booking_id).duration_minutes).toBe('120')
    expect(Date.parse(bookingRow(booking_id).end_at)).toBe(Date.parse(`${MONDAY}T11:00:00+07:00`))
  })

  it('overlap uses the stored end_at of the old Booking, not the new duration', async () => {
    const id = await make()
    await book(id, `${MONDAY}T09:00:00+07:00`) // 09:00–11:00 under the old 120 minutes
    expect(await status(updateExperience(id, owner, { duration_minutes: 60, slots: [{ start: '09:00' }, { start: '10:00' }, { start: '13:00' }] } as never, { now }))).toBe(200)
    // 10:00–11:00 is a slot now, but the old Booking still runs until 11:00 that Monday.
    expect(await message(book(id, `${MONDAY}T10:00:00+07:00`, 60, 2))).toMatch(/overlaps|full/)
    // The same slot a week later is free.
    expect(await status(book(id, `${NEXT_MONDAY}T10:00:00+07:00`, 60, 2))).toBe(200)
  })

  it('a slot with future Bookings still cannot be removed or moved (that E2 rule stays)', async () => {
    const id = await make()
    await book(id, `${MONDAY}T09:00:00+07:00`)
    expect(await status(updateExperience(id, owner, { slots: [{ start: '13:00' }] } as never, { now }))).toBe(409)
  })
})
