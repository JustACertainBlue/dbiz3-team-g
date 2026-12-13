/**
 * H24 (13/12) replaces the 2026-11-19 (A1) loading skeleton: no route of the app draws a full-page skeleton any more.
 * While the next page loads, the current page stays and a thin progress bar runs under the nav (NavProgress);
 * a first load (typed URL, F5) uses the browser's own progress. Screen specs: "Loading | Skeleton/progress".
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { progressTarget } from '@/app/components/NavProgress'

const walk = (dir: string): string[] => readdirSync(dir).flatMap(name => {
  const path = join(dir, name)
  return statSync(path).isDirectory() ? walk(path) : [path]
})

describe('H24 | no full-page skeleton', () => {
  const files = walk('src/app')

  it('no loading.tsx anywhere under src/app (it streamed the gray 6-card grid before every Explore page)', () => {
    expect(files.filter(path => /(^|\/)loading\.(t|j)sx?$/.test(path))).toEqual([])
  })

  it('no gray placeholder cards left in the app (component or CSS)', () => {
    const hits = files.filter(path => /\.(tsx|css)$/.test(path) && /v3-loading/.test(readFileSync(path, 'utf8')))
    expect(hits).toEqual([])
  })

  it('the main routes have no Suspense fallback that draws cards', () => {
    for (const page of ['src/app/explore/page.tsx', 'src/app/explore/experiences/[id]/page.tsx', 'src/app/explore/providers/[id]/page.tsx',
      'src/app/village/[villageId]/page.tsx', 'src/app/provider/[providerId]/dashboard/page.tsx', 'src/app/agency/[agencyId]/bookings/page.tsx']) {
      expect(existsSync(page), page).toBe(true)
      expect(readFileSync(page, 'utf8'), page).not.toMatch(/Suspense fallback=\{<(div|section)[^}]*(card|skeleton)/i)
    }
  })
})

describe('H24 | progress bar on client navigation', () => {
  it('the root layout mounts NavProgress right after the header', () => {
    const layout = readFileSync('src/app/layout.tsx', 'utf8')
    expect(layout).toMatch(/import NavProgress from '\.\/components\/NavProgress'/)
    expect(layout).toMatch(/<SessionHeader \/>\s*<Suspense fallback=\{null\}><NavProgress \/><\/Suspense>/)
  })

  it('the bar is thin, sits under the nav and is plain CSS', () => {
    const css = readFileSync('src/app/shell.css', 'utf8')
    expect(css).toMatch(/\.hab-progress \{[^}]*position: fixed;[^}]*top: var\(--nav-h\);[^}]*height: 3px;/)
    expect(css).toMatch(/prefers-reduced-motion/)
  })

  const base = { current: 'https://hab.test/explore?loc=x', origin: 'https://hab.test' }
  const click = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, target: '', download: false }
  it('starts for an internal link to another page or another query', () => {
    expect(progressTarget({ ...base, href: '/explore/search', ...click })).toBe(true)
    expect(progressTarget({ ...base, href: '/explore?loc=y', ...click })).toBe(true)
    expect(progressTarget({ ...base, href: 'https://hab.test/village/1#xuong', ...click })).toBe(true)
  })

  it('does not start for the same page, a hash, another site, a new tab, a download or a modified click', () => {
    expect(progressTarget({ ...base, href: '/explore?loc=x', ...click })).toBe(false)
    expect(progressTarget({ ...base, href: '#goi-y', ...click })).toBe(false)
    expect(progressTarget({ ...base, href: '/explore?loc=x#goi-y', ...click })).toBe(false)
    expect(progressTarget({ ...base, href: 'https://other.test/', ...click })).toBe(false)
    expect(progressTarget({ ...base, href: 'mailto:a@example.invalid', ...click })).toBe(false)
    expect(progressTarget({ ...base, href: '/a', ...click, target: '_blank' })).toBe(false)
    expect(progressTarget({ ...base, href: '/a', ...click, download: true })).toBe(false)
    expect(progressTarget({ ...base, href: '/a', ...click, metaKey: true })).toBe(false)
    expect(progressTarget({ ...base, href: '/a', ...click, ctrlKey: true })).toBe(false)
    expect(progressTarget({ ...base, href: '/a', ...click, button: 1 })).toBe(false)
  })
})

describe('H24 | top-of-page image', () => {
  it('the /explore hero (the largest image of the first screen) is eager with fetchpriority high; cards below stay lazy', () => {
    const page = readFileSync('src/app/explore/page.tsx', 'utf8')
    const hero = page.slice(page.indexOf('className="v3x-hero__img"') - 20, page.indexOf('/>', page.indexOf('className="v3x-hero__img"')))
    expect(hero).toMatch(/loading="eager"/)
    expect(hero).toMatch(/fetchPriority: 'high'/)
    expect(readFileSync('src/app/explore/v3/ExperienceCard.tsx', 'utf8')).not.toMatch(/priority=/) // CoverImage default = lazy
  })
})
