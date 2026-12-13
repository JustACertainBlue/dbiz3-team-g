/**
 * Human review 30/11 (workshop preview, round C2): screens 30 (/provider/[id]) and 33 (/provider/[id]/experiences/[id]) are a
 * PREVIEW of what a Tour Agency sees on 24 and 04/23. The agency's action buttons show as they are but cannot be used;
 * "Xem trước" chip (eye icon) sits left of the pencil on screen 30 (removed from screen 33 by H20); "Xem tất cả trải nghiệm ›" only with more than 3 experiences (as on 24);
 * no "Trải nghiệm tương tự ở làng khác" on 30 (a workshop has no Explore page); on 33 the price block and the right-hand block
 * of "Giá & lịch trống" are the agency's.
 */
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

;(globalThis as { React?: typeof React }).React = React
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => ({ value: 'provider' }) }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), useParams: () => ({}), usePathname: () => '/', useSearchParams: () => new URLSearchParams(), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))

import { demoRepository } from '@/lib/demo/json-repository'
import ProviderProfilePage from '@/app/provider/[providerId]/page'
import ProviderExperienceDetail from '@/app/provider/[providerId]/experiences/[experienceId]/page'
import PreviewLock from '@/app/provider/v3/PreviewLock'
import PreviewChip from '@/app/provider/v3/PreviewChip'
import SlotTable from '@/app/explore/experiences/[id]/SlotTable'
import { showAllExperiences } from '@/lib/explore/show-all-experiences'

const BAT_TRANG = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const css = readFileSync('src/app/provider/v3/provider-v3.css', 'utf8')
const text = (html: string) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
/** Every `<span|div class="pv3-lock …">…</…>` block, nesting of the same tag followed. */
function locks(html: string): string[] {
  const found: string[] = []
  for (const open of html.matchAll(/<(span|div) class="pv3-lock[^"]*"[^>]*>/g)) {
    const tag = open[1], pattern = new RegExp(`<${tag}[\\s>]|</${tag}>`, 'g')
    pattern.lastIndex = open.index! + open[0].length
    let depth = 1, match: RegExpExecArray | null
    while (depth > 0 && (match = pattern.exec(html))) depth += match[0].startsWith('</') ? -1 : 1
    found.push(html.slice(open.index!, pattern.lastIndex))
  }
  return found
}

describe('PreviewChip and PreviewLock', () => {
  it('the chip says "Xem trước" with an eye icon', () => {
    const html = renderToStaticMarkup(React.createElement(PreviewChip))
    expect(html).toMatch(/^<span class="pv3-preview" role="status"><svg[^>]*aria-hidden="true"/)
    expect(text(html)).toBe('Xem trước')
  })
  it('the content of a lock is inert and the lock says so to assistive technology, content unchanged', () => {
    const html = renderToStaticMarkup(React.createElement(PreviewLock, null, React.createElement('button', { type: 'button' }, 'Gửi yêu cầu đặt chỗ')))
    expect(html).toMatch(/^<span class="pv3-lock" aria-disabled="true" title="Chỉ xem trước"><span class="pv3-lock__in" inert=""><button type="button">Gửi yêu cầu đặt chỗ<\/button><\/span><\/span>$/)
    expect(renderToStaticMarkup(React.createElement(PreviewLock, { block: true, children: 'x' }))).toMatch(/^<div class="pv3-lock pv3-lock--block" aria-disabled="true" title="Chỉ xem trước"><div class="pv3-lock__in" inert="">/)
  })
  it('CSS: the lock shows the not-allowed cursor and lets no click through', () => {
    expect(css).toMatch(/\.pv3-lock \{[^}]*cursor: not-allowed/)
    expect(css).toMatch(/\.pv3-lock__in > \* \{[^}]*pointer-events: none/)
    // H6a (design 07/12): a locked action looks locked: faded, with the tooltip "Chỉ xem trước".
    expect(css).toMatch(/\.pv3-lock__in > \* \{[^}]*opacity: \.5/)
    expect(css).toMatch(/\.pv3-lock--plain > \.pv3-lock__in > \* \{[^}]*opacity: 1/)
    expect(renderToStaticMarkup(React.createElement(PreviewLock, { block: true, fade: false, children: 'x' }))).toContain('class="pv3-lock pv3-lock--block pv3-lock--plain"')
    expect(css).toMatch(/\.pv3-preview \{[^}]*border-radius: 999px/)
  })
})

describe('showAllExperiences (as screen 24)', () => {
  it('only above 3 experiences, because only the first 3 are listed', () => {
    expect([0, 1, 3, 4, 9].map(showAllExperiences)).toEqual([false, false, false, true, true])
  })
})

describe('SlotTable in preview', () => {
  const slots = [{ id: 's1', label: 'Ca sáng', time: '08:00 – 09:30', minutes: 90, fit: '', free: true }, { id: 's2', label: 'Ca chiều', time: '14:00 – 15:30', minutes: 90, fit: '', free: true }]
  const render = (preview: boolean) => renderToStaticMarkup(React.createElement(SlotTable, { experienceId: 'e1', date: '2026-12-01', name: 'Đan mây tre', slots, guests: 10, max: 14,
    price: { kind: 'group', guests: 10, total: 2000000, old: null, note: '' } as never, perGuest: [], guide: true, cancel: '', isAgency: true, dateLong: 'Thứ Ba, 01/12/2026', week: '', preview }))
  it('shows the agency block (request button, perks) inside a lock and the slot choice cannot be changed', () => {
    const html = render(true)
    expect(html).toContain('Gửi yêu cầu đặt chỗ')
    expect(html).toContain('Chỉ mất khoảng 1 phút')
    expect(locks(html).some(block => block.includes('Gửi yêu cầu đặt chỗ'))).toBe(true)
    expect((html.match(/type="radio"[^>]*disabled=""|disabled=""[^>]*type="radio"/g) ?? []).length).toBe(2)
  })
  it('without preview nothing is locked or disabled (screens 04/23 unchanged)', () => {
    const html = render(false)
    expect(locks(html)).toEqual([])
    expect(html).not.toMatch(/type="radio"[^>]*disabled/)
  })
})

describe('screen 30 as a preview of 24', () => {
  beforeEach(() => demoRepository().reset())
  const render = async () => renderToStaticMarkup(await ProviderProfilePage({ params: { providerId: BAT_TRANG } }))
  // H6a (design 07/12): the owner's own profile has no message icon in the header (old: shown but locked).
  it('"Xem trước" chip sits right before the pencil; the header has no message icon', async () => {
    const html = await render()
    const head = html.match(/<div class="v3p-head__acts">([\s\S]*?)<\/div><\/div>\s*<div class="v3d-hero">/)?.[1] ?? ''
    expect(head).not.toContain('Nhắn tin cho xưởng')
    expect(head.indexOf('Xem trước')).toBeLessThan(head.indexOf('aria-label="Sửa hồ sơ xưởng"'))
    expect(head).toMatch(/Xem trước<\/span><a [^>]*aria-label="Sửa hồ sơ xưởng"/)
  })
  it('lists "Xem tất cả trải nghiệm ›" only with more than 3 experiences, linking to the owner\'s own list', async () => {
    const section = (await render()).match(/<section id="trai-nghiem"[\s\S]*?<\/section>/)?.[0] ?? ''
    const count = Number(section.match(/Trải nghiệm của xưởng \((\d+)\)/)?.[1])
    expect(section.includes('Xem tất cả trải nghiệm ›')).toBe(count > 3)
    expect(readFileSync('src/app/explore/v3/ProviderProfileBody.tsx', 'utf8')).toMatch(/showAllExperiences\(view\.experiences\.length\) && .*href=\{`\/provider\/\$\{id\}\/experiences`\}/)
  })
  // H6a (design 07/12): the e-mail in the contact card is never broken inside the address: one line, cut with "…", full address in the tooltip.
  it('the owner e-mail is one line cut with an ellipsis and carries the full address as its title', async () => {
    const html = await render()
    const mail = html.match(/<p class="v3d-owner__mail"[^>]*title="([^"]+)"[^>]*>([^<]+)<\/p>/)
    expect(mail, 'e-mail row').not.toBeNull()
    expect(mail![1]).toBe(mail![2])
    expect(mail![1]).toContain('@')
    const explore = readFileSync('src/app/explore/v3/explore-v3.css', 'utf8')
    expect(explore).toMatch(/\.v3d-owner__mail \{[^}]*overflow: hidden[^}]*text-overflow: ellipsis[^}]*white-space: nowrap/)
  })
  it('has no "Trải nghiệm tương tự ở làng khác" block', async () => {
    const html = await render()
    expect(text(html)).not.toContain('Trải nghiệm tương tự ở làng khác')
    expect(html).not.toContain('v3p-simgrid')
  })
})

describe('screen 33 as a preview of 04/23', () => {
  beforeEach(() => demoRepository().reset())
  const render = async () => {
    const experience = (await demoRepository().all('experiences')).find(row => row.provider_id === BAT_TRANG && !row.archived_at)!
    return renderToStaticMarkup(await ProviderExperienceDetail({ params: { providerId: BAT_TRANG, experienceId: experience.experience_id }, searchParams: {} }))
  }
  // H20 (design 12/12, screen 14): no "Xem trước" chip; status chip and pencil sit on the title row, right of the name.
  it('status chip and pencil are on the title row (no "Xem trước" chip), above the price', async () => {
    const html = await render()
    const row = html.match(/<div class="v3d-tb__row">([\s\S]*?)<\/div><p class="v3d-provider">/)?.[1] ?? ''
    expect(row).toMatch(/^<h1 class="v3d-h1">/)
    const at = (needle: string) => row.indexOf(needle)
    expect(at('Đang hiển thị công khai')).toBeGreaterThan(at('v3d-h1'))
    expect(row).not.toContain('Xem trước')
    expect(row).toMatch(/Đang hiển thị công khai<\/span><a [^>]*aria-label="Sửa trải nghiệm"/)
    expect(html.indexOf('aria-label="Sửa trải nghiệm"')).toBeLessThan(html.indexOf('v3d-fromprice'))
    expect(html.indexOf('Đang hiển thị công khai')).toBeLessThan(html.indexOf('v3d-fromprice'))
  })
  it('shows the agency\'s actions, every one of them inside a lock', async () => {
    const html = await render()
    const locked = locks(html).join(' ')
    for (const label of ['Xem lịch &amp; đặt chỗ', 'Nhắn tin cho xưởng', 'Ghép tour AI', 'Chia sẻ trải nghiệm']) expect(html, label).toContain(label)
    for (const label of ['Xem lịch &amp; đặt chỗ', 'Nhắn tin cho xưởng', 'Ghép tour AI', 'Chia sẻ trải nghiệm']) expect(locked, `${label} is locked`).toContain(label)
    expect(text(html)).toContain('Gợi ý cho đoàn')
  })
  it('the owner-only right-hand block is gone; "Xem lịch trống" no longer opens the owner dashboard', async () => {
    const html = await render()
    expect(text(html)).not.toContain('Mở lịch xưởng')
    expect(text(html)).not.toContain('Muốn đổi ca hoặc giá?')
    expect(html).not.toMatch(/<a [^>]*href="\/provider\/[^"]*\/dashboard#lich"[^>]*>Xem lịch trống/)
  })
  it('"Chính sách của xưởng" and "Bao gồm & tiện ích" have no "Xem lịch trống" button, while "Giá & lịch trống" stays intact', async () => {
    const html = await render()
    const policy = html.match(/<section id="chinh-sach"[\s\S]*?<\/section>/)?.[0] ?? ''
    const includes = html.match(/<section id="bao-gom"[\s\S]*?<\/section>/)?.[0] ?? ''
    const schedule = html.match(/<section id="lich"[\s\S]*?<\/section>/)?.[0] ?? ''
    expect(policy).toContain('Chính sách của xưởng')
    expect(policy).not.toContain('Xem lịch trống')
    expect(includes).toContain('Bao gồm &amp; tiện ích')
    expect(includes).not.toContain('Xem lịch trống')
    expect(schedule).toContain('Giá &amp; lịch trống')
    expect(schedule).toContain('Thay đổi tìm kiếm')
  })
  it('the 04/23 page and the preview share one body component', () => {
    for (const file of ['src/app/explore/experiences/[id]/page.tsx', 'src/app/provider/[providerId]/experiences/[experienceId]/page.tsx']) expect(readFileSync(file, 'utf8'), file).toContain('<ExperienceDetailBody ')
  })
})
