/**
 * H20c (Khánh Linh, 12/12): the top of the workshop page and of the experience detail page, on both sides.
 * - Workshop page (/explore/providers/[id] agency + guest, /provider/[providerId] owner preview): no "NGHỀ · LÀNG" eyebrow,
 *   no initials avatar left of the name; h1 (name) and the address line start at the left edge; the round chat / edit button
 *   on the right stays.
 * - Experience detail (/explore/experiences/[id] agency + guest, screen 33 /provider/[providerId]/experiences/[experienceId]):
 *   no "NGHỀ · LÀNG" eyebrow above the name; the rest stays as in H20 (status pill + pencil on the title row of screen 33).
 * - Without the eyebrow the h1 needs no top margin (it only made the gap under the eyebrow).
 * Experience cards elsewhere keep their craft label.
 */
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

;(globalThis as { React?: typeof React }).React = React
let account = 'agency'
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => ({ value: account }) }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), useParams: () => ({}), usePathname: () => '/', useSearchParams: () => new URLSearchParams(), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))

import { demoRepository } from '@/lib/demo/json-repository'
import { loadExperienceSlots, loadExploreRuntime } from '@/lib/explore/seed-repository'
import { detailView } from '@/lib/explore/v3-detail'
import { providerView } from '@/lib/explore/v3-provider'
import ExperienceEntry from '@/app/explore/experiences/[id]/page'
import ProviderPage from '@/app/explore/providers/[id]/page'
import ProviderProfilePage from '@/app/provider/[providerId]/page'
import ProviderExperienceDetail from '@/app/provider/[providerId]/experiences/[experienceId]/page'

const BAT_TRANG = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
const head = (html: string) => {
  const start = html.indexOf('<section id="tong-quan"')
  return html.slice(start, html.indexOf('v3d-hero', start))
}
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()

const pages = {
  'agency workshop page': async () => { account = 'agency'; return renderToStaticMarkup(await ProviderPage({ params: { id: BAT_TRANG }, searchParams: {} })) },
  'guest workshop page': async () => { account = 'guest'; return renderToStaticMarkup(await ProviderPage({ params: { id: BAT_TRANG }, searchParams: {} })) },
  'owner workshop preview': async () => { account = 'provider'; return renderToStaticMarkup(await ProviderProfilePage({ params: { providerId: BAT_TRANG } })) },
  'agency experience detail': async () => { account = 'agency'; return renderToStaticMarkup(await ExperienceEntry({ params: { id: EXPERIENCE }, searchParams: {} })) },
  'guest experience detail': async () => { account = 'guest'; return renderToStaticMarkup(await ExperienceEntry({ params: { id: EXPERIENCE }, searchParams: {} })) },
  'screen 33': async () => { account = 'provider'; return renderToStaticMarkup(await ProviderExperienceDetail({ params: { providerId: BAT_TRANG, experienceId: EXPERIENCE }, searchParams: {} })) },
}

describe('H20c | top of the workshop page and the experience detail page', () => {
  beforeEach(() => demoRepository().reset())

  for (const [name, render] of Object.entries(pages)) {
    it(`${name}: no "NGHỀ · LÀNG" eyebrow at the top`, async () => {
      const seed = await loadExploreRuntime()
      const eyebrows = [
        providerView(seed, BAT_TRANG, { kind: 'guest' }, new Date(), false)!.eyebrow,
        detailView(seed, EXPERIENCE, { kind: 'guest' }, { date: '', guests: null }, await loadExperienceSlots(), false)!.eyebrow,
      ]
      expect(eyebrows[0]).toContain(' · ')
      const top = head(await render())
      expect(top, 'top found').toContain('<h1')
      expect(top).not.toContain('v3d-eyebrow')
      for (const eyebrow of eyebrows) expect(text(top)).not.toContain(eyebrow)
    })
  }

  for (const name of ['agency workshop page', 'guest workshop page', 'owner workshop preview'] as const) {
    it(`${name}: no initials avatar; h1 is the workshop name, first in its block, with the address under it`, async () => {
      const seed = await loadExploreRuntime()
      const view = providerView(seed, BAT_TRANG, { kind: 'guest' }, new Date(), false)!
      const top = head(await pages[name]())
      expect(top).not.toContain('v3p-mark')
      expect(top).not.toContain(`>${view.initials}<`)
      // H20d (13/12): the address line now starts with MapPin and the "Làng …" link (tests/unit/h20d-dau-trang-lech-link-lang.test.ts).
      expect(top).toMatch(new RegExp(`<div class="v3p-head__who"><div><h1 class="v3d-h1 v3p-h1">${view.name}</h1><p class="v3d-provider"><svg[^>]*>[\\s\\S]*?</svg><span><a [^>]*>${view.villageTitle}</a> · ${view.address}</span></p></div></div>`))
    })
  }

  it('the round chat button stays on the workshop page (agency and guest), the edit button on the owner preview', async () => {
    expect(head(await pages['agency workshop page']())).toMatch(/class="v3p-chat"[^>]*Nhắn tin cho xưởng|Nhắn tin cho xưởng[^<]*"[^>]*class="v3p-chat"|v3p-chat[\s\S]*Nhắn tin cho xưởng/)
    // H29: the guest's round button goes to login and back to this page (/login?next=…), named "Đăng nhập để nhắn xưởng".
    expect(head(await pages['guest workshop page']())).toMatch(/<a class="v3p-chat" aria-label="Đăng nhập để nhắn xưởng"[^>]*href="\/login\?next=%2Fexplore%2Fproviders%2F[^"]+"|<a href="\/login\?next=%2Fexplore%2Fproviders%2F[^"]+" class="v3p-chat" aria-label="Đăng nhập để nhắn xưởng"/)
    expect(head(await pages['owner workshop preview']())).toMatch(/class="v3p-chat" aria-label="Sửa hồ sơ xưởng"/)
  })

  it('screen 33: the title row still is h1, status pill and pencil, and nothing sits above it', async () => {
    const top = head(await pages['screen 33']())
    expect(top).toMatch(/<div class="v3d-titlebar v3d-titlebar--preview"><div class="v3d-tb__row"><h1 class="v3d-h1">[^<]+<\/h1><div class="v3d-tb__ctl"><span class="pv3-pill-on" role="status">Đang hiển thị công khai<\/span><a [^>]*aria-label="Sửa trải nghiệm"/)
    expect(top.indexOf('v3d-provider')).toBeLessThan(top.indexOf('v3d-fromprice'))
  })

  it('agency/guest experience detail: the title block starts with the h1, then the workshop line, then the price group', async () => {
    const top = head(await pages['agency experience detail']())
    expect(top).toMatch(/<div class="v3d-titlebar"><div><h1 class="v3d-h1">[^<]+<\/h1><p class="v3d-provider">/)
    expect(top.indexOf('v3d-provider')).toBeLessThan(top.indexOf('v3d-fromprice'))
  })

  it('CSS: no top margin left on the h1 that the eyebrow needed; the unused avatar rule is gone', () => {
    const css = readFileSync('src/app/explore/v3/explore-v3.css', 'utf8')
    expect(css).toMatch(/\.v3d-titlebar \.v3d-h1 \{ margin-top: 0; \}/)
    expect(css).toMatch(/\.v3p-h1 \{ margin-top: 0; \}/)
    expect(css).not.toContain('.v3p-mark')
  })
})
