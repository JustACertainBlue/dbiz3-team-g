/**
 * Explore personal feed (jade 22/12): Explore learns from what the agency did on Explore, search, village and workshop
 * pages, in AI matching, in its requests and bookings, then re-ranks the cards and changes its layout.
 * spec-EXP US-2 #5/#6, BR-004, BR-005 (strong actions weigh more than views), BR-008 (own data only), BR-017 (no Guest).
 */
import { describe, expect, it } from 'vitest'
import { eligibleRows, type ExploreSeed } from '@/lib/explore/catalog'
import { buildFeed, learnPattern, type FeedInput } from '@/lib/explore/personal-feed'
import { experienceIdFromHref } from '@/lib/explore/experience-href'
import { analyzeSession } from '@/lib/explore/learning'

const NOW = new Date('2026-12-22T03:00:00.000Z')
const CRAFTS = [['pottery', 'Gốm', 'Ceramics', 4], ['silk', 'Lụa', 'Silk/Textile', 2], ['wood', 'Chạm gỗ', 'Woodcarving', 2], ['metal', 'Đúc đồng', 'Metalwork', 2]] as const
function rows() {
  const seed = { villages: [], user_accounts: [], provider_profiles: [], provider_profile_versions: [], experiences: [], agency_profiles: [], agency_preference_profiles: [], profile_media: [], stored_files: [] } as unknown as ExploreSeed
  for (const [key, name, craft_type, count] of CRAFTS) {
    seed.villages.push({ village_id: `v-${key}`, name: `V ${key}`, is_active: 'true' })
    for (let i = 1; i <= count; i++) {
      const id = `${key}-${i}`
      seed.user_accounts.push({ user_id: `u-${id}`, account_status: 'Active', role_code: 'Local_Provider' })
      seed.provider_profiles.push({ provider_id: `p-${id}`, user_id: `u-${id}`, village_id: `v-${key}`, verification_status: 'Verified', published_version_no: '1' })
      seed.provider_profile_versions.push({ provider_id: `p-${id}`, version_no: '1', version_status: 'Verified', business_name: 'Xưởng', craft_type })
      seed.experiences.push({ experience_id: id, provider_id: `p-${id}`, name: `${name} ${i}`, category: 'Workshop/Hands-on', duration_minutes: '90', max_participants: '20', price_per_person: key === 'metal' ? '900000' : '200000', archived_at: '' })
    }
  }
  return eligibleRows(seed)
}
const input = (over: Partial<FeedInput> = {}): FeedInput => ({ interactions: [], bookings: [], quotes: [], weights: {}, ...over })
const click = (experience_id: string, occurred_at = '2026-12-22T02:00:00.000Z', action_type = 'click_card') => ({ experience_id, action_type, occurred_at })
const booking = (experience_id: string, over = {}) => ({ experience_id, status: 'Completed', created_at: '2026-12-20T00:00:00.000Z', group_size: '12', ...over })
const ids = (list: ReturnType<typeof rows>) => list.map(row => row.experience.experience_id)
const feed = (over: Partial<FeedInput> = {}, date = '2026-12-22') => {
  const all = rows(), pattern = learnPattern(all, input(over), NOW)
  return { pattern, ...buildFeed(all, pattern, over.weights ?? {}, 'agency-1', date) }
}

describe('learnPattern', () => {
  it('has nothing to say for an agency that did nothing', () => {
    expect(learnPattern(rows(), input(), NOW)).toMatchObject({ mood: 'new', topCraft: null, recent: [], reason: null })
  })

  it('BR-005: one booking weighs more than one view, and a cancelled booking is not interest', () => {
    const pattern = learnPattern(rows(), input({ interactions: [click('silk-1', undefined, 'view_detail')], bookings: [booking('pottery-1'), booking('wood-1', { status: 'Cancelled' })] }), NOW)
    expect(pattern.topCraft).toBe('pottery')
    expect(pattern.crafts.woodcarving).toBeUndefined()
    expect(pattern.reason).toEqual({ kind: 'booked', name: 'Gốm 1' })
  })

  it('old bookings fade (half-life 30 days), so this week wins over last year', () => {
    const pattern = learnPattern(rows(), input({ interactions: [click('silk-1')], bookings: [booking('pottery-1', { created_at: '2025-12-20T00:00:00.000Z' })] }), NOW)
    expect(pattern.topCraft).toBe('silk')
  })

  it('uses what the AI matching loop learned (craft: weights)', () => {
    const pattern = learnPattern(rows(), input({ weights: { 'craft:silk': 0.4 } }), NOW)
    expect(pattern).toMatchObject({ topCraft: 'silk', mood: 'exploring', reason: { kind: 'asked' } })
  })

  it('is "focused" when one craft holds most of the evidence, "exploring" otherwise', () => {
    expect(learnPattern(rows(), input({ bookings: [booking('pottery-1'), booking('pottery-2')] }), NOW).mood).toBe('focused')
    expect(learnPattern(rows(), input({ bookings: [booking('pottery-1'), booking('silk-1')] }), NOW).mood).toBe('exploring')
  })

  it('lists the experiences opened last, newest first, without the ones already requested or booked', () => {
    const pattern = learnPattern(rows(), input({ interactions: [click('silk-1', '2026-12-22T01:00:00.000Z'), click('wood-1', '2026-12-22T02:00:00.000Z'), click('silk-1', '2026-12-22T02:30:00.000Z'), click('pottery-1')],
      quotes: [{ experience_id: 'pottery-1', created_at: '2026-12-21T00:00:00.000Z' }] }), NOW)
    expect(pattern.recent).toEqual(['silk-1', 'wood-1'])
  })

  it('ignores experiences that are no longer listed', () => {
    expect(learnPattern(rows(), input({ interactions: [click('gone')], bookings: [booking('gone')] }), NOW).mood).toBe('new')
  })
})

describe('buildFeed', () => {
  it('re-ranks towards the learned craft but never fills the row with one craft', () => {
    const before = ids(feed().main), after = feed({ bookings: [booking('silk-1')] })
    expect(before[0]).not.toMatch(/^silk/)
    expect(ids(after.main)[0]).toMatch(/^silk/)
    expect(new Set(ids(after.main).map(id => id.split('-')[0])).size).toBeGreaterThan(1)
  })

  it('keeps the ranking engine order as the base when nothing was learned, one card per craft first', () => {
    const all = rows().reverse()
    const main = buildFeed(all, learnPattern(all, input(), NOW), {}, 'agency-1', '2026-12-22').main
    expect(main[0]).toBe(all[0])
    expect(new Set(ids(main).map(id => id.split('-')[0])).size).toBe(main.length)
  })

  it('surprise: a craft outside the pattern, within the usual price, and not on the page yet', () => {
    const result = feed({ bookings: [booking('pottery-1'), booking('pottery-2')] })
    expect(result.surprises.length).toBeGreaterThan(0)
    for (const id of ids(result.surprises)) {
      expect(id).toMatch(/^(silk|wood)-/)
      expect(ids(result.main)).not.toContain(id)
    }
  })

  it('surprise: the same within one day and session state, another one on other days', () => {
    const first = (date: string) => ids(feed({ bookings: [booking('pottery-1')] }, date).surprises)[0]
    expect(first('2026-12-22')).toBe(first('2026-12-22'))
    expect(new Set(Array.from({ length: 12 }, (_, i) => first(`2026-12-${i + 10}`))).size).toBeGreaterThan(1)
  })

  it('surprise still works for an agency that has touched every craft: its least used ones', () => {
    const result = feed({ bookings: [booking('pottery-1'), booking('pottery-2'), booking('pottery-3')], interactions: [click('silk-1'), click('wood-1'), click('metal-1')] })
    expect(result.surprises.length).toBeGreaterThan(0)
    for (const id of ids(result.surprises)) expect(id).not.toMatch(/^pottery/)
  })

  it('no experience appears twice on the page', () => {
    const result = feed({ bookings: [booking('pottery-1')], interactions: [click('silk-1'), click('pottery-2')] })
    const shown = [...ids(result.again), ...ids(result.main), ...ids(result.because), ...ids(result.surprises)]
    expect(new Set(shown).size).toBe(shown.length)
  })

  it('layout follows the mood: a focused agency sees the surprise before "more of the same"', () => {
    expect(feed({ bookings: [booking('pottery-1'), booking('pottery-2')] }).order).toEqual(['main', 'surprise', 'because'])
    expect(feed({ bookings: [booking('pottery-1'), booking('silk-1')] }).order).toEqual(['main', 'because', 'surprise'])
  })

  it('a new agency keeps the plain page: main list only', () => {
    expect(feed()).toMatchObject({ again: [], because: [], surprises: [] })
  })
})

describe('experienceIdFromHref (clicks on search, village and workshop pages)', () => {
  const id = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69', origin = 'https://hab.test'
  it('reads the experience of a link of this site, with a query or an anchor', () => {
    expect(experienceIdFromHref(`${origin}/explore/experiences/${id}?guests=10#lich`, origin)).toBe(id)
  })
  it('is null for other pages and other sites', () => {
    for (const href of [`${origin}/explore/search`, `https://other.test/explore/experiences/${id}`, `${origin}/explore/providers/${id}`, 'mailto:a@b.c']) expect(experienceIdFromHref(href, origin)).toBeNull()
  })
})

describe('craft filter as an explicit signal (FR-008)', () => {
  it('a filter label maps to a craft only when it stands for exactly one ("Nghề khác" does not)', async () => {
    const { craftFilterKeys } = await import('@/lib/explore/v3-search')
    const seed = { villages: [{ village_id: 'v', name: 'V', is_active: 'true' }], user_accounts: [], provider_profiles: [], provider_profile_versions: [], profile_media: [], stored_files: [{ file_id: 'f', storage_key: 'prf-media/f', media_type: 'image/jpeg' }],
      experiences: [], agency_profiles: [], agency_preference_profiles: [] } as unknown as ExploreSeed
    for (const [id, name, craft_type] of [['a', 'Gốm 1', 'Ceramics'], ['b', 'Đan mây tre', 'Other'], ['c', 'Làm nón lá', 'Other']]) {
      seed.user_accounts.push({ user_id: `u${id}`, account_status: 'Active', role_code: 'Local_Provider' })
      seed.provider_profiles.push({ provider_id: `p${id}`, user_id: `u${id}`, village_id: 'v', verification_status: 'Verified', published_version_no: '1' })
      seed.provider_profile_versions.push({ provider_id: `p${id}`, version_no: '1', version_status: 'Verified', business_name: 'Xưởng', craft_type })
      seed.experiences.push({ experience_id: id, provider_id: `p${id}`, name, category: 'Workshop/Hands-on', archived_at: '' })
      seed.profile_media.push({ profile_media_id: `m${id}`, file_id: 'f', experience_id: id, display_order: '0' })
    }
    expect(craftFilterKeys(seed)).toEqual({ 'Gốm sứ': 'pottery' })
  })

  it('filtering a known craft on the search page is learned; an unknown value is not', () => {
    const at = '2026-12-22T02:00:00.000Z'
    expect(analyzeSession([{ action_type: 'apply_filter', filter_values: { craft: 'pottery' }, occurred_at: at }], []).signals).toEqual([{ key: 'craft:pottery', kind: 'explicit' }])
    expect(analyzeSession([{ action_type: 'apply_filter', filter_values: { craft: 'spaceship' }, occurred_at: at }], []).signals).toEqual([])
  })
})
