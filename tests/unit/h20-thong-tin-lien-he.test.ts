/**
 * H20 (design thiet-ke-1212, screens 12–15, approved by Khánh Linh 12/12):
 * - 12: the experience detail (agency, guest, owner preview = screen 33) gets a tab and a block "Thông tin & liên hệ" between
 *   "Chính sách" and "Câu hỏi thường gặp": up to 9 rows in the `v3p-kv` style of the workshop page, an empty row is hidden.
 *   Phone and e-mail come from the published version's contact_information; a guest gets neither (not in the view model, not
 *   in the HTML) but the line "Đăng nhập tài khoản công ty lữ hành để xem". The workshop name links to the workshop page of
 *   the viewer's side (/explore/providers/[id] or /provider/[id]), without underline.
 * - 13: the workshop page (both sides) has no "Lịch trống" tab or month calendar any more; the cards stay as they are.
 * - 14: screen 33 has no "Xem trước" chip; name left, status pill + pencil right on the same row; then the workshop line.
 * - 15: each row of "Trải nghiệm của xưởng" has an eye link before the pencil and the trash: Xem trước · Sửa · Xoá.
 */
import { existsSync, readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

;(globalThis as { React?: typeof React }).React = React
let account = 'agency'
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => ({ value: account }) }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), useParams: () => ({}), usePathname: () => '/', useSearchParams: () => new URLSearchParams(), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))

import { demoRepository } from '@/lib/demo/json-repository'
import { withApplicationStore } from '@/lib/db/application-store'
import { invalidateReadCache } from '@/lib/db/read-cache'
import { currentServerSession } from '@/lib/auth/server-session'
import { loadExperienceSlots, loadExploreRuntime } from '@/lib/explore/seed-repository'
import { detailView } from '@/lib/explore/v3-detail'
import ExperienceEntry from '@/app/explore/experiences/[id]/page'
import ProviderPage from '@/app/explore/providers/[id]/page'
import ProviderProfilePage from '@/app/provider/[providerId]/page'
import ProviderExperienceDetail from '@/app/provider/[providerId]/experiences/[experienceId]/page'
import ExperienceManagementPage from '@/app/provider/[providerId]/experiences/page'
import { countingStore } from '../helpers/counting-store'

const BAT_TRANG = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
const PHONE = '+84963000000'
const EMAIL = 'langnghe1@example.invalid'
const LOCKED = 'Đăng nhập tài khoản công ty lữ hành để xem'
const ALL_LABELS = ['Địa điểm tổ chức', 'Xưởng tổ chức', 'Giờ nhận đoàn', 'Thời lượng mỗi ca', 'Sức chứa', 'Ngôn ngữ hướng dẫn', 'Thanh toán', 'Điện thoại', 'Email']
const text = (html: string) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
const section = (html: string, id: string) => html.match(new RegExp(`<section id="${id}"[\\s\\S]*?</section>`))?.[0] ?? ''
const tabs = (html: string) => [...(html.match(/<nav class="v3d-tabs(?: v3d-tabs--agency)?"[\s\S]*?<\/nav>/)?.[0] ?? '').matchAll(/<a href="(#[^"]+)"[^>]*>([^<]+)<\/a>/g)].map(match => match[2].replace(/&amp;/g, '&'))
const labels = (block: string) => [...block.matchAll(/<div class="v3p-kvi">[\s\S]*?<b>([^<]+)<\/b>/g)].map(match => match[1])

const agencyViewer = { kind: 'agency', agencyId: '__test__' } as const
const guestViewer = { kind: 'guest' } as const

describe('H20 | detailView "Thông tin & liên hệ" rows', () => {
  beforeEach(() => demoRepository().reset())

  it('an agency gets the rows in the design order, phone and e-mail from the published contact_information', async () => {
    const seed = await loadExploreRuntime()
    const view = detailView(seed, EXPERIENCE, agencyViewer as never, { date: '', guests: null }, await loadExperienceSlots(), true)!
    const got = view.info.map(row => row.label)
    expect(got).toEqual(ALL_LABELS.filter(label => got.includes(label)))
    for (const label of ['Địa điểm tổ chức', 'Xưởng tổ chức', 'Thời lượng mỗi ca', 'Sức chứa', 'Thanh toán', 'Điện thoại', 'Email']) expect(got, label).toContain(label)
    const value = (label: string) => view.info.find(row => row.label === label)!
    expect(value('Điện thoại')).toMatchObject({ value: PHONE, locked: false })
    expect(value('Email')).toMatchObject({ value: EMAIL, locked: false })
    expect(value('Xưởng tổ chức').value).toBe(view.providerLine.split(' · ')[0])
    expect(value('Xưởng tổ chức').note).toBe('nghệ nhân Kiều Anh Thư')
    expect(value('Địa điểm tổ chức').value).toMatch(/^Thôn nghề truyền thống, Bát Tràng, Gia Lâm, Hà Nội( · cách trung tâm khoảng [\d,.]+ km)?$/)
    expect(value('Sức chứa').value).toMatch(/^Tối đa \d+ khách mỗi ca$/)
    expect(value('Thanh toán').value).toBe('Mã QR, tiền vào thẳng tài khoản của xưởng')
  })

  it('a guest gets no phone number and no e-mail anywhere in the view model, only the locked rows', async () => {
    const seed = await loadExploreRuntime()
    const view = detailView(seed, EXPERIENCE, guestViewer as never, { date: '', guests: null }, await loadExperienceSlots(), true)!
    const serialized = JSON.stringify(view)
    expect(serialized).not.toContain(PHONE)
    expect(serialized).not.toContain(EMAIL)
    expect(view.info.find(row => row.label === 'Điện thoại')).toEqual({ label: 'Điện thoại', value: '', locked: true })
    expect(view.info.find(row => row.label === 'Email')).toEqual({ label: 'Email', value: '', locked: true })
  })

  it('an empty row is hidden: no languages, payments off, no contact, no address, no artisan', async () => {
    const seed = await loadExploreRuntime()
    const experience = seed.experiences.find(row => row.experience_id === EXPERIENCE)!
    experience.guide_languages = ''
    experience.experience_location_address = ''
    const profile = seed.provider_profiles.find(row => row.provider_id === BAT_TRANG)!
    const version = seed.provider_profile_versions.find(row => row.provider_id === BAT_TRANG && row.version_no === profile.published_version_no)!
    version.contact_information = '{}'
    version.artisan_names = ''
    const view = detailView(seed, EXPERIENCE, agencyViewer as never, { date: '', guests: null }, [], false)!
    const got = view.info.map(row => row.label)
    for (const label of ['Ngôn ngữ hướng dẫn', 'Thanh toán', 'Điện thoại', 'Email']) expect(got, label).not.toContain(label)
    // The experience address is empty: the published version's address is used instead.
    expect(view.info.find(row => row.label === 'Địa điểm tổ chức')!.value.startsWith(version.location_address)).toBe(true)
    expect(view.info.find(row => row.label === 'Xưởng tổ chức')!.note).toBe('')
    version.location_address = ''
    village(seed).distance_km = ''
    const bare = detailView(seed, EXPERIENCE, guestViewer as never, { date: '', guests: null }, [], false)!
    expect(bare.info.map(row => row.label)).not.toContain('Địa điểm tổ chức')
    expect(bare.info.map(row => row.label)).not.toContain('Điện thoại')
  })
  function village(seed: Awaited<ReturnType<typeof loadExploreRuntime>>) {
    const profile = seed.provider_profiles.find(row => row.provider_id === BAT_TRANG)!
    return seed.villages.find(row => row.village_id === profile.village_id)!
  }
})

describe('H20 | experience detail pages', () => {
  beforeEach(() => demoRepository().reset())
  const explore = async (who: string) => { account = who; return renderToStaticMarkup(await ExperienceEntry({ params: { id: EXPERIENCE }, searchParams: {} })) }
  const preview = async () => { account = 'provider'; return renderToStaticMarkup(await ProviderExperienceDetail({ params: { providerId: BAT_TRANG, experienceId: EXPERIENCE }, searchParams: {} })) }

  it('the tab "Thông tin & liên hệ" sits between "Chính sách" and "Câu hỏi thường gặp" on every side', async () => {
    for (const html of [await explore('agency'), await explore('guest'), await preview()]) {
      const list = tabs(html)
      const at = list.indexOf('Thông tin & liên hệ')
      expect(at, list.join(' | ')).toBeGreaterThan(-1)
      expect(list[at - 1]).toBe('Chính sách')
      if (list.includes('Câu hỏi thường gặp')) expect(list[at + 1]).toBe('Câu hỏi thường gặp')
      expect(html).toContain('<a href="#thong-tin"')
      const block = section(html, 'thong-tin')
      expect(block).toContain('v3-card v3p-kv')
      expect(block).toContain('class="v3p-kvg"')
      expect(html.indexOf('id="chinh-sach"')).toBeLessThan(html.indexOf('id="thong-tin"'))
      if (html.includes('id="hoi-dap"')) expect(html.indexOf('id="thong-tin"')).toBeLessThan(html.indexOf('id="hoi-dap"'))
    }
  })

  it('agency: the block shows phone and e-mail; the workshop links to /explore/providers/[id] without underline', async () => {
    const html = await explore('agency')
    const block = section(html, 'thong-tin')
    expect(labels(block)).toEqual(ALL_LABELS.filter(label => labels(block).includes(label)))
    expect(text(block)).toContain(PHONE)
    expect(text(block)).toContain(EMAIL)
    expect(text(block)).not.toContain(LOCKED)
    expect(block).toMatch(new RegExp(`<a class="v3-wlink v3-wlink--plain" href="/explore/providers/${BAT_TRANG}">[^<]+</a> · nghệ nhân Kiều Anh Thư`))
    const head = html.match(/<p class="v3d-provider">[\s\S]*?<\/p>/)?.[0] ?? ''
    expect(head).toMatch(new RegExp(`<a class="v3-wlink v3-wlink--plain" href="/explore/providers/${BAT_TRANG}">`))
  })

  it('guest: neither the phone number nor the e-mail is in the HTML; both rows say how to see them', async () => {
    const html = await explore('guest')
    expect(html).not.toContain(PHONE)
    expect(html).not.toContain(EMAIL)
    const block = section(html, 'thong-tin')
    expect(labels(block)).toContain('Điện thoại')
    expect(labels(block)).toContain('Email')
    expect(text(block).split(LOCKED).length - 1).toBe(2)
    expect(block).toMatch(new RegExp(`href="/explore/providers/${BAT_TRANG}"`))
  })

  it('screen 33: phone and e-mail shown, workshop links to /provider/[id], no link to the agency side in the header or the block', async () => {
    const html = await preview()
    const block = section(html, 'thong-tin')
    expect(text(block)).toContain(PHONE)
    expect(text(block)).toContain(EMAIL)
    expect(block).toMatch(new RegExp(`<a class="v3-wlink v3-wlink--plain" href="/provider/${BAT_TRANG}">`))
    const head = html.match(/<p class="v3d-provider">[\s\S]*?<\/p>/)?.[0] ?? ''
    expect(head).toMatch(new RegExp(`<a class="v3-wlink v3-wlink--plain" href="/provider/${BAT_TRANG}">`))
    expect(html).not.toContain(`href="/explore/providers/${BAT_TRANG}"`)
  })

  it('screen 33: no "Xem trước"; name left, status pill and pencil right on one row, then the workshop line', async () => {
    const html = await preview()
    expect(text(html)).not.toContain('Xem trước')
    expect(html).not.toContain('pv3-preview')
    const row = html.match(/<div class="v3d-tb__row">([\s\S]*?)<\/div><p class="v3d-provider">/)?.[1] ?? ''
    expect(row, 'title row').toMatch(/^<h1 class="v3d-h1">[^<]+<\/h1><div class="v3d-tb__ctl"><span class="pv3-pill-on" role="status">Đang hiển thị công khai<\/span><a [^>]*aria-label="Sửa trải nghiệm"/)
    expect(html).not.toContain('v3d-eyebrow') // H20c: no craft · village eyebrow above the title row
    expect(html.indexOf('v3d-provider')).toBeLessThan(html.indexOf('v3d-fromprice'))
    const css = readFileSync('src/app/provider/v3/provider-v3.css', 'utf8')
    expect(css).toMatch(/\.v3d-tb__row \{[^}]*display: flex[^}]*flex-wrap: wrap/)
  })

  it('.v3-wlink--plain removes the underline; .v3-wlink itself keeps it', () => {
    const css = readFileSync('src/app/explore/v3/explore-v3.css', 'utf8')
    expect(css).toMatch(/\.v3-wlink \{[^}]*text-decoration: underline/)
    expect(css).toMatch(/\.v3-wlink--plain \{[^}]*text-decoration: none/)
  })
})

describe('H20 | workshop page without "Lịch trống" (both sides)', () => {
  beforeEach(() => demoRepository().reset())
  const pages = async () => {
    account = 'agency'
    const agency = renderToStaticMarkup(await ProviderPage({ params: { id: BAT_TRANG }, searchParams: {} }))
    account = 'provider'
    const owner = renderToStaticMarkup(await ProviderProfilePage({ params: { providerId: BAT_TRANG } }))
    return { agency, owner }
  }

  it('has no "Lịch trống" tab and no month calendar; the other tabs keep their order', async () => {
    for (const [side, html] of Object.entries(await pages())) {
      expect(tabs(html), side).not.toContain('Lịch trống')
      expect(html, side).not.toContain('href="#lich"')
      expect(html, side).not.toContain('id="lich"')
      expect(html, side).not.toContain('v3p-mgrid')
      expect(tabs(html).slice(0, 3), side).toEqual(['Tổng quan', 'Trải nghiệm', 'Thông tin & liên hệ'])
    }
  })

  it('no experience card points at the removed "#lich" of the workshop page', async () => {
    const { agency, owner } = await pages()
    expect(agency).not.toMatch(new RegExp(`href="/explore/providers/${BAT_TRANG}[^"]*#lich"`))
    expect(owner).not.toMatch(new RegExp(`href="/provider/${BAT_TRANG}[^"]*#lich"`))
    expect(text(section(agency, 'trai-nghiem'))).toContain('Xem chi tiết')
    expect(text(section(owner, 'trai-nghiem'))).toContain('Xem chi tiết')
  })

  it('the pages no longer compute or read the calendar; the unused component is deleted', () => {
    for (const path of ['src/app/explore/providers/[id]/page.tsx', 'src/app/provider/[providerId]/page.tsx']) {
      const source = readFileSync(path, 'utf8')
      expect(source, path).not.toMatch(/monthCalendar|defaultCalendarDay|loadProviderCalendarSeed|MonthCalendar/)
    }
    expect(existsSync('src/app/explore/providers/[id]/MonthCalendar.tsx')).toBe(false)
  })

  it('egress: screen 30 makes no keyed read of bookings or opening hours (the calendar queries are gone)', async () => {
    account = 'provider'
    demoRepository().reset()
    const { store } = countingStore()
    const keyed: string[] = []
    const wrapped = { ...store, where: async (...args: Parameters<NonNullable<typeof store.where>>) => { keyed.push(String(args[0])); return store.where!(...args) } }
    await withApplicationStore(wrapped as typeof store, async () => { renderToStaticMarkup(await ProviderProfilePage({ params: { providerId: BAT_TRANG } })) })
    expect(keyed).not.toContain('bookings')
    expect(keyed).not.toContain('provider_operating_hours')
  })

  it('egress: the info block adds no query to the experience detail (the page reads what its loaders read, nothing more)', async () => {
    account = 'agency'
    const measure = async (work: () => Promise<unknown>) => {
      demoRepository().reset()
      invalidateReadCache()
      const { store, meter } = countingStore()
      await withApplicationStore(store, work)
      return { queries: meter.queries, rows: meter.rows, tables: Object.keys(meter.byTable).sort() }
    }
    const loaders = await measure(async () => { await currentServerSession(); await loadExploreRuntime(); await loadExperienceSlots() })
    const page = await measure(async () => { renderToStaticMarkup(await ExperienceEntry({ params: { id: EXPERIENCE }, searchParams: {} })) })
    expect(page).toEqual(loaders)
  })
})

describe('H20 | "Trải nghiệm của xưởng": eye link before the pencil and the trash', () => {
  beforeEach(() => demoRepository().reset())
  it('every row has Xem trước · Sửa · Xoá; the eye opens screen 33 of that experience in the same tab', async () => {
    account = 'provider'
    const html = renderToStaticMarkup(await ExperienceManagementPage({ params: { providerId: BAT_TRANG }, searchParams: {} }))
    const rows = [...html.matchAll(/<li class="pv3-xrow">([\s\S]*?)<\/li>/g)].map(match => match[1])
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      const name = text(row.match(/<h2 class="pv3-xrow__name">([\s\S]*?)<\/h2>/)?.[1] ?? '')
      const href = row.match(/<h2 class="pv3-xrow__name"><a href="([^"]+)"/)?.[1] ?? ''
      const actions = row.match(/<div class="pv3-xrow__actions">([\s\S]*)<\/div>/)?.[1] ?? ''
      const controls = [...actions.matchAll(/<(a|button) ([^>]*)>/g)].map(match => match[2])
      expect(controls.length, name).toBe(3)
      expect(controls[0]).toMatch(/class="pv3-iconbtn"/)
      expect(controls[0]).toContain(`href="${href}"`)
      expect(controls[0]).toContain(`aria-label="Xem trước ${name}"`)
      expect(controls[0]).toContain('title="Xem trước"')
      expect(controls[0]).not.toContain('target=')
      expect(controls[1]).toContain(`aria-label="Sửa ${name}"`)
      expect(controls[2]).toContain(`aria-label="Xoá ${name}"`)
    }
  })
})
