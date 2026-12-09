/**
 * Xưởng D1 (30/11–03/12, Khánh Linh): PRF128 edits two public, non-versioned workshop facts that already have columns
 * (provider_profiles.parking_note, founded_year; migration 20261118120000) and shows read-only facts gathered from the
 * workshop's experiences. Written before the code (red first).
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { getProviderProfile, updateProviderProfile } from '@/lib/prf/provider-service'
import { ProviderProfilePatchSchema } from '@/lib/prf/validators'
import { PROVIDER_CRAFT_OPTIONS, PROVIDER_CRAFT_TYPES, buildProviderPatch, profileToForm } from '@/lib/prf/provider-edit-form'
import { loadExploreRuntime } from '@/lib/explore/seed-repository'
import { providerView } from '@/lib/explore/v3-provider'
import { providerSession, SEED_IDS } from '../helpers/mockSession'

const ID = SEED_IDS.provider1Verified
const owner = providerSession(ID, SEED_IDS.provider1VerifiedUserId)
const profileRow = () => demoRepository().all('provider_profiles').find(row => row.provider_id === ID)!
const versions = () => demoRepository().all('provider_profile_versions').filter(row => row.provider_id === ID)

describe('D1 | form helpers carry founded_year (parking_note moved to "Thông tin thêm" in H11)', () => {
  const blank = { provider_name: 'X', craft_type: 'Other' }
  it('profileToForm fills the year and the old Đỗ xe text as the first row (empty when missing)', () => {
    expect(profileToForm({ ...blank, parking_note: 'Xe 16 chỗ vào được', founded_year: 1965 }, {})).toMatchObject({ extra_info: [{ label: 'Đỗ xe', value: 'Xe 16 chỗ vào được' }], founded_year: '1965' })
    expect(profileToForm(blank, {})).toMatchObject({ extra_info: [], founded_year: '' })
  })
  it('buildProviderPatch sends only the changed one; an emptied year is null', () => {
    const initial = profileToForm({ ...blank, parking_note: 'a', founded_year: 1965 }, {})
    expect(buildProviderPatch(initial, { ...initial })).toEqual({})
    expect(buildProviderPatch(initial, { ...initial, extra_info: [{ label: 'Đỗ xe', value: 'b' }] })).toEqual({ extra_info: [{ label: 'Đỗ xe', value: 'b' }] })
    expect(buildProviderPatch(initial, { ...initial, founded_year: '1990' })).toEqual({ founded_year: 1990 })
    expect(buildProviderPatch(initial, { ...initial, founded_year: '' })).toEqual({ founded_year: null })
  })
  it('craft options show Vietnamese labels over the stored English values', () => {
    expect(PROVIDER_CRAFT_OPTIONS.map(option => option.value)).toEqual([...PROVIDER_CRAFT_TYPES])
    expect(PROVIDER_CRAFT_OPTIONS.find(option => option.value === 'Other')?.label).toBe('Nghề khác')
    expect(PROVIDER_CRAFT_OPTIONS.every(option => option.label !== option.value)).toBe(true)
  })
})

describe('D1 | PATCH schema', () => {
  it('accepts parking_note (≤ 500) and founded_year 1000–2100 or null; rejects the rest', () => {
    expect(ProviderProfilePatchSchema.safeParse({ parking_note: 'ok', founded_year: 1965 }).success).toBe(true)
    expect(ProviderProfilePatchSchema.safeParse({ founded_year: null }).success).toBe(true)
    expect(ProviderProfilePatchSchema.safeParse({ founded_year: 999 }).success).toBe(false)
    expect(ProviderProfilePatchSchema.safeParse({ founded_year: 2101 }).success).toBe(false)
    expect(ProviderProfilePatchSchema.safeParse({ founded_year: 1990.5 }).success).toBe(false)
    expect(ProviderProfilePatchSchema.safeParse({ parking_note: 'x'.repeat(501) }).success).toBe(false)
  })
})

describe('D1 | updateProviderProfile writes the two public facts', () => {
  beforeEach(() => demoRepository().reset())

  it('saves them on provider_profiles, without a new version or a status change', async () => {
    const before = versions().length
    const result = await updateProviderProfile(ID, owner, { parking_note: '  Đỗ xe trước cổng  ', founded_year: 1965 })
    expect(result.new_version_pending).toBe(false)
    expect(versions()).toHaveLength(before)
    expect(profileRow().verification_status).toBe('Verified')
    expect(profileRow().parking_note).toBe('Đỗ xe trước cổng')
    expect(profileRow().founded_year).toBe('1965')
  })

  it('clears them with an empty note and a null year', async () => {
    await updateProviderProfile(ID, owner, { parking_note: 'a', founded_year: 1970 })
    expect(profileRow().parking_note).toBe('a')
    await updateProviderProfile(ID, owner, { parking_note: '', founded_year: null })
    expect(profileRow().parking_note ?? '').toBe('')
    expect(profileRow().founded_year ?? '').toBe('')
  })

  it('shows "Đỗ xe" on the public workshop page only while it is filled', async () => {
    const viewer = { kind: 'agency', agencyId: 'x' } as never
    await updateProviderProfile(ID, owner, { parking_note: 'Đỗ xe trước cổng' })
    let view = providerView(await loadExploreRuntime(), ID, viewer, new Date(), false)
    expect(view?.info.find(row => row.label === 'Đỗ xe')?.value).toBe('Đỗ xe trước cổng')
    await updateProviderProfile(ID, owner, { parking_note: '' })
    view = providerView(await loadExploreRuntime(), ID, viewer, new Date(), false)
    expect(view?.info.some(row => row.label === 'Đỗ xe')).toBe(false)
  })

  it('refuses another provider (403) and writes nothing', async () => {
    await expect(updateProviderProfile(ID, providerSession('someone-else', 'u'), { parking_note: 'x' })).rejects.toMatchObject({ statusCode: 403 })
    expect(profileRow().parking_note ?? '').toBe('')
  })
})

describe('D1 | GET (owner) returns what the form needs', () => {
  beforeEach(() => demoRepository().reset())
  it('returns both facts, the village editorial craft and the facts gathered from the experiences', async () => {
    const villageId = profileRow().village_id
    demoRepository().update('villages', row => row.village_id === villageId, { editorial_craft: 'Gốm Bát Tràng' })
    await updateProviderProfile(ID, owner, { parking_note: 'p', founded_year: 1965 })
    const profile = await getProviderProfile(ID, owner) as Record<string, any>
    expect(profile.parking_note).toBe('p')
    expect(Number(profile.founded_year)).toBe(1965)
    expect(profile.village_editorial_craft).toBe('Gốm Bát Tràng')
    const experiences = demoRepository().all('experiences').filter(row => row.provider_id === ID && !row.archived_at)
    expect(profile.from_experiences.capacity).toBe(Math.max(...experiences.map(row => Number(row.max_participants))))
    expect(Array.isArray(profile.from_experiences.guide_languages)).toBe(true)
    expect(Array.isArray(profile.from_experiences.suitable_for)).toBe(true)
  })
})
