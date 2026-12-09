import { beforeEach, describe, expect, it } from 'vitest'
import { POST as postExperienceRoute } from '@/app/api/prf/experience/route'
import { PATCH as patchExperienceRoute } from '@/app/api/prf/experience/[experienceId]/route'
import { ExperienceCreateSchema, ExperienceUpdateSchema } from '@/lib/prf/validators'
import { categoriesLiteral, checkCategoryInput, parseCategoryList, readCategories, readCategoryOther, sharesCategory } from '@/lib/prf/experience-categories'
import { demoRepository } from '@/lib/demo/json-repository'
import { providerSession, SEED_IDS, demoCookie } from '../helpers/mockSession'

// Xưởng H4 (decision 07/12): an Experience has one or more of the five activity types plus an optional free-text "Khác".
// The old single `category` column stays and always equals the first type, so code that only reads it keeps working.
const image = (category: string) => ({ url: `https://img.test/${category}.jpg`, category, media_type: 'image/jpeg', file_size_bytes: 1000000, width_px: 1920, height_px: 1080 })
const base = {
  name: 'Trải nghiệm nhiều loại', description: 'Mô tả hợp lệ cho trải nghiệm kiểm thử.',
  duration_minutes: 90, price_per_person: 180000, max_participants: 8, notice_period_hours: 12,
  experience_location_address: 'Bát Tràng, Gia Lâm, Hà Nội', slots: [{ start: '09:00' }],
  images: [image('Activity'), image('Space'), image('Product')],
}
const owner = providerSession(SEED_IDS.provider1Verified, SEED_IDS.provider1VerifiedUserId)
const request = (method: string, url: string, body: unknown) => new Request(url, {
  method, headers: { cookie: demoCookie(owner), 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})
const create = (extra: Record<string, unknown>) => postExperienceRoute(request('POST', 'http://localhost:3000/api/prf/experience', { ...base, ...extra }))
const stored = (name = base.name) => demoRepository().find('experiences', row => row.name === name)

describe('H4 readCategories / categoriesLiteral (the one reader and writer)', () => {
  it('reads an array, JSON text, a PostgreSQL literal and the old single value', () => {
    expect(readCategories({ categories: ['Combo', 'Sightseeing'] })).toEqual(['Combo', 'Sightseeing'])
    expect(readCategories({ categories: '["Combo","Sightseeing"]', category: 'Combo' })).toEqual(['Combo', 'Sightseeing'])
    expect(readCategories({ categories: '{"Cultural Show",Combo}', category: 'x' })).toEqual(['Cultural Show', 'Combo'])
    expect(readCategories({ category: 'Sightseeing' })).toEqual(['Sightseeing'])
    expect(readCategories({ categories: '{}', category: 'Combo' })).toEqual(['Combo'])
    expect(readCategories({ categories: '', category: '' })).toEqual([])
  })
  it('drops unknown values and duplicates; the literal round-trips', () => {
    expect(readCategories({ categories: ['Combo', 'Pottery', 'Combo'] })).toEqual(['Combo'])
    const list = ['Workshop/Hands-on', 'Cultural Show']
    expect(categoriesLiteral(list)).toBe('{"Workshop/Hands-on","Cultural Show"}')
    expect(parseCategoryList(categoriesLiteral(list))).toEqual(list)
  })
  it('readCategoryOther trims and NULL reads as empty; sharesCategory is any-match', () => {
    expect(readCategoryOther({ category_other: '  Kể chuyện  ' })).toBe('Kể chuyện')
    expect(readCategoryOther({ category_other: '' })).toBe('')
    expect(sharesCategory(['Combo', 'Sightseeing'], ['Sightseeing'])).toBe(true)
    expect(sharesCategory(['Combo'], ['Sightseeing'])).toBe(false)
  })
})

describe('H4 checkCategoryInput', () => {
  it('create needs at least one type; empty, unknown and duplicate are refused', () => {
    expect(checkCategoryInput({}, true)).toMatchObject({ ok: false })
    expect(checkCategoryInput({ categories: [] }, true)).toMatchObject({ ok: false, message: 'Chọn ít nhất một loại hoạt động.' })
    expect(checkCategoryInput({ categories: ['Ceramics'] }, true)).toMatchObject({ ok: false })
    expect(checkCategoryInput({ categories: ['Combo', 'Combo'] }, true)).toMatchObject({ ok: false, message: 'Mỗi loại hoạt động chỉ chọn một lần.' })
    expect(checkCategoryInput({ categories: ['Combo', 'Sightseeing'] }, true)).toEqual({ ok: true, categories: ['Combo', 'Sightseeing'] })
  })
  it('the old single `category` still works, `categories` wins when both come', () => {
    expect(checkCategoryInput({ category: 'Combo' }, true)).toEqual({ ok: true, categories: ['Combo'] })
    expect(checkCategoryInput({ category: 'Combo', categories: ['Sightseeing'] }, true)).toEqual({ ok: true, categories: ['Sightseeing'] })
  })
  it('"Khác": null clears, blank is refused, 60 is the limit, line breaks collapse', () => {
    expect(checkCategoryInput({ categories: ['Combo'], category_other: null }, true)).toEqual({ ok: true, categories: ['Combo'], category_other: '' })
    for (const blank of ['', '   ', '\n\t']) expect(checkCategoryInput({ categories: ['Combo'], category_other: blank }, true), JSON.stringify(blank)).toMatchObject({ ok: false, message: 'Nhập loại hoạt động khác.' })
    expect(checkCategoryInput({ categories: ['Combo'], category_other: 'x'.repeat(60) }, true)).toMatchObject({ ok: true })
    expect(checkCategoryInput({ categories: ['Combo'], category_other: 'x'.repeat(61) }, true)).toMatchObject({ ok: false, message: 'Loại hoạt động khác tối đa 60 ký tự.' })
    expect(checkCategoryInput({ categories: ['Ceramics'] }, true)).toMatchObject({ ok: false, message: 'Loại hoạt động không hợp lệ.' })
    expect(checkCategoryInput({ categories: ['Combo'], category_other: ' Kể chuyện\nbên bếp  lửa ' }, true)).toMatchObject({ ok: true, category_other: 'Kể chuyện bên bếp lửa' })
  })
  it('update: nothing sent is fine; category_other alone is fine', () => {
    expect(checkCategoryInput({}, false)).toEqual({ ok: true })
    expect(checkCategoryInput({ category_other: 'Hát ru' }, false)).toEqual({ ok: true, category_other: 'Hát ru' })
  })
})

describe('H4 schemas accept the new fields and still accept the old one', () => {
  const body = { ...base, images: base.images }
  it('Create accepts categories, or the old category', () => {
    expect(ExperienceCreateSchema.safeParse({ ...body, categories: ['Combo', 'Sightseeing'], category_other: 'Hát ru' }).success).toBe(true)
    expect(ExperienceCreateSchema.safeParse({ ...body, category: 'Combo' }).success).toBe(true)
  })
  it('Update accepts either on its own', () => {
    expect(ExperienceUpdateSchema.safeParse({ categories: ['Combo'] }).success).toBe(true)
    expect(ExperienceUpdateSchema.safeParse({ category: 'Combo' }).success).toBe(true)
    expect(ExperienceUpdateSchema.safeParse({ category_other: null }).success).toBe(true)
  })
})

describe('H4 save through the API', () => {
  beforeEach(() => demoRepository().reset())

  it('saves several types: `category` is the first, `categories` is the literal, "Khác" is kept', async () => {
    const res = await create({ categories: ['Cultural Show', 'Workshop/Hands-on'], category_other: 'Kể chuyện nghề bên bếp lửa' })
    expect(res.status).toBe(201)
    const row = stored()!
    expect(row.category).toBe('Cultural Show')
    expect(row.categories).toBe('{"Cultural Show","Workshop/Hands-on"}')
    expect(row.category_other).toBe('Kể chuyện nghề bên bếp lửa')
    expect(readCategories(row)).toEqual(['Cultural Show', 'Workshop/Hands-on'])
  })
  it('an old client that sends only `category` still saves, as one type and no "Khác"', async () => {
    const res = await create({ category: 'Sightseeing' })
    expect(res.status).toBe(201)
    expect(stored()).toMatchObject({ category: 'Sightseeing', categories: '{"Sightseeing"}', category_other: '' })
  })
  it('refuses no type, a duplicate, an unknown value and an empty "Khác" with 400 and saves nothing', async () => {
    for (const extra of [{ categories: [] }, { categories: ['Combo', 'Combo'] }, { categories: ['Ceramics'] }, { categories: ['Combo'], category_other: '  ' }, { categories: ['Combo'], category_other: 'x'.repeat(61) }]) {
      const res = await create(extra)
      expect(res.status, JSON.stringify(extra)).toBe(400)
    }
    expect(stored()).toBeUndefined()
  })
  it('PATCH changes the types and the "Khác" text; null removes it; an old client PATCH {category} resets to that one type', async () => {
    const made = await (await create({ categories: ['Sightseeing'] })).json()
    const id = made.experience_id as string
    const patch = (body: unknown) => patchExperienceRoute(request('PATCH', `http://localhost:3000/api/prf/experience/${id}`, body), { params: { experienceId: id } })
    const row = () => demoRepository().find('experiences', r => r.experience_id === id)!
    expect((await patch({ categories: ['Combo', 'Culinary/Tasting'], category_other: 'Hát ru' })).status).toBe(200)
    expect(row()).toMatchObject({ category: 'Combo', categories: '{"Combo","Culinary/Tasting"}', category_other: 'Hát ru' })
    expect((await patch({ category_other: null })).status).toBe(200)
    expect(row().category_other).toBe('')
    expect((await patch({ category: 'Sightseeing' })).status).toBe(200)
    expect(row()).toMatchObject({ category: 'Sightseeing', categories: '{"Sightseeing"}' })
    expect((await patch({ categories: [] })).status).toBe(400)
    expect(row().categories).toBe('{"Sightseeing"}')
  })
})
