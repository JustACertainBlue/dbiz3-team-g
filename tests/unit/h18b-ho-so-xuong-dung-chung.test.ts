/**
 * H18b (Khánh Linh, 13/12): one body for the workshop profile page of both sides, and no underline on breadcrumbs.
 * - /explore/providers/[id] (Tour Agency = DSC122, Guest = DSC123) and /provider/[providerId] (owner preview, screen 30)
 *   render the same `ProviderProfileBody` with mode `agency` | `guest` | `preview`; the two page.tsx files keep only
 *   data loading and the access check. Markup of the three modes is pinned to the markup before the merge
 *   (tests/fixtures/h18b/*.html, captured on origin/main 3863012) and the store reads of both pages are pinned too.
 * - `.v3-crumbs a` (every page with a breadcrumb) and the workshop link in the owner box of the experience detail
 *   ("Chủ <Xưởng …>") have no underline; colour, hover and the global focus ring stay.
 *   Other links keep theirs: "Xem lịch sử đặt chỗ", AI chips, links inside sentences (`.v3-wlink`), result cards.
 */
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

;(globalThis as { React?: typeof React }).React = React
let account = 'agency'
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => ({ value: account }) }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), useParams: () => ({}), usePathname: () => '/', useSearchParams: () => new URLSearchParams(), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))

import { demoRepository } from '@/lib/demo/json-repository'
import { withApplicationStore } from '@/lib/db/application-store'
import ProviderPage from '@/app/explore/providers/[id]/page'
import ProviderProfilePage from '@/app/provider/[providerId]/page'
import ExperienceEntry from '@/app/explore/experiences/[id]/page'
import ProviderExperienceDetail from '@/app/provider/[providerId]/experiences/[experienceId]/page'
import { countingStore } from '../helpers/counting-store'

const BAT_TRANG = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374' // the demo provider account's own workshop
const PHU_VINH = '0858b5e8-89e1-577f-904a-562150c4fe4f' // the demo agency has bookings here; it has a similar workshop in another village
const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
const EXPLORE_PAGE = 'src/app/explore/providers/[id]/page.tsx'
const PREVIEW_PAGE = 'src/app/provider/[providerId]/page.tsx'
const BODY = 'src/app/explore/v3/ProviderProfileBody.tsx'
const CSS = 'src/app/explore/v3/explore-v3.css'
const read = (path: string) => readFileSync(path, 'utf8')

const modes = {
  agency: () => { account = 'agency'; return ProviderPage({ params: { id: BAT_TRANG }, searchParams: {} }) },
  guest: () => { account = 'guest'; return ProviderPage({ params: { id: BAT_TRANG }, searchParams: {} }) },
  preview: () => { account = 'provider'; return ProviderProfilePage({ params: { providerId: BAT_TRANG } }) },
  // "Bạn và xưởng này" (agency only) and "Trải nghiệm tương tự ở làng khác" are drawn here.
  'agency-together-similar': () => { account = 'agency'; return ProviderPage({ params: { id: PHU_VINH }, searchParams: {} }) },
  'guest-similar': () => { account = 'guest'; return ProviderPage({ params: { id: PHU_VINH }, searchParams: {} }) },
  // H18 B2 banner: a later version waits for UBND.
  'preview-pending': () => {
    account = 'provider'
    const repo = demoRepository()
    const published = repo.find('provider_profiles', row => row.provider_id === BAT_TRANG)!
    const version = repo.find('provider_profile_versions', row => row.provider_id === BAT_TRANG && row.version_no === published.published_version_no)!
    repo.insert('provider_profile_versions', { ...version, version_no: String(Number(version.version_no) + 1), version_status: 'Pending Verification' })
    return ProviderProfilePage({ params: { providerId: BAT_TRANG } })
  },
} as const

describe('H18b | markup and store reads of the workshop page are unchanged by the merge', () => {
  beforeEach(() => { demoRepository().reset(); vi.stubEnv('HAB_READ_CACHE_SECONDS', '0') })
  afterEach(() => vi.unstubAllEnvs())

  for (const [mode, page] of Object.entries(modes)) {
    it(`${mode}: same HTML as before the merge`, async () => {
      const html = renderToStaticMarkup(await page())
      expect(html).toContain('<h1 class="v3d-h1 v3p-h1">')
      if (mode === 'agency-together-similar') expect(html).toContain('Bạn và xưởng này')
      if (mode.includes('similar')) expect(html).toContain('Trải nghiệm tương tự ở làng khác')
      if (mode === 'preview-pending') expect(html).toContain('pv3-pending')
      await expect(html).toMatchFileSnapshot(`../fixtures/h18b/${mode}.html`)
    })

    it(`${mode}: same number of store queries and rows as before the merge`, async () => {
      const { store, meter } = countingStore()
      await withApplicationStore(store, async () => { renderToStaticMarkup(await page()) })
      const reads = { queries: meter.queries, rows: meter.rows, scans: meter.scans }
      await expect(JSON.stringify(reads, null, 2) + '\n').toMatchFileSnapshot(`../fixtures/h18b/${mode}.reads.json`)
    })
  }
})

describe('H18b | both page.tsx render through ProviderProfileBody', () => {
  it('the body component exists with the three modes', () => {
    const body = read(BODY)
    expect(body).toMatch(/export type ProviderProfileMode = 'agency' \| 'guest' \| 'preview'/)
    expect(body).toMatch(/export default function ProviderProfileBody/)
  })

  for (const [file, mode] of [[EXPLORE_PAGE, /mode=\{isAgency \? 'agency' : 'guest'\}/], [PREVIEW_PAGE, /mode="preview"/]] as const) {
    it(`${file} imports the shared body and keeps no markup of its own`, () => {
      const page = read(file)
      expect(page).toMatch(/import ProviderProfileBody from '[^']*ProviderProfileBody'/)
      expect(page).toMatch(/<ProviderProfileBody\b/)
      expect(page).toMatch(mode)
      for (const own of ['v3-crumbs', 'v3p-head', 'v3d-owner', 'v3p-kvg', 'v3d-faqg', 'INFO_ICONS', 'id="tong-quan"']) expect(page, own).not.toContain(own)
    })
  }

  it('mode decides the role blocks, whatever the view carries (same view, three modes)', async () => {
    demoRepository().reset()
    const { default: ProviderProfileBody } = await import('@/app/explore/v3/ProviderProfileBody')
    const { loadExploreRuntime } = await import('@/lib/explore/seed-repository')
    const { providerView } = await import('@/lib/explore/v3-provider')
    const view = providerView(await loadExploreRuntime({ providerBookings: PHU_VINH }), PHU_VINH, { kind: 'agency', agencyId: '02e568d8-d65e-54b1-a554-b411150d1dcb' }, new Date(), false)!
    expect(view.together).not.toBeNull()
    expect(view.similar.length).toBeGreaterThan(0)
    const html = (mode: 'agency' | 'guest' | 'preview') => renderToStaticMarkup(React.createElement(ProviderProfileBody, { view, mode, searchParams: {} }))
    expect(html('agency')).toContain('Bạn và xưởng này')
    expect(html('agency')).toContain('Trải nghiệm tương tự ở làng khác')
    expect(html('guest')).not.toContain('Bạn và xưởng này')
    // Guest: no phone or email, in the owner box or in "Thông tin & liên hệ" (the guest view-model has none either).
    for (const hidden of ['v3d-owner__phone', 'v3d-owner__mail', '<b>Điện thoại</b>', '<b>Email</b>']) {
      expect(html('agency'), hidden).toContain(hidden)
      expect(html('guest'), hidden).not.toContain(hidden)
    }
    // Preview keeps what screen 30 draws today: no "Bạn và xưởng này", no similar block (decision H18b-Q1), links to the owner's routes.
    const preview = html('preview')
    expect(preview).not.toContain('Bạn và xưởng này')
    expect(preview).not.toContain('Trải nghiệm tương tự ở làng khác')
    expect(preview).toContain(`href="/provider/${PHU_VINH}/dashboard"`)
    expect(preview).not.toContain('href="/explore/experiences/')
  })

  it('the explore page keeps its data loading; the preview page keeps its owner check and the legacy fallback', () => {
    const explore = read(EXPLORE_PAGE)
    // H24 (#383): catalog and session are read in parallel; H18b keeps that.
    expect(explore).toContain('const [seed, session] = await Promise.all([loadExploreRuntime({ providerBookings: params.id, ranking: true }), currentServerSession()])')
    expect(explore).toContain('providerView(seed, params.id, viewer, now, paymentsEnabled(), { date: query.date, guests: query.guests })')
    expect(explore).toContain('if (!view) notFound()')
    const preview = read(PREVIEW_PAGE)
    expect(preview).toContain("session.authenticated && session.role === 'Local_Provider' && session.providerId === params.providerId")
    expect(preview).toContain('const seed = owner ? await loadExploreRuntime({ ranking: true }) : null')
    expect(preview).toContain('if (!view) return <LegacyProviderProfile params={params} />')
    expect(preview).toContain('pendingRevision(seed!, id)')
  })
})

describe('H18b | breadcrumbs and the owner-box workshop link have no underline', () => {
  const css = read(CSS)
  const rule = (selector: RegExp) => css.match(new RegExp(`${selector.source}\\s*\\{([^}]*)\\}`))?.[1] ?? ''

  it('.v3-crumbs a: no underline, same colour, no hover/focus rule of its own that hides the focus ring', () => {
    expect(rule(/\.v3-crumbs a/)).toMatch(/color: var\(--c-primary\)/)
    expect(rule(/\.v3-crumbs a/)).toMatch(/text-decoration: none/)
    expect(css).not.toMatch(/\.v3-crumbs a:focus[^{]*\{[^}]*outline: none/)
  })

  it('.v3-wlink--noline only drops the underline: colour stays inherit and hover stays primary (.v3-wlink)', () => {
    const noline = rule(/\.v3-wlink--noline/)
    expect(noline).toMatch(/text-decoration: none/)
    expect(noline).not.toMatch(/color|font/)
    expect(rule(/\.v3-wlink/)).toMatch(/text-decoration: underline/)
    expect(rule(/\.v3-wlink:hover/)).toMatch(/color: var\(--c-primary\)/)
  })

  it('the global focus ring still covers every link', () => {
    expect(read('src/app/product-ui.css')).toMatch(/:where\(a, button, input, select, textarea\):focus-visible \{\s*outline: 3px solid/)
  })

  const ownerBox = (html: string) => { const start = html.indexOf('v3d-owner__who'); return html.slice(start, html.indexOf('</div></div>', start)) }
  for (const [side, render, href] of [
    ['agency', async () => { account = 'agency'; return renderToStaticMarkup(await ExperienceEntry({ params: { id: EXPERIENCE }, searchParams: {} })) }, `/explore/providers/${BAT_TRANG}`],
    ['guest', async () => { account = 'guest'; return renderToStaticMarkup(await ExperienceEntry({ params: { id: EXPERIENCE }, searchParams: {} })) }, `/explore/providers/${BAT_TRANG}`],
    ['preview (screen 33)', async () => { account = 'provider'; return renderToStaticMarkup(await ProviderExperienceDetail({ params: { providerId: BAT_TRANG, experienceId: EXPERIENCE }, searchParams: {} })) }, `/provider/${BAT_TRANG}`],
  ] as const) {
    it(`experience detail ${side}: "Chủ <Xưởng …>" link without underline; links inside sentences keep .v3-wlink`, async () => {
      demoRepository().reset()
      const html = await render()
      const box = ownerBox(html)
      expect(box).toContain(`Chủ <a class="v3-wlink v3-wlink--noline" href="${href}">`)
      // "Chính sách của xưởng": the workshop name inside a sentence keeps its underline.
      expect(html).toMatch(new RegExp(`<p class="v3-sub"><a class="v3-wlink" href="${href}">`))
    })
  }

  it('the breadcrumbs of the workshop page, experience detail, village pages and search all use .v3-crumbs', () => {
    for (const file of [BODY, 'src/app/explore/experiences/[id]/page.tsx', 'src/app/provider/[providerId]/experiences/[experienceId]/page.tsx',
      'src/app/village/[villageId]/page.tsx', 'src/app/villages/page.tsx', 'src/app/explore/search/page.tsx']) expect(read(file), file).toMatch(/className="v3-crumbs/)
  })
})
