/**
 * Human review 30/11 (item #10): the section tab bar of screens 03, 04/23, 24, 30 and 33 shares the
 * whole content width with centred text under a thin rule, the chosen tab is underlined in #0F3D2A (--c-primary-dark).
 * Pattern: mau-booking.com/1.png.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import PageTabs from '@/app/explore/v3/PageTabs'
import { activeFromHash } from '@/app/explore/v3/page-tabs-logic'

;(globalThis as { React?: typeof React }).React = React
const css = readFileSync('src/app/explore/v3/explore-v3.css', 'utf8')
const rule = (selector: string) => css.match(new RegExp(`^${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`, 'm'))?.[1] ?? ''
const items = [{ href: '#tong-quan', label: 'Tổng quan' }, { href: '#lich', label: 'Lịch trống' }, { href: '#hoi-dap', label: 'Câu hỏi thường gặp' }]

describe('PageTabs', () => {
  it('renders the same nav as before, the first tab chosen', () => {
    const html = renderToStaticMarkup(React.createElement(PageTabs, { items }))
    expect(html).toMatch(/^<nav class="v3d-tabs" aria-label="Mục trên trang"><div class="hab-band v3d-tabs__in">/)
    expect(html).toContain('<a href="#tong-quan" class="is-active" aria-current="location">Tổng quan</a>')
    expect(html).toContain('<a href="#lich">Lịch trống</a>')
    expect((html.match(/aria-current/g) ?? []).length).toBe(1)
  })
  it('marks only Agency experience tabs as sticky', () => {
    const html = renderToStaticMarkup(React.createElement(PageTabs, { items, stickyAgency: true }))
    expect(html).toMatch(/^<nav class="v3d-tabs v3d-tabs--agency"/)
  })
  it('activeFromHash follows the URL hash and falls back to the first tab', () => {
    expect(activeFromHash('#lich', items)).toBe('#lich')
    expect(activeFromHash('#khac', items)).toBe('#tong-quan')
    expect(activeFromHash('', items)).toBe('#tong-quan')
  })
})

describe('tab bar CSS', () => {
  it('keeps the default tab bar in flow and makes the Agency variant sticky under the shared nav', () => {
    expect(rule('.v3d-tabs')).not.toMatch(/position:\s*sticky/)
    expect(rule('.v3d-tabs--agency')).toMatch(/position:\s*sticky/)
    expect(rule('.v3d-tabs--agency')).toMatch(/top:\s*var\(--nav-h\)/)
    expect(css).toMatch(/body:has\(\.hab-nav--hidden\) \.v3d-tabs--agency\s*\{\s*top:\s*0;/)
    expect(rule('.v3d-tabs--agency')).toMatch(/z-index:\s*100/)
    expect(rule('.v3d-tabs')).toMatch(/border-bottom: 1px solid var\(--c-border\)/)
  })
  it('keeps the booking request popup and its overlay above the sticky tab bar and the sticky nav', () => {
    const request = readFileSync('src/app/explore/v3/request-v3.css', 'utf8')
    const shell = readFileSync('src/app/shell.css', 'utf8')
    const z = (source: string, selector: string) => Number(source.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{[^}]*z-index:\\s*(\\d+)`))?.[1])
    const popup = z(request, '.v3rq')
    expect(popup).toBeGreaterThan(z(css, '.v3d-tabs--agency'))
    expect(popup).toBeGreaterThan(z(shell, '.hab-nav--sticky'))
  })
  it('shares the width equally with centred text; the chosen tab has a --c-primary-dark underline', () => {
    expect(rule('.v3d-tabs__in')).toMatch(/display: flex/)
    expect(rule('.v3d-tabs a')).toMatch(/flex: 1 1 0/)
    expect(rule('.v3d-tabs a')).toMatch(/text-align: center/)
    expect(rule('.v3d-tabs a.is-active')).toMatch(/border-bottom-color: var\(--c-primary-dark\)/)
  })
})

describe('the five screens use the shared bar', () => {
  it.each([
    // H18b: 24 (/explore/providers/[id]) and 30 (/provider/[providerId]) through ProviderProfileBody.
    'src/app/village/[villageId]/page.tsx', 'src/app/explore/experiences/[id]/page.tsx', 'src/app/explore/v3/ProviderProfileBody.tsx',
    'src/app/provider/[providerId]/experiences/[experienceId]/page.tsx',
  ])('%s', file => {
    const source = readFileSync(file, 'utf8')
    expect(source).toContain('<PageTabs ')
    expect(source).not.toContain('<nav className="v3d-tabs"')
  })
})
