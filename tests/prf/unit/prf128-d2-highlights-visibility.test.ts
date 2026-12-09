/**
 * Xưởng D2 (03/12, Khánh Linh Q5 + Q8): two new columns. provider_profiles.highlights (up to 4 {title, sub}, saved at once, empty
 * = the page keeps computing them) and experiences.show_on_profile (hides an experience on the workshop page of screens 24 and 30
 * only; Explore, village page and AI Matching are unchanged). Written before the code (red first).
 */
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { getProviderProfile, updateProviderProfile } from '@/lib/prf/provider-service'
import { ProviderProfilePatchSchema } from '@/lib/prf/validators'
import { HIGHLIGHT_ROWS, buildProviderPatch, buildVisibilityPatch, highlightsError, profileToForm } from '@/lib/prf/provider-edit-form'
import { eligibleRows } from '@/lib/explore/catalog'
import { listableRows } from '@/lib/explore/v3-home'
import { loadExploreRuntime } from '@/lib/explore/seed-repository'
import { providerView } from '@/lib/explore/v3-provider'
import { providerSession, SEED_IDS } from '../helpers/mockSession'

const ID = SEED_IDS.provider1Verified
const owner = providerSession(ID, SEED_IDS.provider1VerifiedUserId)
const viewer = { kind: 'agency', agencyId: 'x' } as never
const profileRow = () => demoRepository().all('provider_profiles').find(row => row.provider_id === ID)!
const ownExperiences = () => demoRepository().all('experiences').filter(row => row.provider_id === ID)
const view = async () => providerView(await loadExploreRuntime(), ID, viewer, new Date(), false)
const page = readFileSync('src/app/provider/[providerId]/edit/page.tsx', 'utf8')

describe('D2 | PATCH schema', () => {
  it('highlights: 1–4 items with a title (≤ 80) and an optional sub (≤ 160); null clears', () => {
    const ok = (value: unknown) => ProviderProfilePatchSchema.safeParse({ highlights: value }).success
    expect(ok([{ title: 'Xưởng mở từ 1965', sub: '61 năm làm nghề' }])).toBe(true)
    expect(ok(null)).toBe(true)
    expect(ok([{ title: 'a' }, { title: 'b' }, { title: 'c' }, { title: 'd' }])).toBe(true)
    expect(ok([{ title: 'a' }, { title: 'b' }, { title: 'c' }, { title: 'd' }, { title: 'e' }])).toBe(false)
    expect(ok([{ title: '' }])).toBe(false)
    expect(ok([{ title: 'x'.repeat(81) }])).toBe(false)
    expect(ok([{ title: 'a', sub: 'x'.repeat(161) }])).toBe(false)
  })
  it('experience_visibility: a list of {experience_id, show_on_profile}', () => {
    const ok = (value: unknown) => ProviderProfilePatchSchema.safeParse({ experience_visibility: value }).success
    expect(ok([{ experience_id: 'e1', show_on_profile: false }])).toBe(true)
    expect(ok([{ experience_id: 'e1', show_on_profile: 'no' }])).toBe(false)
    expect(ok([{ experience_id: '', show_on_profile: true }])).toBe(false)
  })
})

describe('D2 | form helpers', () => {
  const blank = { provider_name: 'X', craft_type: 'Other' }
  it('always offers 4 highlight rows, filled from the profile', () => {
    expect(HIGHLIGHT_ROWS).toBe(4)
    const form = profileToForm({ ...blank, highlights: [{ title: 'A', sub: 'a' }] }, {})
    expect(form.highlights).toEqual([{ title: 'A', sub: 'a' }, { title: '', sub: '' }, { title: '', sub: '' }, { title: '', sub: '' }])
    expect(profileToForm(blank, {}).highlights).toHaveLength(4)
  })
  it('sends highlights only when changed; blank rows are dropped; none left is null', () => {
    const initial = profileToForm({ ...blank, highlights: [{ title: 'A', sub: '' }] }, {})
    expect(buildProviderPatch(initial, { ...initial })).toEqual({})
    const edited = { ...initial, highlights: [{ title: 'A', sub: '' }, { title: ' B ', sub: ' b ' }, { title: '', sub: '' }, { title: '', sub: '' }] }
    expect(buildProviderPatch(initial, edited)).toEqual({ highlights: [{ title: 'A' }, { title: 'B', sub: 'b' }] })
    expect(buildProviderPatch(initial, { ...initial, highlights: initial.highlights.map(() => ({ title: '', sub: '' })) })).toEqual({ highlights: null })
  })
  it('a row with a description but no title is an error', () => {
    expect(highlightsError([{ title: '', sub: 'x' }, { title: '', sub: '' }])).toMatch(/tiêu đề/)
    expect(highlightsError([{ title: 'A', sub: '' }])).toBe('')
  })
  it('buildVisibilityPatch lists only the experiences whose switch changed', () => {
    expect(buildVisibilityPatch({ a: true, b: true }, { a: true, b: true })).toBeUndefined()
    expect(buildVisibilityPatch({ a: true, b: true }, { a: false, b: true })).toEqual([{ experience_id: 'a', show_on_profile: false }])
  })
})

describe('D2 | updateProviderProfile writes highlights', () => {
  beforeEach(() => demoRepository().reset())
  it('stores the items as JSON on provider_profiles, no new version, and GET returns them', async () => {
    const versions = demoRepository().all('provider_profile_versions').length
    const result = await updateProviderProfile(ID, owner, { highlights: [{ title: ' Xưởng mở từ 1965 ', sub: '61 năm' }, { title: 'Đoàn tới 14 khách' }] })
    expect(result.new_version_pending).toBe(false)
    expect(demoRepository().all('provider_profile_versions')).toHaveLength(versions)
    expect(JSON.parse(profileRow().highlights)).toEqual([{ title: 'Xưởng mở từ 1965', sub: '61 năm' }, { title: 'Đoàn tới 14 khách' }])
    const profile = await getProviderProfile(ID, owner) as Record<string, any>
    expect(profile.highlights).toEqual([{ title: 'Xưởng mở từ 1965', sub: '61 năm' }, { title: 'Đoàn tới 14 khách' }])
  })
  it('null clears them (stored empty)', async () => {
    await updateProviderProfile(ID, owner, { highlights: [{ title: 'A' }] })
    expect(profileRow().highlights).toBeTruthy()
    await updateProviderProfile(ID, owner, { highlights: null })
    expect(profileRow().highlights ?? '').toBe('')
    expect(((await getProviderProfile(ID, owner)) as Record<string, any>).highlights).toEqual([])
  })
  it('the public page shows the typed items instead of the computed ones; empty brings the computed ones back', async () => {
    const computed = (await view())!.highlights
    expect(computed.length).toBeGreaterThan(0)
    await updateProviderProfile(ID, owner, { highlights: [{ title: 'Điểm riêng', sub: 'mô tả riêng' }] })
    expect((await view())!.highlights).toEqual([{ title: 'Điểm riêng', sub: 'mô tả riêng' }])
    await updateProviderProfile(ID, owner, { highlights: null })
    expect((await view())!.highlights).toEqual(computed)
  })
})

describe('D2 | updateProviderProfile writes experience visibility', () => {
  beforeEach(() => demoRepository().reset())
  it('hides an own experience on the workshop page only', async () => {
    const experience = ownExperiences()[0]
    const before = await view()
    expect(before!.experiences.map(item => item.id)).toContain(experience.experience_id)
    const result = await updateProviderProfile(ID, owner, { experience_visibility: [{ experience_id: experience.experience_id, show_on_profile: false }] })
    expect(result.new_version_pending).toBe(false)
    expect(ownExperiences()[0].show_on_profile).toBe('false')
    const after = await view()
    expect(after!.experiences.map(item => item.id)).not.toContain(experience.experience_id)
    expect(after!.firstExperienceId).toBe(before!.firstExperienceId)
    // Explore, village page and AI Matching read the catalog rows: untouched.
    const seed = await loadExploreRuntime()
    expect(eligibleRows(seed).some(row => row.experience.experience_id === experience.experience_id)).toBe(true)
    expect(listableRows(seed).some(row => row.experience.experience_id === experience.experience_id)).toBe(true)
    await updateProviderProfile(ID, owner, { experience_visibility: [{ experience_id: experience.experience_id, show_on_profile: true }] })
    expect((await view())!.experiences.map(item => item.id)).toContain(experience.experience_id)
  })
  it('refuses an experience of another provider (403) and changes nothing', async () => {
    const foreign = demoRepository().all('experiences').find(row => row.provider_id !== ID)!
    await expect(updateProviderProfile(ID, owner, { experience_visibility: [{ experience_id: foreign.experience_id, show_on_profile: false }] })).rejects.toMatchObject({ statusCode: 403 })
    expect(demoRepository().all('experiences').find(row => row.experience_id === foreign.experience_id)!.show_on_profile ?? 'true').not.toBe('false')
  })
  it('GET (owner) lists each experience with its switch (separate field; the agency list is unchanged)', async () => {
    const experience = ownExperiences()[0]
    await updateProviderProfile(ID, owner, { experience_visibility: [{ experience_id: experience.experience_id, show_on_profile: false }] })
    const profile = await getProviderProfile(ID, owner) as Record<string, any>
    expect(profile.experience_switches.find((item: any) => item.experience_id === experience.experience_id).show_on_profile).toBe(false)
  })
})

describe('D2 | page', () => {
  it('has the highlights section and a switch per experience, with the scope sentence', () => {
    // H2: the four inputs are the shared HighlightsField (view / edit); the switch per experience is the shared Switch labelled
    // "Hiện trên trang xưởng"; the sentence "Khám phá, trang làng và gợi ý AI vẫn hiện" is not in the design and is gone.
    expect(page).toContain('<HighlightsField')
    expect(page).toContain('title="Điểm nổi bật của xưởng"')
    expect(page).toMatch(/Hiện \$\{[^}]*\} trên trang xưởng/)
    expect(page).not.toMatch(/Khám phá, trang làng và gợi ý AI vẫn hiện/)
    expect(page).not.toMatch(/<select\b/)
  })
})
