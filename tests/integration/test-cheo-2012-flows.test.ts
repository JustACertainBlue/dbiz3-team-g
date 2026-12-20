import { beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { updateProviderProfile } from '@/lib/prf/provider-service'
import { deleteExperience } from '@/lib/prf/experience-service'
import { providerSession } from '../prf/helpers/mockSession'

// Cross-team test 20/12/2026: the Fail cases fixed on fix/cross-test-2012, through the routes the page uses.
// The AI cases of the same sheet are covered by PR #416 (tests/integration/ait-manual-sheet-2012.test.ts).

describe('Test chéo 20/12 | Xưởng', () => {
  const owner = providerSession()
  const repo = demoRepository()
  beforeEach(() => repo.reset())

  it('EX-07: closing Sunday and opening it again gives the Sunday slots back', async () => {
    const experienceId = repo.all('experiences').find(row => row.provider_id === owner.providerId && !row.archived_at)!.experience_id
    repo.insert('experience_slots', { slot_id: 'slot-sun', experience_id: experienceId, label: 'Ca sáng', start_time: '09:00:00', end_time: '10:00:00', weekdays: '[1,2,3,4,5,6]' })
    const week = (days: number[]) => days.map(weekday => ({ weekday, local_start: '08:00', local_end: '17:00', is_closed: false }))
    await updateProviderProfile(owner.providerId!, owner, { operating_hours: week([1, 2, 3, 4, 5, 6, 7]) })
    const slot = () => repo.find('experience_slots', row => row.slot_id === 'slot-sun')!
    const days = () => (typeof slot().weekdays === 'string' ? JSON.parse(slot().weekdays as string) : slot().weekdays).map(Number)
    expect(days()).toContain(7)
    await updateProviderProfile(owner.providerId!, owner, { operating_hours: week([1, 2, 3, 4, 5, 6]) })
    expect(days()).not.toContain(7)
    await updateProviderProfile(owner.providerId!, owner, { operating_hours: week([1, 2, 3, 4, 5, 6, 7]) })
    expect(days()).toContain(7)
  })

  it('EX-01: an experience an agency already asked about is archived, not a server error', async () => {
    const experienceId = repo.all('experiences').find(row => row.provider_id === owner.providerId && !row.archived_at)!.experience_id
    repo.remove('bookings', row => row.experience_id === experienceId)
    repo.insert('quote_requests', { quote_request_id: 'q-test-2012', agency_id: 'a', experience_id: experienceId, source: 'Explore', matching_session_id: '', created_at: new Date().toISOString() })
    expect(await deleteExperience(experienceId, owner)).toMatchObject({ action: 'archived' })
    expect(repo.find('experiences', row => row.experience_id === experienceId)?.archived_at).toBeTruthy()
  })
})
