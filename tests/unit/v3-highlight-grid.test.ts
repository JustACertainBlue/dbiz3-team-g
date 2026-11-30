/**
 * Human review 30/11 (item #11): "Điểm nổi bật" of the workshop (24/30) and of the experience (04/23/33) is one shared
 * component: a 2-column grid, equal-height cells, icon in a pale circle on the left, one-line title + one-line subtitle
 * cut with "…". Only a cell whose text is REALLY cut (measured in the browser) gets a small arrow and opens a popup.
 * Pattern: mau-booking.com/1.png and 2.png.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import HighlightGrid from '@/app/explore/v3/HighlightGrid'
import { isClamped } from '@/app/explore/v3/highlight-logic'

;(globalThis as { React?: typeof React }).React = React
const css = readFileSync('src/app/explore/v3/explore-v3.css', 'utf8')
const rule = (selector: string) => css.match(new RegExp(`^${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`, 'm'))?.[1] ?? ''
const items = [{ title: 'Xưởng mở từ năm 1965', sub: '61 năm làm nghề' }, { title: 'Nhận đoàn tới 14 khách/ca', sub: 'Đoàn đông hơn chia thành nhiều ca' }, { title: 'Hướng dẫn tiếng Việt' }]

describe('HighlightGrid markup', () => {
  const html = renderToStaticMarkup(React.createElement(HighlightGrid, { items }))
  it('one cell per item: icon circle, a title line and, when there is one, a subtitle line', () => {
    expect((html.match(/<div class="v3hl__cell"/g) ?? []).length).toBe(3)
    expect((html.match(/<span class="v3hl__i" aria-hidden="true">/g) ?? []).length).toBe(3)
    expect(html).toContain('<b class="v3hl__t">Xưởng mở từ năm 1965</b>')
    expect(html).toContain('<span class="v3hl__s">61 năm làm nghề</span>')
    expect((html.match(/class="v3hl__s"/g) ?? []).length).toBe(2)
  })
  it('has no arrow before the browser has measured anything (server render)', () => {
    expect(html).not.toContain('v3hl__more')
    expect(html).not.toContain('role="dialog"')
  })
  it('renders nothing for an empty list', () => {
    expect(renderToStaticMarkup(React.createElement(HighlightGrid, { items: [] }))).toBe('')
  })
})

describe('isClamped', () => {
  it('is true only when the content is wider than the box (1 px of rounding ignored)', () => {
    expect(isClamped({ scrollWidth: 300, clientWidth: 200 })).toBe(true)
    expect(isClamped({ scrollWidth: 200, clientWidth: 200 })).toBe(false)
    expect(isClamped({ scrollWidth: 201, clientWidth: 200 })).toBe(false)
    expect(isClamped({ scrollWidth: 202, clientWidth: 200 })).toBe(true)
  })
})

describe('HighlightGrid CSS', () => {
  it('is a 2-column grid with cells of equal height', () => {
    expect(rule('.v3hl')).toMatch(/display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/)
    expect(rule('.v3hl')).toMatch(/grid-auto-rows: 1fr/)
  })
  it('title and subtitle are one line each, cut with an ellipsis', () => {
    for (const selector of ['.v3hl__t', '.v3hl__s']) expect(rule(selector)).toMatch(/white-space: nowrap;[^}]*text-overflow: ellipsis|text-overflow: ellipsis;[^}]*white-space: nowrap/)
  })
  it('the icon sits in a pale circle', () => {
    expect(rule('.v3hl__i')).toMatch(/border-radius: 999px;[^}]*background: var\(--c-surface-green\)|background: var\(--c-surface-green\);[^}]*border-radius: 999px/)
  })
})

describe('the four screens use the shared grid', () => {
  it.each([
    'src/app/explore/experiences/[id]/page.tsx', 'src/app/explore/providers/[id]/page.tsx',
    'src/app/provider/[providerId]/page.tsx', 'src/app/provider/[providerId]/experiences/[experienceId]/page.tsx',
  ])('%s', file => {
    const source = readFileSync(file, 'utf8')
    expect(source).toContain('<HighlightGrid ')
    expect(source).not.toMatch(/className="v3[pd]-?hls?"|className="v3p-hls"|className="v3d-hls"/)
  })
})
