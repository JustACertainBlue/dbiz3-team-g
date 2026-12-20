// Learning loop: the AI matching chat feeds the agency's preference profile, which explore ranks with.
// TC-UI-44..47 of the manual sheet (jade 17/12) are automated here.
import { beforeEach, describe, expect, it } from 'vitest'
import {
  CHAT_SESSIONS_KEPT, cheapBudgetFrom, chatKeys, chatWeights, chatWeightsFromContext, learnFromMatchingTurn, readChatLearning, recordChatTurn,
  usualBudgetFrom, withChatWeights,
} from '@/lib/preferences/chat-learning'
import { getAgencyPreferenceProfile, publicPreferenceProfile, saveAgencyPreferenceProfile } from '@/lib/preferences/preference-service'
import { demoRepository } from '@/lib/db/application-store'
import { demoRepository as jsonRepository } from '@/lib/demo/json-repository'
import { rankCatalog } from '@/lib/explore/learning'
import { ExploreRuntime } from '@/lib/explore/runtime'
import { eligibleRows, type ExploreSeed } from '@/lib/explore/catalog'
import { discoveryRow, discoveryWhy, villageTiles } from '@/lib/explore/v3-home'
import { GET as preferences } from '@/app/api/ait/preferences/[agencyId]/route'
import { authenticateAccount } from '@/lib/auth/product-session'
import { hashPassword } from '@/lib/auth/password'
import { sessionContextFromRequest } from '@/lib/auth/session'

const at = '2026-12-16T00:00:00.000Z'
const atDate = new Date(at)
const DAY = 86_400_000

describe('chat learning (pure)', () => {
  it('turns crafts and activity kinds into explore keys, and ignores unknown ones', () => {
    expect(chatKeys({ crafts: ['pottery', 'Silk', 'spaceship'], soft_prefs: { kinds: ['hands_on', 'nope'] } }))
      .toEqual(['category:Workshop/Hands-on', 'craft:pottery', 'craft:silk'])
    expect(chatKeys({ craft: 'bamboo' })).toEqual(['craft:bamboo'])
    expect(chatKeys({})).toEqual([])
  })

  it('counts a session once however many turns repeat it, +0.2 per session, at most 1', () => {
    let learning = readChatLearning(undefined)
    learning = recordChatTurn(learning, 's1', { crafts: ['pottery'] }, at)
    learning = recordChatTurn(learning, 's1', { crafts: ['pottery'] }, at)
    learning = recordChatTurn(learning, 's1', { crafts: ['silk'] }, at)
    expect(chatWeights(learning, atDate)).toEqual({ 'craft:pottery': 0.2, 'craft:silk': 0.2 })
    for (let i = 2; i <= 8; i++) learning = recordChatTurn(learning, `s${i}`, { crafts: ['pottery'] }, at)
    expect(chatWeights(learning, atDate)['craft:pottery']).toBe(1)
  })

  it(`keeps only the last ${CHAT_SESSIONS_KEPT} sessions`, () => {
    let learning = readChatLearning(undefined)
    for (let i = 0; i < CHAT_SESSIONS_KEPT + 5; i++) learning = recordChatTurn(learning, `s${i}`, { crafts: ['pottery'] }, at)
    expect(learning.sessions).toHaveLength(CHAT_SESSIONS_KEPT)
    expect(learning.sessions[0].session_id).toBe('s5')
  })

  it('usual budget is the median of the last 5 sessions with a budget', () => {
    let learning = readChatLearning(undefined)
    for (const [id, budget] of [['a', 900_000], ['b', 200_000], ['c', 300_000], ['d', 250_000], ['e', 400_000], ['f', 220_000]] as const) {
      learning = recordChatTurn(learning, id, { budget_per_person: budget }, at)
    }
    expect(usualBudgetFrom(learning)).toBe(250_000)
    expect(usualBudgetFrom(readChatLearning(undefined))).toBeUndefined()
    expect(usualBudgetFrom(recordChatTurn(readChatLearning(undefined), 'x', { budget_per_person: 5 }, at))).toBeUndefined()
  })

  it('stores no chat text', () => {
    const learning = recordChatTurn(readChatLearning(undefined), 's1', { crafts: ['pottery'], soft_prefs: { kinds: ['show'], quotes: ['nhà tôi ở số 5'] } as any }, at)
    expect(JSON.stringify(learning)).not.toContain('nhà tôi')
  })
})

describe('TC-UI-44: "rẻ" learns the budget the agency accepted when it asked for cheap', () => {
  it('a budget named in a "rẻ" session becomes the cheap budget; budgets of other sessions do not', () => {
    let learning = readChatLearning(undefined)
    learning = recordChatTurn(learning, 's1', { soft_prefs: { price_level: 'cheap' } }, at)
    learning = recordChatTurn(learning, 's1', { soft_prefs: { price_level: 'cheap' }, budget_per_person: 200_000 }, at)
    learning = recordChatTurn(learning, 's2', { budget_per_person: 500_000 }, at)
    expect(cheapBudgetFrom(learning)).toBe(200_000)
    learning = recordChatTurn(learning, 's3', { ranking_preferences: { cheapest: true }, budget_per_person: 180_000 }, at)
    expect(cheapBudgetFrom(learning)).toBe(190_000)
  })
})

describe('TC-UI-46: a signal 30 days old weighs half a new one (half-life 30 days)', () => {
  it('chat sessions decay with age', () => {
    const now = new Date('2026-12-31T00:00:00.000Z')
    let learning = readChatLearning(undefined)
    learning = recordChatTurn(learning, 'new', { crafts: ['pottery'] }, now.toISOString())
    learning = recordChatTurn(learning, 'old', { crafts: ['silk'] }, new Date(now.getTime() - 30 * DAY).toISOString())
    learning = recordChatTurn(learning, 'older', { crafts: ['bamboo'] }, new Date(now.getTime() - 60 * DAY).toISOString())
    const weights = chatWeights(learning, now)
    expect(weights['craft:pottery']).toBe(0.2)
    expect(weights['craft:silk']).toBe(0.1)
    expect(weights['craft:bamboo']).toBe(0.05)
  })
})

describe('explore ranking reads craft keys', () => {
  const version = { version_id: 'v', parameter_map: { relevance: 0.5, quality: 0.5 } }
  it('a learned craft lifts its workshops', () => {
    const catalog = [
      { id: 'a', provider_id: 'p1', type: 'Sightseeing', price: 1, name: 'A', craft: 'silk' },
      { id: 'b', provider_id: 'p2', type: 'Sightseeing', price: 1, name: 'B', craft: 'pottery' },
    ]
    expect(rankCatalog(catalog, {}, {}, version)[0].experience_id).toBe('a')
    expect(rankCatalog(catalog, { 'craft:pottery': 0.2 }, {}, version)[0].experience_id).toBe('b')
  })

  it('chat weights are added on top of the baseline, at most 1', () => {
    expect(withChatWeights({ 'category:Combo': 0.95, x: 0.2 }, { 'category:Combo': 0.1, 'craft:silk': 0.3 }))
      .toEqual({ 'category:Combo': 1, x: 0.2, 'craft:silk': 0.3 })
    expect(chatWeightsFromContext('not json')).toEqual({})
  })
})

function exploreSeed(preferenceWeights: string, matchingContext = '{}'): ExploreSeed {
  return {
    experiences: [
      { experience_id: 'pottery', provider_id: 'p1', name: 'Gốm', category: 'Sightseeing', description: '', duration_minutes: '90', price_per_person: '100000', max_participants: '10', archived_at: '' },
      { experience_id: 'silk', provider_id: 'p2', name: 'Lụa', category: 'Sightseeing', description: '', duration_minutes: '90', price_per_person: '100000', max_participants: '10', archived_at: '' },
      { experience_id: 'hat', provider_id: 'p3', name: 'Nón lá', category: 'Sightseeing', description: '', duration_minutes: '90', price_per_person: '100000', max_participants: '10', archived_at: '' },
    ],
    provider_profiles: [
      { provider_id: 'p1', user_id: 'o1', village_id: 'v1', verification_status: 'Verified', published_version_no: '1' },
      { provider_id: 'p2', user_id: 'o2', village_id: 'v2', verification_status: 'Verified', published_version_no: '1' },
      { provider_id: 'p3', user_id: 'o3', village_id: 'v3', verification_status: 'Verified', published_version_no: '1' },
    ],
    provider_profile_versions: [
      { provider_id: 'p1', version_no: '1', version_status: 'Verified', business_name: 'Xưởng gốm' },
      { provider_id: 'p2', version_no: '1', version_status: 'Verified', business_name: 'Xưởng lụa' },
      { provider_id: 'p3', version_no: '1', version_status: 'Verified', business_name: 'Xưởng nón lá' },
    ],
    villages: [
      { village_id: 'v1', name: 'Bát Tràng', is_active: 'true', cover_image_id: 'c' },
      { village_id: 'v2', name: 'Vạn Phúc', is_active: 'true', cover_image_id: 'c' },
      { village_id: 'v3', name: 'Chuông', is_active: 'true', cover_image_id: 'c' },
    ],
    user_accounts: [{ user_id: 'o1', account_status: 'Active' }, { user_id: 'o2', account_status: 'Active' }, { user_id: 'o3', account_status: 'Active' }, { user_id: 'a-user', role_code: 'Tour_Agency', account_status: 'Approved' }],
    agency_profiles: [{ agency_id: 'a', user_id: 'a-user' }],
    agency_preference_profiles: [{ agency_id: 'a', preference_weights: preferenceWeights, baseline_preference_weights: '{}', matching_context: matchingContext }],
    profile_media: [], stored_files: [{ file_id: 'c', storage_key: 'prf-media/c', media_type: 'image/webp', file_size_bytes: '1000', width_px: '1600', height_px: '900' }],
    ranking_parameter_versions: [{ version_id: 'v-active', parameter_map: '{"relevance":0.5,"quality":0.5}', version_status: 'Active' }],
  }
}

describe('TC-UI-45: what the chat learned shows on Explore', () => {
  it('an explore event does not wipe what the chat learned', () => {
    const learning = recordChatTurn(readChatLearning(undefined), 's1', { crafts: ['silk'] }, new Date().toISOString())
    const seed = exploreSeed('{"craft:silk":0.2}', JSON.stringify({ chat_learning: learning }))
    const runtime = new ExploreRuntime(seed)
    const session = runtime.startSession({ kind: 'agency', agencyId: 'a' }, true)
    expect(runtime.resultsFor(session.session_id)[0].experience_id).toBe('silk')
    runtime.recordEvent(session.session_id, { event_id: 'f', action_type: 'apply_filter', filter_values: { category: 'Combo' } })
    const tables = { explore_sessions: [], explore_interactions: [], agency_preference_profiles: structuredClone(seed.agency_preference_profiles) }
    runtime.persistInto(tables as any)
    expect(JSON.parse(tables.agency_preference_profiles[0].preference_weights)).toEqual({ 'craft:silk': 0.2, 'category:Combo': 0.1 })
  })

  it('an Explore session opened before the chat re-ranks when the weights change (no stale snapshot)', () => {
    const before = new ExploreRuntime(exploreSeed('{}'))
    const session = before.startSession({ kind: 'agency', agencyId: 'a' }, true)
    expect(before.resultsFor(session.session_id)[0].experience_id).not.toBe('silk')
    const rows = { explore_sessions: [], explore_interactions: [], agency_preference_profiles: [] as any[] }
    before.persistInto(rows as any)
    const after = new ExploreRuntime({ ...exploreSeed('{"craft:silk":0.2}'), explore_sessions: rows.explore_sessions } as ExploreSeed, true)
    expect(after.currentResultsFor(session.session_id)[0].experience_id).toBe('silk')
    expect(after.sessionFor(session.session_id)!.ranked_results).toHaveLength(2)
    expect(after.currentResultsFor(session.session_id)[0].experience_id).toBe('silk')
    expect(after.sessionFor(session.session_id)!.ranked_results).toHaveLength(2)
  })

  it('villages the agency prefers come first', () => {
    expect(villageTiles(exploreSeed('{}')).map(tile => tile.village_id)).toEqual(['v1', 'v3', 'v2'])
    expect(villageTiles(exploreSeed('{}'), { 'craft:silk': 0.2 }).map(tile => tile.village_id)[0]).toBe('v2')
  })

  it('one "khám phá mới" card: a craft the agency never asked for, changing by day', () => {
    const seed = exploreSeed('{}')
    const rows = eligibleRows(seed)
    const pottery = rows.filter(row => row.experience.experience_id === 'pottery')
    expect(discoveryRow(rows, pottery, {}, 'a', '17/12/2026')).toBeNull()
    const pick = discoveryRow(rows, pottery, { 'craft:pottery': 0.4 }, 'a', '17/12/2026')
    expect(pick && ['silk', 'hat']).toContain(pick!.experience.experience_id)
    expect(discoveryWhy(pick!)).toMatch(/^Khám phá mới: nghề /)
    const picks = new Set(Array.from({ length: 10 }, (_, day) => discoveryRow(rows, pottery, { 'craft:pottery': 0.4 }, 'a', `${day + 1}/12/2026`)!.experience.experience_id))
    expect(picks).toEqual(new Set(['silk', 'hat']))
    expect(discoveryRow(rows, pottery, { 'craft:pottery': 0.4, 'craft:silk': 0.2, 'craft:conical hat': 0.2 }, 'a', '17/12/2026')).toBeNull()
  })
})

describe('learnFromMatchingTurn', () => {
  const agencyId = `agency-chat-learning-${Date.now()}`

  it('writes keys, weights, the usual budget and the cheap budget the chat reads back', async () => {
    await learnFromMatchingTurn({ agencyId, sessionId: 's1', state: { crafts: ['pottery'], budget_per_person: 300_000, soft_prefs: { kinds: ['hands_on'] } } })
    await learnFromMatchingTurn({ agencyId, sessionId: 's1', state: { crafts: ['pottery'], budget_per_person: 300_000 } })
    await learnFromMatchingTurn({ agencyId, sessionId: 's2', state: { crafts: ['pottery'], budget_per_person: 200_000, soft_prefs: { price_level: 'cheap' } } })
    const row = await demoRepository().find('agency_preference_profiles', item => item.agency_id === agencyId)
    expect(JSON.parse(row!.preference_weights)).toEqual({ 'craft:pottery': 0.4, 'category:Workshop/Hands-on': 0.2 })
    const profile = await getAgencyPreferenceProfile(agencyId)
    expect((profile?.tour_preference_profile as any)?.hard_constraints).toMatchObject({ max_budget_per_person: 250_000, cheap_budget_per_person: 200_000 })
  })

  it('a later profile save keeps what the chat learned', async () => {
    await saveAgencyPreferenceProfile({ agencyId, sessionId: 's9', tourPreferenceProfile: { matching_attributes: [] } })
    const row = await demoRepository().find('agency_preference_profiles', item => item.agency_id === agencyId)
    expect(JSON.parse(row!.matching_context).chat_learning.sessions).toHaveLength(2)
  })

  it('writes nothing when the turn asks for nothing it can learn', async () => {
    const other = `${agencyId}-empty`
    await learnFromMatchingTurn({ agencyId: other, sessionId: 's1', state: { crafts: ['spaceship'] } })
    expect(await demoRepository().find('agency_preference_profiles', item => item.agency_id === other)).toBeFalsy()
  })
})

describe('TC-UI-47: the agency cannot see the internal signals', () => {
  it('publicPreferenceProfile drops the chat sessions', () => {
    const shown = publicPreferenceProfile({ agency_id: 'a', affinity_tags: {}, updated_at: at, chat_learning: { sessions: [] }, chat_applied: {} } as any)
    expect(shown).not.toHaveProperty('chat_learning')
    expect(shown).not.toHaveProperty('chat_applied')
  })

  describe('GET /api/ait/preferences/[agencyId]', () => {
    const EMAIL = 'thanhvien13@example.invalid'
    let token = ''
    beforeEach(async () => {
      jsonRepository().reset()
      jsonRepository().update('user_accounts', row => row.email === EMAIL, { password_hash: await hashPassword('Current#2026a'), must_change_password: 'false' })
      const login = await authenticateAccount(EMAIL, 'Current#2026a')
      if (!login.ok) throw new Error('login failed')
      token = login.token
    })
    const request = (path: string) => new Request(`http://localhost:3000${path}`, { headers: { cookie: `hab_session=${token}` } })

    it('answers the agency its own profile without session ids, chat sessions or signal logs', async () => {
      const agencyId = (await sessionContextFromRequest(request('/ai-matching'))).agencyId!
      expect(agencyId).toBeTruthy()
      await learnFromMatchingTurn({ agencyId, sessionId: 'secret-session-id', state: { crafts: ['pottery'], budget_per_person: 200_000 } })
      const response = await preferences(request(`/api/ait/preferences/${agencyId}`), { params: { agencyId } })
      expect(response.status).toBe(200)
      const text = JSON.stringify(await response.json())
      expect(text).not.toMatch(/chat_learning|chat_applied|secret-session-id|raw_interaction|signal_type/)
    })
  })
})
