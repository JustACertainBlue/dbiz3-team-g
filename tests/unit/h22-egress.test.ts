import { beforeEach, describe, expect, it } from 'vitest'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoRepository as json } from '@/lib/demo/json-repository'
import { withApplicationStore } from '@/lib/db/application-store'
import { countActionsOutsideFilter, providerBookingSummary } from '@/lib/booking/list-bookings'
import { listChats } from '@/lib/iac/chat-service'
import { countingStore } from '../helpers/counting-store'
import { AGENCY, PROVIDER } from './iac-fixtures'

// H22 item 2: two reads that pulled a whole table through the pooler (Supabase egress).
//  - providerBookingSummary / countActionsOutsideFilter (DSH018 / BKG133): only the bookings of that workshop.
//  - listChats (/messages list): only the chat sessions the viewer takes part in, not every chat_sessions row.
// The results are compared with the same call on the plain fixture store (no meter): they must not change.
const provider = DEMO_IDENTITIES.provider
const OCT_6 = { now: () => new Date('2026-10-06T00:00:00+07:00') }

describe('H22 egress | providerBookingSummary', () => {
  beforeEach(() => json().reset())

  it('reads no table whole and only bookings of the provider; the summary is unchanged', async () => {
    const expected = await providerBookingSummary(provider, OCT_6)
    json().reset()
    const { store, meter } = countingStore()
    const summary = await withApplicationStore(store, () => providerBookingSummary(provider, OCT_6))
    expect(summary).toEqual(expected)
    expect(meter.scans).toEqual({})
    const own = json().all('bookings').filter(row => row.provider_id === provider.providerId).length
    expect(meter.byTable.bookings ?? 0).toBeLessThanOrEqual(own + 4) // the rows of one provider + one count row per status
  })

  it('countActionsOutsideFilter reads no table whole; the count is unchanged', async () => {
    const query = { date_from: '2026-10-06' }
    const expected = await countActionsOutsideFilter(provider, query, OCT_6)
    json().reset()
    const { store, meter } = countingStore()
    expect(await withApplicationStore(store, () => countActionsOutsideFilter(provider, query, OCT_6))).toBe(expected)
    expect(meter.scans).toEqual({})
  })
})

describe('H22 egress | listChats', () => {
  beforeEach(() => json().reset())

  for (const [label, session] of [['Tour Agency', AGENCY], ['Local Provider', PROVIDER]] as const) {
    it(`${label}: reads no chat_sessions row it is not a participant of; the list is unchanged`, async () => {
      const expected = await listChats(session)
      expect(expected.length).toBeGreaterThan(0)
      const { store, meter } = countingStore()
      const list = await withApplicationStore(store, () => listChats(session))
      expect(list).toEqual(expected)
      expect(meter.scans.chat_sessions ?? 0).toBe(0)
      expect(meter.scans.chat_participants ?? 0).toBe(0)
      const mine = json().all('chat_participants').filter(row => row.user_id === session.userId).length
      expect(meter.byTable.chat_sessions ?? 0).toBeLessThanOrEqual(mine)
      expect(json().all('chat_sessions').length).toBeGreaterThan(mine) // the table holds chats of others, so the bound means something
    })
  }
})
