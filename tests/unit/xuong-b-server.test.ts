import { beforeEach, describe, expect, it } from 'vitest'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository } from '@/lib/demo/json-repository'
import { SEED_NOW } from '@/lib/booking/clock'
import { createBooking } from '@/lib/booking/create-booking'
import { updateBooking } from '@/lib/booking/update-booking'

// Xưởng B #3 and #4 on the server: the total is computed from per guest × guests × (1 − %), and a past start is refused.
const provider = DEMO_IDENTITIES.provider
const options = { now: () => new Date(SEED_NOW) }
const body = (extra: Record<string, unknown> = {}) => ({
  experience_id: 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69', agency_id: '02e568d8-d65e-54b1-a554-b411150d1dcb', start_at: '2026-10-12T09:00:00+07:00', duration: 60, group_size: 10,
  booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } }, ...extra,
})
const total = (id: string) => demoRepository().find('bookings', row => row.booking_id === id)!.agreed_price_total
const code = (promise: Promise<unknown>) => promise.then(() => 'OK', (error: { code?: string }) => error.code)

describe('createBooking price fields', () => {
  beforeEach(() => demoRepository().reset())
  it('stores per guest × guests × (1 − %): 150000 × 10 at 20 % = 1.200.000', async () => {
    const created = await createBooking(provider, body({ price_per_guest: 150000, discount_percent: 20 }), options)
    expect(total(created.booking_id)).toBe('1200000.00')
  })
  it('does not trust a client total: it is refused together with the fields', async () => {
    expect(await code(createBooking(provider, body({ price_per_guest: 150000, discount_percent: 20, agreed_price: 1 }), options))).toBe('VALIDATION_ERROR')
  })
  it.each([[{ discount_percent: 101 }], [{ discount_percent: -1 }], [{ discount_percent: 2.5 }], [{ discount_percent: 100 }], [{ price_per_guest: 0 }], [{ price_per_guest: 'a' }]])('range check %j', async extra => {
    expect(await code(createBooking(provider, body({ price_per_guest: 150000, discount_percent: 10, ...extra }), options))).toBe('VALIDATION_ERROR')
  })
  it('one of the two fields alone is refused', async () => {
    expect(await code(createBooking(provider, body({ price_per_guest: 150000 }), options))).toBe('VALIDATION_ERROR')
  })
  it('the legacy agreed_price total still works when no price field is sent', async () => {
    const created = await createBooking(provider, body({ agreed_price: 2000000 }), options)
    expect(total(created.booking_id)).toBe('2000000.00')
  })
  it('a start in the past is SLOT_UNAVAILABLE; the same start with an earlier clock is fine', async () => {
    const late = { now: () => new Date('2026-10-12T10:00:00+07:00') }
    expect(await code(createBooking(provider, body({ agreed_price: 2000000 }), late))).toBe('SLOT_UNAVAILABLE')
    expect(await code(createBooking(provider, body({ agreed_price: 2000000 }), options))).toBe('OK')
  })
  it('a closed day (Sunday has no operating hours) is still SLOT_UNAVAILABLE', async () => {
    expect(await code(createBooking(provider, body({ start_at: '2026-10-11T09:00:00+07:00', agreed_price: 2000000 }), options))).toBe('SLOT_UNAVAILABLE')
  })
})

describe('updateBooking price fields', () => {
  beforeEach(() => demoRepository().reset())
  it('recomputes the total from the fields and the (new) group size', async () => {
    const { booking_id: id } = await createBooking(provider, body({ agreed_price: 2000000 }), options)
    await updateBooking(provider, id, { price_per_guest: 150000, discount_percent: 10 }, options)
    expect(total(id)).toBe('1350000.00')
    await updateBooking(provider, id, { group_size: 11, price_per_guest: 100000, discount_percent: 0 }, options)
    expect(total(id)).toBe('1100000.00')
  })
  it('range check, pair rule and no total next to the fields', async () => {
    const { booking_id: id } = await createBooking(provider, body({ agreed_price: 2000000 }), options)
    for (const input of [{ price_per_guest: 1000 }, { discount_percent: 5 }, { price_per_guest: 1000, discount_percent: 101 }, { price_per_guest: 1000, discount_percent: 4.5 }, { price_per_guest: 1000, discount_percent: 5, agreed_price: 5 }]) {
      expect(await code(updateBooking(provider, id, input, options))).toBe('VALIDATION_ERROR')
    }
    expect(total(id)).toBe('2000000.00')
  })
  it('the audit change records the agreed price before and after', async () => {
    const { booking_id: id } = await createBooking(provider, body({ agreed_price: 2000000 }), options)
    const result = await updateBooking(provider, id, { price_per_guest: 150000, discount_percent: 10 }, options)
    const audit = demoRepository().find('audit_logs', row => row.audit_id === result.audit_log_id)!
    expect(JSON.parse(audit.change_or_result).agreed_price).toEqual({ before: 2000000, after: 1350000 })
  })
})

// Xưởng B: the data of screen 35 is read by keys (provider_id / the Provider's own ids), never by scanning a table.
describe('screen 35 data loaders', () => {
  beforeEach(() => demoRepository().reset())
  it('chattedAgencies and loadProviderFormData scan no table', async () => {
    const { withApplicationStore } = await import('@/lib/db/application-store')
    const { countingStore } = await import('../helpers/counting-store')
    const { chattedAgencies } = await import('@/lib/booking/chatted-agencies')
    const { loadProviderFormData } = await import('@/lib/booking/create-form-data')
    const { store, meter } = countingStore()
    const result = await withApplicationStore(store, async () => ({ agencies: await chattedAgencies(provider.providerId!), data: await loadProviderFormData(provider.providerId!, new Date(SEED_NOW)) }))
    expect(result.agencies.map(a => a.agency_id)).toContain(DEMO_IDENTITIES.agency.agencyId)
    expect(result.data.experiences.length).toBeGreaterThan(0)
    expect(result.data.hours.length).toBeGreaterThan(0)
    expect(meter.scans, `whole-table reads ${JSON.stringify(meter.scans)}`).toEqual({})
  })
})
