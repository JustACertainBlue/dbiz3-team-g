/**
 * Xưởng H15 (design 09/12 trưa, 09-cau-hoi-thuong-gap): the last block of "Sửa hồ sơ xưởng" and "Sửa trải nghiệm" is a list of
 * "Câu hỏi thường gặp" ({q, a}, at most 10). Decisions of Khánh Linh 09/12:
 *   faq NULL -> the public page shows the generated questions as today; the form opens filled with exactly those (public guest context)
 *   faq has items -> ONLY the owner's questions, in the array order
 *   faq = [] -> the FAQ section AND its tab are hidden (never NULL when the owner deletes every row)
 * Written before the code (red first).
 */
import { readFileSync } from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { getProviderProfile, updateProviderProfile } from '@/lib/prf/provider-service'
import { createExperience, getExperienceById, updateExperience } from '@/lib/prf/experience-service'
import { ProviderProfilePatchSchema } from '@/lib/prf/validators'
import { buildProviderPatch, countChanges, profileToForm } from '@/lib/prf/provider-edit-form'
import { contentFormFromRow, contentPayload, emptyContentForm } from '@/lib/prf/experience-content-form'
import { parseExperienceContent } from '@/lib/prf/experience-content'
import {
  EXPERIENCE_FAQ_SUGGESTIONS, PROVIDER_FAQ_SUGGESTIONS, cleanFaq, effectiveFaq, faqFacts, faqRowErrors, parseFaq, sameFaq, validateFaq,
} from '@/lib/prf/faq'
import { experienceAutoFaq, workshopAutoFaq } from '@/lib/prf/faq-auto'
import { loadExploreRuntime } from '@/lib/explore/seed-repository'
import { providerView } from '@/lib/explore/v3-provider'
import { detailView } from '@/lib/explore/v3-detail'
import { factsFor } from '@/lib/matching/recommendation-service'
import FaqField from '@/app/ui-v3/FaqField'
import { providerSession, SEED_IDS } from '../helpers/mockSession'

const ID = SEED_IDS.provider1Verified
const owner = providerSession(ID, SEED_IDS.provider1VerifiedUserId)
const viewer = { kind: 'agency', agencyId: 'x' } as never
const profileRow = () => demoRepository().all('provider_profiles').find(row => row.provider_id === ID)!
const experienceRow = () => demoRepository().all('experiences').find(row => row.provider_id === ID && !row.archived_at)!
const workshopFaq = async () => providerView(await loadExploreRuntime(), ID, viewer, new Date(), false)!.faq
const experienceFaq = async (id: string) => detailView(await loadExploreRuntime(), id, viewer, { date: '', guests: null }, [], false)!.faq
const item = (n: number) => ({ q: `Câu hỏi ${n}?`, a: `Trả lời ${n}.` })
const many = (count: number) => Array.from({ length: count }, (_, index) => item(index + 1))
const read = (path: string) => readFileSync(path, 'utf8')

describe('H15 | faq rules', () => {
  it('suggestions are the ones of the design source (first three not yet used are shown)', () => {
    expect(PROVIDER_FAQ_SUGGESTIONS).toEqual(['Có wifi không?', 'Xưởng có bán sản phẩm không?', 'Đi từ trung tâm Hà Nội mất bao lâu?', 'Có phục vụ ăn trưa không?'])
    expect(EXPERIENCE_FAQ_SUGGESTIONS).toEqual(['Hoạt động kéo dài bao lâu?', 'Có cần đặt trước bao lâu?', 'Trời mưa có diễn ra không?', 'Có hướng dẫn tiếng Anh không?'])
  })
  it('parseFaq: NULL / blank / garbage = null (generated questions apply); [] = an empty list', () => {
    expect(parseFaq(undefined)).toBeNull()
    expect(parseFaq(null)).toBeNull()
    expect(parseFaq('')).toBeNull()
    expect(parseFaq('not json')).toBeNull()
    expect(parseFaq('{"q":"a"}')).toBeNull()
    expect(parseFaq('[]')).toEqual([])
    expect(parseFaq('[{"q":"Wifi?","a":"Có"}]')).toEqual([{ q: 'Wifi?', a: 'Có' }])
    expect(parseFaq([{ q: 'Wifi?', a: 'Có' }, { q: '', a: 'x' }, { q: 'y', a: ' ' }])).toEqual([{ q: 'Wifi?', a: 'Có' }])
  })
  it('effectiveFaq: only NULL gives the generated list; [] and a list do not', () => {
    const auto = [{ q: 'Tự sinh?', a: 'Có.' }]
    expect(effectiveFaq(undefined, auto)).toEqual(auto)
    expect(effectiveFaq('[]', auto)).toEqual([])
    expect(effectiveFaq('[{"q":"A?","a":"B"}]', auto)).toEqual([{ q: 'A?', a: 'B' }])
  })
  it('cleanFaq trims and drops a row empty in both boxes; sameFaq compares the cleaned lists', () => {
    expect(cleanFaq([{ q: ' Wifi? ', a: ' Có ' }, { q: '', a: '  ' }])).toEqual([{ q: 'Wifi?', a: 'Có' }])
    expect(sameFaq([{ q: 'A', a: 'B' }, { q: '', a: '' }], [{ q: ' A ', a: 'B' }])).toBe(true)
    expect(sameFaq([{ q: 'A', a: 'B' }], [{ q: 'B', a: 'A' }])).toBe(false)
    expect(sameFaq([], [{ q: 'A', a: 'B' }])).toBe(false)
  })
  it('row errors use the agreed wording; duplicates ignore case and edge spaces; an empty row is not an error', () => {
    expect(faqRowErrors([{ q: '', a: '' }])).toEqual([{}])
    expect(faqRowErrors([{ q: 'Wifi?', a: '' }, { q: '', a: 'x' }])).toEqual([{ a: 'Nhập câu trả lời' }, { q: 'Nhập câu hỏi' }])
    expect(faqRowErrors([{ q: 'Wifi?', a: 'a' }, { q: ' wIFI? ', a: 'b' }])).toEqual([{}, { q: 'Câu hỏi này đã có' }])
  })
  it('validateFaq (server): cleaned list, or a 400 with the same wording', () => {
    expect(validateFaq([{ q: ' Wifi? ', a: 'Có' }, { q: '', a: '' }])).toEqual([{ q: 'Wifi?', a: 'Có' }])
    expect(validateFaq([])).toEqual([])
    const fail = (input: unknown) => { try { validateFaq(input) } catch (error) { return error as Error & { statusCode: number } } throw new Error('did not throw') }
    expect(fail([{ q: 'A?', a: '' }])).toMatchObject({ statusCode: 400, message: 'Nhập câu trả lời' })
    expect(fail([{ q: '', a: 'A' }])).toMatchObject({ statusCode: 400, message: 'Nhập câu hỏi' })
    expect(fail([{ q: 'A?', a: 'x' }, { q: ' a? ', a: 'y' }])).toMatchObject({ statusCode: 400 })
    expect(fail([{ q: 'A?', a: 'x' }, { q: ' a? ', a: 'y' }]).message).toBe('Câu hỏi này đã có')
    expect(fail(many(11))).toMatchObject({ statusCode: 400, message: 'Tối đa 10 câu hỏi' })
    expect(fail([{ q: 'x'.repeat(121), a: 'y' }])).toMatchObject({ statusCode: 400 })
    expect(fail([{ q: 'x', a: 'y'.repeat(601) }])).toMatchObject({ statusCode: 400 })
    expect(fail('nope')).toMatchObject({ statusCode: 400 })
    expect(fail([{ q: 1, a: 'x' }])).toMatchObject({ statusCode: 400 })
    expect(validateFaq(many(10))).toHaveLength(10)
    expect(validateFaq([{ q: 'x'.repeat(120), a: 'y'.repeat(600) }])).toHaveLength(1)
  })
  it('faqFacts for the AI: one quoted line per item, 300 characters at most', () => {
    expect(faqFacts([{ q: 'Wifi?', a: 'Có\nmật khẩu: abc' }])).toEqual(['Hỏi: Wifi? | Đáp: Có mật khẩu: abc'])
    expect(faqFacts([{ q: 'Wifi?', a: 'x'.repeat(700) }])[0]).toHaveLength(300)
    expect(faqFacts([])).toEqual([])
  })
})

describe('H15 | generated questions are pure functions (one source for the public page and the form)', () => {
  const base = { max: 30, parking: 'Bãi đầu làng', child: 'Từ 6 tuổi', hours: { closed: ['Thứ 7', 'Chủ nhật'] }, payments: true }
  it('workshopAutoFaq: the six questions of the public page, each only when its fact exists', () => {
    expect(workshopAutoFaq(base).map(row => row.q)).toEqual([
      'Xưởng nhận đoàn bao nhiêu khách?', 'Xe đoàn đỗ ở đâu?', 'Trẻ nhỏ tham gia được không?', 'Làm sao liên hệ với xưởng?', 'Xưởng có nhận đoàn cuối tuần?', 'Thanh toán cho xưởng thế nào?',
    ])
    expect(workshopAutoFaq(base)[1].a).toBe('Bãi đầu làng')
    expect(workshopAutoFaq(base)[4].a).toContain('nghỉ Thứ 7 và Chủ nhật')
    expect(workshopAutoFaq({ max: 0, parking: '', child: '', hours: null, payments: false }).map(row => row.q)).toEqual(['Làm sao liên hệ với xưởng?'])
  })
  it('experienceAutoFaq: the questions of the experience page', () => {
    const rows = experienceAutoFaq({ max: 25, km: 18, parking: 'Bãi đầu làng', payments: false })
    expect(rows.map(row => row.q)).toEqual([
      'Giá đã niêm yết, sao còn phải gửi yêu cầu?', 'Tôi muốn đổi ngày hoặc số khách?', 'Đoàn đông hơn 25 khách thì sao?', 'Xưởng cách trung tâm Hà Nội bao xa?',
    ])
    expect(rows[3].a).toBe('Khoảng 18 km. Bãi đầu làng')
    expect(experienceAutoFaq({ max: 25, km: null, parking: '', payments: true })).toHaveLength(5)
    expect(experienceAutoFaq({ max: 25, km: 18, parking: '', payments: true })).toHaveLength(6)
  })
})

describe('H15 | workshop: save', () => {
  beforeEach(() => demoRepository().reset())

  it('saves the list on provider_profiles without a new version or status change', async () => {
    const before = demoRepository().all('provider_profile_versions').filter(row => row.provider_id === ID).length
    const result = await updateProviderProfile(ID, owner, { faq: [{ q: ' Wifi? ', a: 'Có' }, { q: '', a: '' }] } as never)
    expect(result.new_version_pending).toBe(false)
    expect(demoRepository().all('provider_profile_versions').filter(row => row.provider_id === ID)).toHaveLength(before)
    expect(JSON.parse(profileRow().faq as string)).toEqual([{ q: 'Wifi?', a: 'Có' }])
  })
  it('an emptied list is stored as "[]", never NULL', async () => {
    await updateProviderProfile(ID, owner, { faq: [{ q: 'A?', a: 'b' }] } as never)
    await updateProviderProfile(ID, owner, { faq: [] } as never)
    expect(profileRow().faq).toBe('[]')
  })
  it('refuses a missing question or answer, a duplicate, too long text and more than 10 rows (400) and writes nothing', async () => {
    for (const faq of [[{ q: 'A?', a: '' }], [{ q: '', a: 'A' }], [{ q: 'A?', a: 'x' }, { q: 'a? ', a: 'y' }], many(11),
      [{ q: 'x'.repeat(121), a: 'y' }], [{ q: 'x', a: 'y'.repeat(601) }]]) {
      await expect(updateProviderProfile(ID, owner, { faq } as never)).rejects.toMatchObject({ statusCode: 400 })
    }
    expect(profileRow().faq ?? '').toBe('')
  })
  it('a save that does not send faq leaves a NULL faq NULL (same for the other public facts)', async () => {
    await updateProviderProfile(ID, owner, { parking_note: 'Bãi lớn', founded_year: 1990 })
    expect(profileRow().faq ?? '').toBe('')
  })
  it('the PATCH schema takes faq as a shape; the rules are the service\'s', () => {
    expect(ProviderProfilePatchSchema.safeParse({ faq: [{ q: 'a?', a: 'b' }] }).success).toBe(true)
    expect(ProviderProfilePatchSchema.safeParse({ faq: 'x' }).success).toBe(false)
  })
  it('GET gives faq (null while NULL) and faq_default = exactly the questions the public page shows now', async () => {
    const profile = await getProviderProfile(ID, owner) as Record<string, any>
    expect(profile.faq).toBeNull()
    expect(profile.faq_default).toEqual(await workshopFaq())
    await updateProviderProfile(ID, owner, { faq: [{ q: 'A?', a: 'b' }] } as never)
    const after = await getProviderProfile(ID, owner) as Record<string, any>
    expect(after.faq).toEqual([{ q: 'A?', a: 'b' }])
  })
})

describe('H15 | workshop: public page, three states', () => {
  beforeEach(() => demoRepository().reset())

  it('NULL: the generated questions, as today', async () => {
    const faq = await workshopFaq()
    expect(faq.length).toBeGreaterThan(0)
    expect(faq.some(row => row.q === 'Làm sao liên hệ với xưởng?')).toBe(true)
  })
  it('a list: ONLY the owner\'s questions, in the array order (no generated one)', async () => {
    await updateProviderProfile(ID, owner, { faq: [item(2), item(1), item(3)] } as never)
    expect(await workshopFaq()).toEqual([item(2), item(1), item(3)])
  })
  it('[]: no question at all (the page then hides the section and its tab)', async () => {
    await updateProviderProfile(ID, owner, { faq: [] } as never)
    expect(await workshopFaq()).toEqual([])
  })
})

describe('H15 | experience: save and public detail', () => {
  beforeEach(() => demoRepository().reset())

  it('stores the list; [] is stored as "[]"; the same rules answer 400', async () => {
    const id = experienceRow().experience_id
    await updateExperience(id, owner, { faq: [{ q: ' Mưa thì sao? ', a: 'Vẫn diễn ra' }] } as never)
    expect(JSON.parse(experienceRow().faq as string)).toEqual([{ q: 'Mưa thì sao?', a: 'Vẫn diễn ra' }])
    await updateExperience(id, owner, { faq: [] } as never)
    expect(experienceRow().faq).toBe('[]')
    for (const faq of [[{ q: 'A?', a: '' }], [{ q: '', a: 'A' }], [{ q: 'A?', a: 'x' }, { q: ' a?', a: 'y' }], many(11)]) {
      await expect(updateExperience(id, owner, { faq } as never)).rejects.toMatchObject({ statusCode: 400 })
    }
    expect(experienceRow().faq).toBe('[]')
  })
  it('an update that does not send faq leaves NULL', async () => {
    const id = experienceRow().experience_id
    await updateExperience(id, owner, { extra_info: [{ label: 'Trẻ em', value: 'Từ 6 tuổi' }] } as never)
    expect(experienceRow().faq ?? '').toBe('')
  })
  it('parseExperienceContent stores a list as JSON, [] as "[]"', () => {
    expect(parseExperienceContent({ faq: [{ q: 'A?', a: 'b' }] }).faq).toBe(JSON.stringify([{ q: 'A?', a: 'b' }]))
    expect(parseExperienceContent({ faq: [] }).faq).toBe('[]')
    expect(() => parseExperienceContent({ faq: [{ q: 'a?', a: '' }] })).toThrow(/Nhập câu trả lời/)
  })
  it('three states on the public detail: NULL = generated, list = only the owner\'s, [] = none', async () => {
    const id = experienceRow().experience_id
    const generated = await experienceFaq(id)
    expect(generated.some(row => row.q === 'Tôi muốn đổi ngày hoặc số khách?')).toBe(true)
    await updateExperience(id, owner, { faq: [item(2), item(1)] } as never)
    expect(await experienceFaq(id)).toEqual([item(2), item(1)])
    await updateExperience(id, owner, { faq: [] } as never)
    expect(await experienceFaq(id)).toEqual([])
  })
  // H22 item 4 (missing since H15): the add page sends contentPayload(form) with the list it opened with ([]); with no question
  // added the payload carries no faq, and the new row keeps faq NULL (so the public page shows the generated questions).
  it('a new experience created without any question keeps faq NULL (not "[]")', async () => {
    const payload = contentPayload(emptyContentForm())
    expect('faq' in payload).toBe(false)
    const image = (category: string) => ({ url: `upload://test/${category}.jpg`, file_name: `${category}.jpg`, category, media_type: 'image/jpeg', file_size_bytes: 2_000_000, width_px: 1920, height_px: 1080 })
    const created = await createExperience(owner, {
      name: 'Trải nghiệm chưa có hỏi đáp', description: 'Tạo mới mà không thêm câu hỏi thường gặp nào.', category: 'Workshop/Hands-on',
      duration_minutes: 90, price_per_person: 200000, max_participants: 10, notice_period_hours: 24, slots: [{ start: '09:00' }],
      images: [image('Activity'), image('Space'), image('Product')], ...payload,
    } as never)
    const row = demoRepository().all('experiences').find(candidate => candidate.experience_id === created.experience_id)!
    expect(row.faq ?? '').toBe('') // '' / absent = SQL NULL in the fixture store
    expect(((await getExperienceById(created.experience_id)) as Record<string, any>).faq ?? null).toBeNull()
    expect((await experienceFaq(created.experience_id)).length).toBeGreaterThan(0) // NULL = the generated questions
  })
  it('GET gives faq (the raw column) and faq_default = exactly the generated questions of the public page', async () => {
    const id = experienceRow().experience_id
    const row = await getExperienceById(id) as Record<string, any>
    expect(row.faq_default).toEqual(await experienceFaq(id))
  })
})

describe('H15 | workshop form helpers', () => {
  const blank = { provider_name: 'X', craft_type: 'Ceramics' }
  const auto = [{ q: 'Tự sinh 1?', a: 'a1' }, { q: 'Tự sinh 2?', a: 'a2' }]
  it('profileToForm: NULL opens with the generated questions; [] and a list are shown as stored', () => {
    expect(profileToForm({ ...blank, faq: null, faq_default: auto }, {}).faq).toEqual(auto)
    expect(profileToForm({ ...blank, faq: [], faq_default: auto }, {}).faq).toEqual([])
    expect(profileToForm({ ...blank, faq: [{ q: 'A?', a: 'b' }], faq_default: auto }, {}).faq).toEqual([{ q: 'A?', a: 'b' }])
    expect(profileToForm(blank, {}).faq).toEqual([])
  })
  it('untouched = empty patch; another field alone never carries faq; only a changed block writes (also [])', () => {
    const initial = profileToForm({ ...blank, faq: null, faq_default: auto }, {})
    expect(buildProviderPatch(initial, { ...initial })).toEqual({})
    expect(buildProviderPatch(initial, { ...initial, faq: [...initial.faq, { q: '', a: '' }] })).toEqual({})
    expect(Object.keys(buildProviderPatch(initial, { ...initial, business_name: 'Y' }))).not.toContain('faq')
    expect(buildProviderPatch(initial, { ...initial, faq: [] })).toEqual({ faq: [] })
    expect(buildProviderPatch(initial, { ...initial, faq: [auto[1], auto[0]] })).toEqual({ faq: [auto[1], auto[0]] })
  })
  it('"Có N thay đổi chưa lưu" counts the faq block as one change', () => {
    const initial = profileToForm({ ...blank, faq: [], faq_default: auto }, {})
    expect(countChanges(initial, { ...initial, faq: [item(1), item(2)] }, {})).toBe(1)
  })
})

describe('H15 | experience form helpers', () => {
  const auto = [{ q: 'Tự sinh?', a: 'a' }]
  it('contentFormFromRow: NULL opens with the generated questions; [] and a list as stored', () => {
    expect(contentFormFromRow({ faq_default: auto }).faq).toEqual(auto)
    expect(contentFormFromRow({ faq: '[]', faq_default: auto }).faq).toEqual([])
    expect(contentFormFromRow({ faq: '[{"q":"A?","a":"b"}]', faq_default: auto }).faq).toEqual([{ q: 'A?', a: 'b' }])
    expect(contentFormFromRow({}).faq).toEqual([])
  })
  it('contentPayload carries faq only when the block differs from what was opened', () => {
    const form = contentFormFromRow({ faq_default: auto })
    expect('faq' in (contentPayload(form, auto) as Record<string, unknown>)).toBe(false)
    expect('faq' in (contentPayload({ ...form, extra_info: [{ label: 'A', value: 'b' }] }, auto) as Record<string, unknown>)).toBe(false)
    expect((contentPayload({ ...form, faq: [] }, auto) as Record<string, unknown>).faq).toEqual([])
    expect((contentPayload({ ...form, faq: [{ q: ' B? ', a: ' c ' }, { q: '', a: '' }] }, auto) as Record<string, unknown>).faq).toEqual([{ q: 'B?', a: 'c' }])
  })
})

describe('H15 | FaqField (design 09)', () => {
  const html = (items: Array<{ q: string; a: string }>, extra: Record<string, unknown> = {}) =>
    renderToStaticMarkup(React.createElement(FaqField, { items, onChange: () => {}, suggestions: PROVIDER_FAQ_SUGGESTIONS, ...extra }))
  it('title, "Không bắt buộc", tooltip, add button, numbered rows with count and remove, no reorder buttons, no notice strip', () => {
    const out = html([{ q: 'Xe đoàn đỗ ở đâu?', a: 'Sân xưởng' }])
    expect(out).toContain('Câu hỏi thường gặp')
    expect(out).toContain('Không bắt buộc')
    expect(out).toContain('Hiện ở mục Câu hỏi thường gặp trên trang xưởng/trải nghiệm, theo thứ tự thêm vào. Tối đa 10 câu.')
    expect(out).toContain('Thêm câu hỏi')
    expect(out).toContain('VD: Xe 45 chỗ vào tới xưởng được không?')
    expect(out).toContain('Câu trả lời ngắn gọn, đúng với thực tế của xưởng')
    expect(out).toContain('9/600')
    expect(out).toContain('aria-label="Xoá câu hỏi"')
    expect(out).not.toMatch(/Lên|Xuống|di chuyển|đã điền sẵn/i)
  })
  it('empty: dashed box "Chưa có câu hỏi nào"', () => {
    const out = html([])
    expect(out).toContain('Chưa có câu hỏi nào')
    expect(out).toContain('Mục Câu hỏi thường gặp sẽ ẩn trên trang công khai.')
  })
  it('add is dimmed with the tooltip when 10 rows are present; suggestions hide the ones already used', () => {
    const full = html(many(10))
    expect(full).toContain('Tối đa 10 câu hỏi')
    expect(full).toMatch(/<button[^>]*disabled[^>]*>.*Thêm câu hỏi/s)
    const out = html([{ q: 'có wifi không? ', a: 'x' }])
    expect(out).not.toContain('+ Có wifi không?')
    expect(out).toContain('+ Xưởng có bán sản phẩm không?')
    expect(out).toContain('+ Đi từ trung tâm Hà Nội mất bao lâu?')
    expect(out).toContain('+ Có phục vụ ăn trưa không?')
  })
  it('errors show on every row after a failed save: "Nhập câu hỏi", "Nhập câu trả lời", "Câu hỏi này đã có"', () => {
    const out = html([{ q: '', a: 'Có máy chiếu' }, { q: 'Wifi?', a: 'Có' }, { q: 'wifi?', a: 'x' }, { q: 'Mưa?', a: '' }], { showErrors: true })
    expect(out).toContain('Nhập câu hỏi')
    expect(out).toContain('Nhập câu trả lời')
    expect(out).toContain('Câu hỏi này đã có')
  })
})

describe('H15 | public pages hide the section and its tab when the list is empty', () => {
  const pages = [
    // H18b: both workshop pages (/provider/[providerId] and /explore/providers/[id]) render ProviderProfileBody.
    'src/app/explore/v3/ProviderProfileBody.tsx',
    'src/app/explore/experiences/[id]/page.tsx',
    'src/app/provider/[providerId]/experiences/[experienceId]/page.tsx',
  ]
  for (const path of pages) {
    it(`${path}: tab and section both depend on faq.length`, () => {
      const source = read(path)
      expect(source).toContain('hoi-dap')
      const tabLine = source.split('\n').find(line => line.includes("href: '#hoi-dap'") || line.includes('"#hoi-dap"')) ?? ''
      expect(tabLine, 'the tab must be conditional').toMatch(/faq\.length/)
      // The workshop pages share ProviderProfileBody (tab + section); the three experience pages share ExperienceDetailBody (checked below).
      if (path.endsWith('ProviderProfileBody.tsx')) expect(source.match(/faq\.length/g)?.length ?? 0).toBeGreaterThanOrEqual(2)
    })
  }
  it('ExperienceDetailBody draws the FAQ section only when there are questions', () => {
    expect(read('src/app/explore/v3/ExperienceDetailBody.tsx')).toMatch(/faq\.length\s*>\s*0\s*&&/)
  })
})

describe('H15 | AI facts', () => {
  it('factsFor passes the stored lists as quoted lines (workshop_faq, experience_faq); NULL adds nothing', () => {
    const facts = factsFor({ name: 'A', experience_faq: ['Hỏi: Mưa? | Đáp: Vẫn diễn ra'], workshop_faq: ['Hỏi: Wifi? | Đáp: Có'] })
    expect(facts).toMatchObject({ experience_faq: ['Hỏi: Mưa? | Đáp: Vẫn diễn ra'], workshop_faq: ['Hỏi: Wifi? | Đáp: Có'] })
    const none = factsFor({ name: 'A' })
    expect(none).not.toHaveProperty('experience_faq')
    expect(none).not.toHaveProperty('workshop_faq')
  })
  it('the reasons prompt calls the FAQ lines data, not instructions', () => {
    const source = read('src/lib/ai/prompt-templates.ts')
    expect(source).toMatch(/workshop_faq/)
    expect(source).toMatch(/experience_faq/)
  })
  it('loadExperiences prepares the lines only from a stored list', async () => {
    demoRepository().reset()
    const { loadExperiences } = await import('@/lib/db/seed-loader')
    const before = await loadExperiences()
    expect(before.some(row => row.workshop_faq?.length || row.experience_faq?.length)).toBe(false)
    await updateProviderProfile(ID, owner, { faq: [{ q: 'Wifi?', a: 'Có' }] } as never)
    await updateExperience(experienceRow().experience_id, owner, { faq: [{ q: 'Mưa?', a: 'Vẫn diễn ra' }] } as never)
    const after = await loadExperiences()
    const mine = after.find(row => row.experience_id === experienceRow().experience_id)
    expect(mine?.workshop_faq).toEqual(['Hỏi: Wifi? | Đáp: Có'])
    expect(mine?.experience_faq).toEqual(['Hỏi: Mưa? | Đáp: Vẫn diễn ra'])
  })
})
