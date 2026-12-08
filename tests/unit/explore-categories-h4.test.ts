import { describe, expect, it } from 'vitest'
import { buildExplorePage, findExperienceCard, type ExploreSeed } from '../../src/lib/explore/catalog'
import { getExperienceDetail } from '../../src/lib/explore/details'
import { analyzeSession, rankCatalog, type ExploreEvent } from '../../src/lib/explore/learning'

// Xưởng H4: Explore with experiences that have several activity types. A filter matches when ANY chosen type matches; "Khác" is not
// a filter value; the old `type` field of a card stays the first type so API clients that read it keep working.
const guest = { kind: 'guest' as const }
const agency = { kind: 'agency' as const, agencyId: 'agency-1' }
const row = (id: string, provider: string, category: string, categories?: string, extra: Record<string, string> = {}) => ({
  experience_id: id, provider_id: provider, name: `Trải nghiệm ${id}`, category, ...(categories ? { categories } : {}), category_other: '',
  description: 'Trải nghiệm nghề truyền thống.', duration_minutes: '90', price_per_person: '250000.00', max_participants: '8', archived_at: '', ...extra,
})
function fixture(): ExploreSeed {
  return {
    experiences: [
      row('exp-1', 'provider-1', 'Workshop/Hands-on', '{"Workshop/Hands-on","Sightseeing"}', { category_other: 'Kể chuyện nghề' }),
      row('exp-2', 'provider-1', 'Culinary/Tasting', '{"Culinary/Tasting"}'),
      row('exp-3', 'provider-2', 'Sightseeing', '{"Sightseeing","Cultural Show"}'),
      row('exp-4', 'provider-2', 'Combo'), // a row written by old code: no `categories` at all
    ],
    provider_profiles: [
      { provider_id: 'provider-1', user_id: 'owner-1', village_id: 'village-1', verification_status: 'Verified', published_version_no: '1' },
      { provider_id: 'provider-2', user_id: 'owner-2', village_id: 'village-2', verification_status: 'Verified', published_version_no: '1' },
    ],
    provider_profile_versions: [
      { provider_id: 'provider-1', version_no: '1', version_status: 'Verified', business_name: 'Xưởng A', craft_type: 'Ceramics', description: 'A', location_address: 'A', contact_information: '' },
      { provider_id: 'provider-2', version_no: '1', version_status: 'Verified', business_name: 'Xưởng B', craft_type: 'Ceramics', description: 'B', location_address: 'B', contact_information: '' },
    ],
    villages: [{ village_id: 'village-1', name: 'Bát Tràng', is_active: 'true' }, { village_id: 'village-2', name: 'Làng B', is_active: 'true' }],
    user_accounts: [{ user_id: 'owner-1', account_status: 'Active' }, { user_id: 'owner-2', account_status: 'Active' }, { user_id: 'agency-user', role_code: 'Tour_Agency', account_status: 'Approved' }],
    agency_profiles: [{ agency_id: 'agency-1', user_id: 'agency-user' }],
    agency_preference_profiles: [], profile_media: [], stored_files: [],
    provider_operating_hours: [], bookings: [], experience_discount_rules: [], provider_version_media: [],
  } as unknown as ExploreSeed
}
const ids = (category?: string) => buildExplorePage(fixture(), { viewer: guest, category }).experience_cards.map(item => item.id).sort()

describe('H4 Explore filter by activity type', () => {
  it('matches an experience when ANY of its types is the filter value', () => {
    expect(ids('Sightseeing')).toEqual(['exp-1', 'exp-3'])
    expect(ids('Cultural Show')).toEqual(['exp-3'])
    expect(ids('Workshop/Hands-on')).toEqual(['exp-1'])
  })
  it('a row written by old code (only `category`) still matches by that value', () => {
    expect(ids('Combo')).toEqual(['exp-4'])
  })
  it('no filter keeps everything; "Khác" text is not a filter value', () => {
    expect(ids()).toEqual(['exp-1', 'exp-2', 'exp-3', 'exp-4'])
    expect(ids('Kể chuyện nghề')).toEqual([])
  })
  it('the card keeps `type` = the first type and adds `types`', () => {
    const card = findExperienceCard(fixture(), 'exp-3', guest)!
    expect(card.type).toBe('Sightseeing')
    expect(card.types).toEqual(['Sightseeing', 'Cultural Show'])
    expect(findExperienceCard(fixture(), 'exp-4', guest)!.types).toEqual(['Combo'])
  })
})

describe('H4 "same type" suggestions on the detail page', () => {
  it('other-provider experiences sharing ANY type are "related"; others are in the other list', () => {
    const detail = getExperienceDetail(fixture(), 'exp-1', agency)!
    const related = detail.related_experiences.map((item: { id: string }) => item.id)
    expect(related).toContain('exp-2') // same provider
    expect(related).toContain('exp-3') // shares Sightseeing
    expect(related).not.toContain('exp-4') // shares nothing
  })
})

describe('H4 learning from several types', () => {
  const catalog = [
    { id: 'a', provider_id: 'p-1', type: 'Workshop/Hands-on', types: ['Workshop/Hands-on', 'Sightseeing'], price: 1, name: 'A' },
    { id: 'b', provider_id: 'p-2', type: 'Combo', types: ['Combo'], price: 1, name: 'B' },
  ]
  const event = (action_type: ExploreEvent['action_type'], experience_id: string): ExploreEvent => ({ action_type, experience_id, occurred_at: '2026-10-13T08:00:00Z' })
  it('a quote request on a two-type experience gives one strong signal per type and one for the provider', () => {
    const signals = analyzeSession([event('request_quote', 'a')], catalog).signals
    expect(signals).toEqual([
      { key: 'category:Workshop/Hands-on', kind: 'strong' }, { key: 'category:Sightseeing', kind: 'strong' }, { key: 'provider:p-1', kind: 'strong' },
    ])
  })
  it('a single-type item without `types` behaves as before', () => {
    const signals = analyzeSession([event('request_quote', 'x')], [{ id: 'x', provider_id: 'p-9', type: 'Pottery', price: 1, name: 'X' }]).signals
    expect(signals).toEqual([{ key: 'category:Pottery', kind: 'strong' }, { key: 'provider:p-9', kind: 'strong' }])
  })
  it('ranking uses the best weight over all types', () => {
    const version = { version_id: 'v', parameter_map: { relevance: 1, quality: 0 } }
    const ranked = rankCatalog(catalog, { 'category:Sightseeing': 1 }, {}, version)
    expect(ranked[0].experience_id).toBe('a')
  })
})
