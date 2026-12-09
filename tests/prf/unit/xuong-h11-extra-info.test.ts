/**
 * Xưởng H11 (design 08/12 01 + 02): "Thông tin thêm" replaces the fixed "Đỗ xe" (workshop) and "Trẻ em" (experience) boxes, and
 * "Tên nghề" is typed when the craft group is "Nghề khác". Decisions of Khánh Linh 09/12 (Q1–Q8). Written before the code (red first).
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { getProviderProfile, updateProviderProfile } from '@/lib/prf/provider-service'
import { updateExperience } from '@/lib/prf/experience-service'
import { ProviderProfilePatchSchema } from '@/lib/prf/validators'
import { buildProviderPatch, countChanges, profileToForm } from '@/lib/prf/provider-edit-form'
import { contentFormFromRow, contentPayload } from '@/lib/prf/experience-content-form'
import { parseExperienceContent } from '@/lib/prf/experience-content'
import {
  EXPERIENCE_EXTRA_SUGGESTIONS, PROVIDER_EXTRA_SUGGESTIONS, cleanExtraInfo, effectiveExtraInfo, extraInfoFacts, extraInfoRowErrors,
  parseExtraInfo, validateExtraInfo,
} from '@/lib/prf/extra-info'
import { rowCraft } from '@/lib/explore/vocabulary'
import { loadExploreRuntime } from '@/lib/explore/seed-repository'
import { providerView } from '@/lib/explore/v3-provider'
import { detailView } from '@/lib/explore/v3-detail'
import { factsFor } from '@/lib/matching/recommendation-service'
import { providerSession, SEED_IDS } from '../helpers/mockSession'

const ID = SEED_IDS.provider1Verified
const owner = providerSession(ID, SEED_IDS.provider1VerifiedUserId)
const viewer = { kind: 'agency', agencyId: 'x' } as never
const profileRow = () => demoRepository().all('provider_profiles').find(row => row.provider_id === ID)!
const experienceRow = () => demoRepository().all('experiences').find(row => row.provider_id === ID && !row.archived_at)!
const publicInfo = async () => providerView(await loadExploreRuntime(), ID, viewer, new Date(), false)!.info
const policies = async (id: string) => detailView(await loadExploreRuntime(), id, viewer, { date: '', guests: null }, [], false)!.policies

describe('H11 | extra-info rules', () => {
  it('suggestions are exactly the ones of the design', () => {
    expect(PROVIDER_EXTRA_SUGGESTIONS).toEqual(['Đỗ xe', 'Nhà vệ sinh', 'Wifi', 'Chỗ ngồi chờ', 'Đường đi'])
    expect(EXPERIENCE_EXTRA_SUGGESTIONS).toEqual(['Trẻ em', 'Trang phục', 'Thời tiết', 'Ăn uống', 'Sức khoẻ'])
  })
  it('parseExtraInfo: NULL/blank/garbage = null (fall back to the old column); [] = an empty list', () => {
    expect(parseExtraInfo(undefined)).toBeNull()
    expect(parseExtraInfo('')).toBeNull()
    expect(parseExtraInfo('not json')).toBeNull()
    expect(parseExtraInfo('[]')).toEqual([])
    expect(parseExtraInfo('[{"label":"Wifi","value":"Có"}]')).toEqual([{ label: 'Wifi', value: 'Có' }])
    expect(parseExtraInfo([{ label: 'Wifi', value: 'Có' }, { label: '', value: 'x' }])).toEqual([{ label: 'Wifi', value: 'Có' }])
  })
  it('effectiveExtraInfo: only NULL falls back to the old text; [] does not', () => {
    expect(effectiveExtraInfo(undefined, 'Đỗ xe', 'Bãi 45 chỗ')).toEqual([{ label: 'Đỗ xe', value: 'Bãi 45 chỗ' }])
    expect(effectiveExtraInfo(undefined, 'Đỗ xe', '  ')).toEqual([])
    expect(effectiveExtraInfo('[]', 'Đỗ xe', 'Bãi 45 chỗ')).toEqual([])
    expect(effectiveExtraInfo('[{"label":"Wifi","value":"Có"}]', 'Đỗ xe', 'Bãi')).toEqual([{ label: 'Wifi', value: 'Có' }])
  })
  it('cleanExtraInfo trims and drops a row empty in both boxes', () => {
    expect(cleanExtraInfo([{ label: ' Wifi ', value: ' Có ' }, { label: '', value: '  ' }])).toEqual([{ label: 'Wifi', value: 'Có' }])
  })
  it('row errors use the agreed wording; duplicates ignore case and edge spaces; an empty row is not an error', () => {
    expect(extraInfoRowErrors([{ label: '', value: '' }])).toEqual([{}])
    expect(extraInfoRowErrors([{ label: 'Wifi', value: '' }, { label: '', value: 'x' }])).toEqual([{ value: 'Nhập nội dung' }, { label: 'Nhập tên mục' }])
    expect(extraInfoRowErrors([{ label: 'Wifi', value: 'a' }, { label: ' wIFI ', value: 'b' }])).toEqual([{}, { label: 'Tên mục này đã có' }])
  })
  it('validateExtraInfo (server): cleaned list, or a 400 with the same wording', () => {
    expect(validateExtraInfo([{ label: ' Wifi ', value: 'Có' }, { label: '', value: '' }])).toEqual([{ label: 'Wifi', value: 'Có' }])
    expect(validateExtraInfo([])).toEqual([])
    const fail = (input: unknown) => { try { validateExtraInfo(input) } catch (error) { return error as Error & { statusCode: number } } throw new Error('did not throw') }
    expect(fail([{ label: 'A', value: '' }])).toMatchObject({ statusCode: 400, message: 'Nhập nội dung' })
    expect(fail([{ label: '', value: 'A' }])).toMatchObject({ statusCode: 400, message: 'Nhập tên mục' })
    expect(fail([{ label: 'A', value: 'x' }, { label: ' a', value: 'y' }])).toMatchObject({ statusCode: 400, message: 'Tên mục này đã có' })
    expect(fail(Array.from({ length: 11 }, (_, i) => ({ label: `L${i}`, value: 'x' })))).toMatchObject({ statusCode: 400, message: 'Tối đa 10 mục' })
    expect(fail([{ label: 'x'.repeat(41), value: 'y' }])).toMatchObject({ statusCode: 400 })
    expect(fail([{ label: 'x', value: 'y'.repeat(301) }])).toMatchObject({ statusCode: 400 })
    expect(fail('nope')).toMatchObject({ statusCode: 400 })
    expect(validateExtraInfo(Array.from({ length: 10 }, (_, i) => ({ label: `L${i}`, value: 'x' })))).toHaveLength(10)
  })
  it('extraInfoFacts for the AI: "tên: nội dung", one line, 300 characters at most', () => {
    expect(extraInfoFacts([{ label: 'Wifi', value: 'Có\nmật khẩu: abc' }])).toEqual(['Wifi: Có mật khẩu: abc'])
    expect(extraInfoFacts([{ label: 'Wifi', value: 'x'.repeat(400) }])[0]).toHaveLength(300)
    expect(extraInfoFacts([])).toEqual([])
  })
})

describe('H11 | PRF128 form helpers', () => {
  const blank = { provider_name: 'X', craft_type: 'Ceramics' }
  it('profileToForm: extra_info, with the old Đỗ xe text as the first row only while extra_info is NULL', () => {
    expect(profileToForm({ ...blank, parking_note: 'Bãi 45 chỗ', extra_info: null }, {}).extra_info).toEqual([{ label: 'Đỗ xe', value: 'Bãi 45 chỗ' }])
    expect(profileToForm({ ...blank, parking_note: 'Bãi 45 chỗ', extra_info: [] }, {}).extra_info).toEqual([])
    expect(profileToForm({ ...blank, extra_info: [{ label: 'Wifi', value: 'Có' }] }, {}).extra_info).toEqual([{ label: 'Wifi', value: 'Có' }])
    expect(profileToForm(blank, {}).extra_info).toEqual([])
  })
  it('the patch has extra_info only when the cleaned list changed; blank rows do not count; emptying gives []', () => {
    const initial = profileToForm({ ...blank, parking_note: 'Bãi', extra_info: null }, {})
    expect(buildProviderPatch(initial, { ...initial })).toEqual({})
    expect(buildProviderPatch(initial, { ...initial, extra_info: [...initial.extra_info, { label: '', value: '' }] })).toEqual({})
    expect(buildProviderPatch(initial, { ...initial, extra_info: [] })).toEqual({ extra_info: [] })
    expect(buildProviderPatch(initial, { ...initial, extra_info: [{ label: 'Đỗ xe', value: 'Bãi lớn' }] })).toEqual({ extra_info: [{ label: 'Đỗ xe', value: 'Bãi lớn' }] })
    expect(Object.keys(buildProviderPatch(initial, { ...initial, extra_info: [] }))).not.toContain('parking_note')
  })
  it('"Có N thay đổi chưa lưu" counts the list as one change', () => {
    const initial = profileToForm({ ...blank, extra_info: [] }, {})
    expect(countChanges(initial, { ...initial, extra_info: [{ label: 'A', value: 'b' }, { label: 'C', value: 'd' }] }, {})).toBe(1)
  })
  it('craft_name: sent with craft_type, required for Nghề khác', () => {
    const initial = profileToForm({ ...blank, craft_type: 'Other', craft_name: 'Đan mây tre' }, {})
    expect(initial.craft_name).toBe('Đan mây tre')
    expect(buildProviderPatch(initial, { ...initial, craft_name: 'Đan lát' })).toEqual({ craft_name: 'Đan lát' })
    expect(buildProviderPatch(initial, { ...initial, craft_type: 'Ceramics' })).toEqual({ craft_type: 'Ceramics' })
  })
  it('the PATCH schema takes extra_info and craft_name as shapes; the rules are the service\'s', () => {
    expect(ProviderProfilePatchSchema.safeParse({ extra_info: [{ label: 'a', value: 'b' }], craft_name: 'x' }).success).toBe(true)
    expect(ProviderProfilePatchSchema.safeParse({ extra_info: 'x' }).success).toBe(false)
  })
})

describe('H11 | experience content form', () => {
  it('contentFormFromRow: old child_policy is the first row only while extra_info is NULL', () => {
    expect(contentFormFromRow({ child_policy: 'Từ 6 tuổi' }).extra_info).toEqual([{ label: 'Trẻ em', value: 'Từ 6 tuổi' }])
    expect(contentFormFromRow({ child_policy: 'Từ 6 tuổi', extra_info: '[]' }).extra_info).toEqual([])
    expect(contentFormFromRow({ extra_info: '[{"label":"Trang phục","value":"Gọn"}]' }).extra_info).toEqual([{ label: 'Trang phục', value: 'Gọn' }])
  })
  it('contentPayload sends the cleaned list and no child_policy', () => {
    const form = { ...contentFormFromRow({}), extra_info: [{ label: ' Trẻ em ', value: 'x' }, { label: '', value: '' }] }
    const payload = contentPayload(form) as Record<string, unknown>
    expect(payload.extra_info).toEqual([{ label: 'Trẻ em', value: 'x' }])
    expect('child_policy' in payload).toBe(false)
  })
  it('parseExperienceContent stores a list as JSON, [] as "[]" (never cleared to NULL)', () => {
    expect(parseExperienceContent({ extra_info: [{ label: 'Trẻ em', value: 'x' }] }).extra_info).toBe(JSON.stringify([{ label: 'Trẻ em', value: 'x' }]))
    expect(parseExperienceContent({ extra_info: [] }).extra_info).toBe('[]')
    expect(() => parseExperienceContent({ extra_info: [{ label: 'a', value: '' }] })).toThrow(/Nhập nội dung/)
  })
})

describe('H11 | workshop: save and public page', () => {
  beforeEach(() => demoRepository().reset())

  it('saves the list on provider_profiles without a new version or status change', async () => {
    const before = demoRepository().all('provider_profile_versions').filter(row => row.provider_id === ID).length
    const result = await updateProviderProfile(ID, owner, { extra_info: [{ label: ' Wifi ', value: 'Có' }, { label: '', value: '' }] })
    expect(result.new_version_pending).toBe(false)
    expect(demoRepository().all('provider_profile_versions').filter(row => row.provider_id === ID)).toHaveLength(before)
    expect(JSON.parse(profileRow().extra_info as string)).toEqual([{ label: 'Wifi', value: 'Có' }])
    const profile = await getProviderProfile(ID, owner) as Record<string, any>
    expect(profile.extra_info).toEqual([{ label: 'Wifi', value: 'Có' }])
  })
  it('refuses a missing name or content, a duplicate and more than 10 rows (400), and writes nothing', async () => {
    for (const extra_info of [[{ label: 'A', value: '' }], [{ label: '', value: 'A' }], [{ label: 'A', value: 'x' }, { label: 'a ', value: 'y' }],
      Array.from({ length: 11 }, (_, i) => ({ label: `L${i}`, value: 'x' }))]) {
      await expect(updateProviderProfile(ID, owner, { extra_info })).rejects.toMatchObject({ statusCode: 400 })
    }
    expect(profileRow().extra_info ?? '').toBe('')
  })
  it('the old Đỗ xe text still shows while extra_info is NULL', async () => {
    await updateProviderProfile(ID, owner, { parking_note: 'Bãi đỗ xe 45 chỗ' })
    expect((await publicInfo()).find(row => row.label === 'Đỗ xe')?.value).toBe('Bãi đỗ xe 45 chỗ')
  })
  it('REQUIRED: a workshop with an old parking_note that deletes every row no longer shows "Đỗ xe" (extra_info = "[]")', async () => {
    await updateProviderProfile(ID, owner, { parking_note: 'Bãi đỗ xe 45 chỗ' })
    await updateProviderProfile(ID, owner, { extra_info: [] })
    expect(profileRow().extra_info).toBe('[]')
    expect((await publicInfo()).some(row => row.label === 'Đỗ xe')).toBe(false)
    const faq = providerView(await loadExploreRuntime(), ID, viewer, new Date(), false)!.faq
    expect(faq.some(item => item.q === 'Xe đoàn đỗ ở đâu?')).toBe(false)
  })
  it('shows each complete item as its own row of the information list, in the order typed', async () => {
    await updateProviderProfile(ID, owner, { extra_info: [{ label: 'Wifi', value: 'Miễn phí' }, { label: 'Đỗ xe', value: 'Đầu làng' }] })
    const info = await publicInfo()
    const at = info.findIndex(row => row.label === 'Wifi')
    expect(info.slice(at, at + 2)).toEqual([{ label: 'Wifi', value: 'Miễn phí' }, { label: 'Đỗ xe', value: 'Đầu làng' }])
    const faq = providerView(await loadExploreRuntime(), ID, viewer, new Date(), false)!.faq
    expect(faq.find(item => item.q === 'Xe đoàn đỗ ở đâu?')?.a).toBe('Đầu làng')
  })
})

describe('H11 | experience: save and public detail', () => {
  beforeEach(() => demoRepository().reset())

  it('stores the list; [] is stored as "[]"', async () => {
    const id = experienceRow().experience_id
    await updateExperience(id, owner, { extra_info: [{ label: 'Trang phục', value: 'Gọn' }] } as never)
    expect(JSON.parse(experienceRow().extra_info as string)).toEqual([{ label: 'Trang phục', value: 'Gọn' }])
    await updateExperience(id, owner, { extra_info: [] } as never)
    expect(experienceRow().extra_info).toBe('[]')
  })
  it('refuses a bad list with a 400 and keeps the stored one', async () => {
    const id = experienceRow().experience_id
    await expect(updateExperience(id, owner, { extra_info: [{ label: 'A', value: '' }] } as never)).rejects.toMatchObject({ statusCode: 400 })
    expect(experienceRow().extra_info ?? '').toBe('')
  })
  it('REQUIRED: an experience with an old child_policy that deletes every row no longer shows "Trẻ em" (extra_info = "[]")', async () => {
    const id = experienceRow().experience_id
    demoRepository().update('experiences', row => row.experience_id === id, { child_policy: 'Phù hợp với trẻ từ 6 tuổi.' })
    expect((await policies(id)).some(group => group.title === 'Trẻ em')).toBe(true)
    await updateExperience(id, owner, { extra_info: [] } as never)
    expect((await policies(id)).some(group => group.title === 'Trẻ em')).toBe(false)
  })
  it('shows each complete item as a block named after it, after Số khách', async () => {
    const id = experienceRow().experience_id
    await updateExperience(id, owner, { extra_info: [{ label: 'Trang phục', value: 'Mặc gọn' }, { label: 'Trẻ em', value: 'Từ 8 tuổi' }] } as never)
    const groups = await policies(id)
    expect(groups.slice(-2)).toEqual([{ title: 'Trang phục', rows: [{ what: 'Mặc gọn' }] }, { title: 'Trẻ em', rows: [{ what: 'Từ 8 tuổi' }] }])
  })
})

describe('H11 | AI facts', () => {
  it('factsFor passes both lists as quoted "tên: nội dung" lines, never as one sentence', () => {
    const facts = factsFor({ name: 'A', experience_extra_info: ['Trẻ em: Từ 8 tuổi'], workshop_extra_info: ['Wifi: Có'] })
    expect(facts).toMatchObject({ experience_extra_info: ['Trẻ em: Từ 8 tuổi'], workshop_extra_info: ['Wifi: Có'] })
    expect(factsFor({ name: 'A' })).not.toHaveProperty('experience_extra_info')
  })
})

describe('H11 | craft name ("Nghề khác")', () => {
  beforeEach(() => demoRepository().reset())

  it('rowCraft: the typed name wins over the village craft only for Nghề khác', () => {
    expect(rowCraft('Other', { editorial_craft: 'Mây tre' }, 'Đan mây tre')).toBe('Đan mây tre')
    expect(rowCraft('Other', { editorial_craft: 'Mây tre' }, '  ')).toBe('Mây tre')
    expect(rowCraft('Ceramics', { editorial_craft: 'Gốm' }, 'Đan mây tre')).toBe('Gốm')
    expect(rowCraft('Other', undefined, undefined)).toBe('Nghề khác')
  })
  it('is required for Nghề khác (≤ 60) and goes through the UBND revision like the craft group', async () => {
    await expect(updateProviderProfile(ID, owner, { craft_type: 'Other' })).rejects.toMatchObject({ statusCode: 400, message: 'Nhập tên nghề' })
    await expect(updateProviderProfile(ID, owner, { craft_type: 'Other', craft_name: 'x'.repeat(61) })).rejects.toMatchObject({ statusCode: 400 })
    const result = await updateProviderProfile(ID, owner, { craft_type: 'Other', craft_name: ' Đan mây tre ' })
    expect(result.new_version_pending).toBe(true)
    const versions = demoRepository().all('provider_profile_versions').filter(row => row.provider_id === ID)
    const revision = versions.reduce((a, b) => Number(a.version_no) > Number(b.version_no) ? a : b)
    expect(revision).toMatchObject({ craft_type: 'Other', craft_name: 'Đan mây tre', version_status: 'Pending Verification' })
    expect(versions.find(row => row.version_no === profileRow().published_version_no)?.craft_name ?? '').not.toBe('Đan mây tre')
  })
  it('a name change alone (craft group already Nghề khác) is also a major change; another group clears the name', async () => {
    await updateProviderProfile(ID, owner, { craft_type: 'Other', craft_name: 'Đan mây tre' })
    const after = await updateProviderProfile(ID, owner, { craft_type: 'Ceramics' })
    expect(after.new_version_pending).toBe(true)
    const versions = demoRepository().all('provider_profile_versions').filter(row => row.provider_id === ID)
    expect(versions.reduce((a, b) => Number(a.version_no) > Number(b.version_no) ? a : b).craft_name ?? '').toBe('')
  })
})
