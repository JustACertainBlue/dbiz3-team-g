/**
 * Xưởng E2 (screen 32): the workshop adds, edits and deletes the fixed time slots of an Experience ("Ca sáng 09:00 – 11:00").
 * Written before the change. Slots are sent as `slots: [{ start: 'HH:MM' }]` (the whole list); the server derives the name,
 * the end time (start + duration_minutes) and the weekdays (the operating days of the Provider that contain the slot).
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { withApplicationStore, fixtures, type ApplicationStore } from '@/lib/db/application-store'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { createBooking } from '@/lib/booking/create-booking'
import { createExperience, updateExperience, getExperienceById, type ExperienceInput } from '@/lib/prf/experience-service'
import { parseSlots } from '@/lib/explore/vocabulary'
import { slotLabelFor } from '@/lib/prf/experience-slots'
import { slotPeriod } from '@/lib/booking/display'

const owner = DEMO_IDENTITIES.provider
const PROVIDER = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374' // seed: open Monday 08:00–17:00 only
const MONDAY = '2026-12-14'
const now = () => new Date('2026-12-04T09:00:00+07:00')
const image = (category: string, name: string) => ({ url: `https://img.test/${name}.jpg`, category, media_type: 'image/jpeg', file_size_bytes: 1_000_000, width_px: 1920, height_px: 1080 })
const base = (extra: Record<string, unknown> = {}): ExperienceInput => ({
  name: 'Nặn gốm vuốt tay', description: 'Trải nghiệm kỹ thuật vuốt gốm thủ công với nghệ nhân.', category: 'Workshop/Hands-on',
  duration_minutes: 120, price_per_person: 250000, max_participants: 10, notice_period_hours: 24,
  images: [image('Activity', 'a'), image('Space', 's'), image('Product', 'p')], slots: [{ start: '09:00' }], ...extra,
} as ExperienceInput)
const rows = (experienceId: string) => parseSlots(demoRepository().all('experience_slots').filter(row => row.experience_id === experienceId))
const status = (promise: Promise<unknown>) => promise.then(() => 200, (error: { statusCode?: number }) => error.statusCode ?? 500)
const message = (promise: Promise<unknown>) => promise.then(() => '', (error: Error) => error.message)
const make = async (extra: Record<string, unknown> = {}) => (await createExperience(owner, base(extra))).experience_id
const addBooking = (experienceId: string, startAt: string, bookingStatus = 'Booked') => demoRepository().insert('bookings', {
  booking_id: `b-${startAt}-${bookingStatus}`, experience_id: experienceId, provider_id: PROVIDER, status: bookingStatus, start_at: startAt, end_at: startAt,
})

describe('E2 create: at least one slot, written with the experience', () => {
  beforeEach(() => demoRepository().reset())

  it('stores the slots with a derived name, end time and the operating weekdays that contain them', async () => {
    const id = await make({ slots: [{ start: '09:00' }, { start: '14:00' }] })
    expect(rows(id)).toEqual([
      { label: 'Ca sáng', start: '09:00', end: '11:00', weekdays: [1] },
      { label: 'Ca chiều', start: '14:00', end: '16:00', weekdays: [1] },
    ])
  })
  it('the derived name is the same rule as the booking pages (slotPeriod)', () => {
    for (const hour of ['06:00', '10:59', '11:00', '11:59', '12:00', '13:59', '14:00', '16:59', '17:00', '21:30']) expect(slotLabelFor(hour)).toBe(slotPeriod(`2026-12-14T${hour}:00+07:00`))
  })
  it('H6a: 11:00–13:59 is "Ca trưa" (old rule: sáng before 12:00, chiều before 17:00)', () => {
    expect(['10:59', '11:00', '12:00', '13:59', '14:00'].map(slotLabelFor)).toEqual(['Ca sáng', 'Ca trưa', 'Ca trưa', 'Ca trưa', 'Ca chiều'])
  })
  it('refuses an experience with no slot, and creates nothing', async () => {
    const before = demoRepository().all('experiences').length
    for (const slots of [undefined, []]) expect(await status(createExperience(owner, base({ slots })))).toBe(400)
    expect(await message(createExperience(owner, base({ slots: [] })))).toMatch(/ít nhất một ca/)
    expect(demoRepository().all('experiences')).toHaveLength(before)
  })
  it('a slot that does not fit the operating hours is refused with the hours in the message; nothing is created', async () => {
    const before = demoRepository().all('experiences').length
    const text = await message(createExperience(owner, base({ slots: [{ start: '15:30' }] }))) // ends 17:30, closes 17:00
    expect(text).toMatch(/15:30/); expect(text).toMatch(/giờ hoạt động/)
    expect(demoRepository().all('experiences')).toHaveLength(before)
    expect(demoRepository().all('experience_slots')).toHaveLength(0)
  })
  it('a Provider with no operating hours cannot add a slot', async () => {
    demoRepository().remove('provider_operating_hours', row => row.provider_id === PROVIDER)
    expect(await status(createExperience(owner, base()))).toBe(400)
  })
  it('refuses overlapping slots and a duplicate start', async () => {
    expect(await message(createExperience(owner, base({ slots: [{ start: '09:00' }, { start: '10:00' }] })))).toMatch(/chồng/)
    expect(await message(createExperience(owner, base({ slots: [{ start: '09:00' }, { start: '09:00' }] })))).toMatch(/trùng/)
    expect(demoRepository().all('experience_slots')).toHaveLength(0)
  })
  it('refuses a malformed start time', async () => {
    for (const start of ['9:00', '25:00', '09:60', 'abc', '']) expect(await status(createExperience(owner, base({ slots: [{ start }] })))).toBe(400)
  })
  it('two slots may touch (09:00–11:00 and 11:00–13:00)', async () => {
    const id = await make({ slots: [{ start: '09:00' }, { start: '11:00' }] })
    expect(rows(id).map(slot => slot.start)).toEqual(['09:00', '11:00'])
  })
})

describe('E2 edit: add, change and delete slots', () => {
  beforeEach(() => demoRepository().reset())

  it('adds and deletes; the experience page data returns the new list', async () => {
    const id = await make()
    await updateExperience(id, owner, { slots: [{ start: '09:00' }, { start: '13:00' }] } as never)
    expect(rows(id).map(slot => slot.start)).toEqual(['09:00', '13:00'])
    await updateExperience(id, owner, { slots: [{ start: '13:00' }] } as never)
    expect(rows(id).map(slot => slot.start)).toEqual(['13:00'])
    expect(((await getExperienceById(id)) as { slots: unknown[] }).slots).toHaveLength(1)
  })
  it('keeps the untouched slot rows (same slot_id) when only another one changes', async () => {
    const id = await make({ slots: [{ start: '09:00' }, { start: '13:00' }] })
    const before = demoRepository().all('experience_slots').find(row => row.start_time.startsWith('09:00'))!.slot_id
    await updateExperience(id, owner, { slots: [{ start: '09:00' }, { start: '14:00' }] } as never)
    expect(demoRepository().all('experience_slots').find(row => row.start_time.startsWith('09:00'))!.slot_id).toBe(before)
  })
  it('deleting every slot of a stored experience is allowed (only creating needs one; the screen warns)', async () => {
    const id = await make()
    expect(await status(updateExperience(id, owner, { slots: [] } as never))).toBe(200)
    expect(rows(id)).toEqual([])
  })
  it('validates edits like creation: overlap, hours, duplicates (nothing is written)', async () => {
    const id = await make()
    expect(await message(updateExperience(id, owner, { slots: [{ start: '09:00' }, { start: '10:00' }] } as never))).toMatch(/chồng/)
    expect(await message(updateExperience(id, owner, { slots: [{ start: '16:00' }] } as never))).toMatch(/giờ hoạt động/)
    expect(await message(updateExperience(id, owner, { slots: [{ start: '09:00' }, { start: '09:00' }] } as never))).toMatch(/trùng/)
    expect(rows(id).map(slot => slot.start)).toEqual(['09:00'])
  })
  it('an old experience with no slots can still be edited (not blocked), and is not given slots by the edit', async () => {
    const id = await make()
    demoRepository().remove('experience_slots', row => row.experience_id === id)
    expect(await status(updateExperience(id, owner, { description: 'Mô tả mới đủ dài để hợp lệ.' }))).toBe(200)
    expect(rows(id)).toEqual([])
  })
  it('a slot of another provider cannot be touched (ownership is unchanged)', async () => {
    const id = await make()
    expect(await status(updateExperience(id, DEMO_IDENTITIES.agency, { slots: [] } as never))).toBe(403)
  })
})

describe('E2 locked slots (future On hold / Booked bookings at that start)', () => {
  beforeEach(() => demoRepository().reset())

  it('cannot delete a slot that has a future booking, and says how many; the list is unchanged', async () => {
    const id = await make({ slots: [{ start: '09:00' }, { start: '13:00' }] })
    addBooking(id, `${MONDAY}T09:00:00+07:00`); addBooking(id, `${MONDAY}T09:00:00+07:00`, 'On hold')
    const call = updateExperience(id, owner, { slots: [{ start: '13:00' }] } as never, { now })
    expect(await message(call)).toBe('Ca 09:00 đang có 2 đoàn, không đổi được')
    expect(await status(updateExperience(id, owner, { slots: [{ start: '13:00' }] } as never, { now }))).toBe(409)
    expect(rows(id).map(slot => slot.start)).toEqual(['09:00', '13:00'])
  })
  it('cannot move a locked slot (that is a delete plus an add), but can change another slot', async () => {
    const id = await make({ slots: [{ start: '09:00' }, { start: '13:00' }] })
    addBooking(id, `${MONDAY}T09:00:00+07:00`)
    expect(await status(updateExperience(id, owner, { slots: [{ start: '09:30' }, { start: '13:00' }] } as never, { now }))).toBe(409)
    expect(await status(updateExperience(id, owner, { slots: [{ start: '09:00' }, { start: '14:00' }] } as never, { now }))).toBe(200)
    expect(rows(id).map(slot => slot.start)).toEqual(['09:00', '14:00'])
  })
  it('past, Completed and Cancelled bookings do not lock a slot', async () => {
    const id = await make()
    addBooking(id, '2026-11-30T09:00:00+07:00')                       // past
    addBooking(id, `${MONDAY}T09:00:00+07:00`, 'Completed')
    addBooking(id, `${MONDAY}T09:00:00+07:00`, 'Cancelled')
    expect(await status(updateExperience(id, owner, { slots: [{ start: '13:00' }] } as never, { now }))).toBe(200)
  })
  it('a booking at another time of day does not lock the slot', async () => {
    const id = await make({ slots: [{ start: '09:00' }, { start: '13:00' }] })
    addBooking(id, `${MONDAY}T13:00:00+07:00`)
    expect(await status(updateExperience(id, owner, { slots: [{ start: '13:00' }] } as never, { now }))).toBe(200)
  })
  // H17 (decision 09/12): a slot with future bookings is re-timed too; those bookings keep their own duration and end_at
  // (xuong-h17-bo-khoa.test.ts checks that overlap uses the stored end_at).
  it('changing the duration recomputes the end of every slot, also of a slot with future bookings', async () => {
    const id = await make({ slots: [{ start: '09:00' }, { start: '13:00' }] })
    await updateExperience(id, owner, { duration_minutes: 60 }, { now })
    expect(rows(id).map(slot => slot.end)).toEqual(['10:00', '14:00'])
    addBooking(id, `${MONDAY}T09:00:00+07:00`)
    expect(await status(updateExperience(id, owner, { duration_minutes: 90 }, { now }))).toBe(200)
    expect(rows(id).map(slot => slot.end)).toEqual(['10:30', '14:30'])
  })
  it('a longer duration that would make two slots overlap or leave the hours is refused', async () => {
    const id = await make({ duration_minutes: 60, slots: [{ start: '09:00' }, { start: '10:30' }] })
    expect(await message(updateExperience(id, owner, { duration_minutes: 120 }, { now }))).toMatch(/chồng/)
    expect(rows(id).map(slot => slot.end)).toEqual(['10:00', '11:30'])
  })
})

describe('E2 a slot edit and a booking on the same slot at the same time', () => {
  beforeEach(() => demoRepository().reset())

  it('never ends with a booking at a slot that no longer exists (both orders are possible, both are consistent)', async () => {
    for (let run = 0; run < 8; run += 1) {
      demoRepository().reset()
      const id = await make({ slots: [{ start: '09:00' }, { start: '13:00' }] })
      const price = 250000 * 5
      const [edit, booking] = await Promise.allSettled([
        updateExperience(id, owner, { slots: [{ start: '13:00' }] } as never, { now }),
        createBooking(owner, {
          experience_id: id, agency_id: DEMO_IDENTITIES.agency.agencyId, start_at: `${MONDAY}T09:00:00+07:00`, duration: 120, group_size: 5, agreed_price: price,
          booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } },
        }, { now }),
      ])
      const slotStays = rows(id).some(slot => slot.start === '09:00')
      const booked = demoRepository().all('bookings').some(row => row.experience_id === id && row.status !== 'Cancelled')
      expect(edit.status === 'fulfilled' && booking.status === 'fulfilled', `run ${run}: both succeeded`).toBe(false)
      if (booked) expect(slotStays, `run ${run}: booking without its slot`).toBe(true)
    }
  })
})

describe('E2 the app role has no write grant on experience_slots', () => {
  beforeEach(() => demoRepository().reset())
  const denied = (): ApplicationStore => ({
    ...fixtures,
    where: fixtures.where, project: fixtures.project, dueHolds: fixtures.dueHolds, updateWhere: fixtures.updateWhere,
    removeWhere: async (name, where) => { if (name === 'experience_slots') throw Object.assign(new Error('permission denied for table experience_slots'), { code: '42501' }); return fixtures.removeWhere(name, where) },
    insert: async (name, row) => { if (name === 'experience_slots') throw Object.assign(new Error('permission denied for table experience_slots'), { code: '42501' }); return fixtures.insert(name, row) },
  })

  it('create answers 503 with a clear Vietnamese message (not an empty 500)', async () => {
    const result = await withApplicationStore(denied(), async () => ({ code: await status(createExperience(owner, base())), text: await message(createExperience(owner, base())) }))
    expect(result.code).toBe(503)
    expect(result.text).toMatch(/chưa cấp quyền/); expect(result.text).not.toMatch(/42501|permission denied|experience_slots/)
  })
  it('edit answers 503 with the same message', async () => {
    const id = await make()
    const code = await withApplicationStore(denied(), () => status(updateExperience(id, owner, { slots: [{ start: '13:00' }] } as never, { now })))
    expect(code).toBe(503)
  })
})
