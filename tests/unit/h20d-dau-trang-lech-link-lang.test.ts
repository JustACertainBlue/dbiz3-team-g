/**
 * H20d (Khánh Linh, 13/12).
 * 1. Screen 33 (/provider/[providerId]/experiences/[experienceId], 1440 px): the name, the status pill, the pencil and the
 *    "📍 Xưởng … · địa chỉ" line were pushed to the right edge. Cause: explore-v3.css `.v3d-titlebar { align-items: flex-end }`
 *    and provider-v3.css `.v3d-titlebar--preview { align-items: stretch }` have the same specificity, so the winner depends on
 *    the order Next inserts the two stylesheets. A client navigation from a page that loads only provider-v3.css (experience
 *    list, dashboard) appends explore-v3.css after it and flex-end wins. The preview rules must win whatever the order.
 * 2. Workshop page, both sides (/explore/providers/[id], /provider/[providerId]): the line under the name becomes the same
 *    line as on the experience detail: MapPin icon, "Làng {village}" linking to the public /village/{id} page
 *    (v3-wlink v3-wlink--plain), then " · {address}". Spec: PRF127 §2 and DSC122 row 7 (Village → VIL030).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

;(globalThis as { React?: typeof React }).React = React
let account = 'agency'
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => ({ value: account }) }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), useParams: () => ({}), usePathname: () => '/', useSearchParams: () => new URLSearchParams(), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))

import { demoRepository } from '@/lib/demo/json-repository'
import { loadExploreRuntime } from '@/lib/explore/seed-repository'
import { providerView } from '@/lib/explore/v3-provider'
import ProviderPage from '@/app/explore/providers/[id]/page'
import ProviderProfilePage from '@/app/provider/[providerId]/page'
import ProviderExperienceDetail from '@/app/provider/[providerId]/experiences/[experienceId]/page'

const BAT_TRANG = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
const EXPLORE_CSS = 'src/app/explore/v3/explore-v3.css'
const PROVIDER_CSS = 'src/app/provider/v3/provider-v3.css'
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// ---- a small CSS reader: rules (selector, media, declarations) and specificity ----
type Rule = { sel: string; media: string; decls: Record<string, string> }
function rules(css: string): Rule[] {
  const out: Rule[] = []
  const walk = (text: string, media: string) => {
    let i = 0
    while (i < text.length) {
      const open = text.indexOf('{', i)
      if (open < 0) break
      const prelude = text.slice(i, open).trim()
      let depth = 1, j = open + 1
      while (j < text.length && depth) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++ }
      const body = text.slice(open + 1, j - 1)
      if (prelude.startsWith('@media')) walk(body, prelude)
      else if (!prelude.startsWith('@')) {
        const decls: Record<string, string> = {}
        for (const d of body.split(';')) { const k = d.indexOf(':'); if (k > 0) decls[d.slice(0, k).trim()] = d.slice(k + 1).trim() }
        for (const sel of prelude.split(',').map(s => s.trim()).filter(Boolean)) out.push({ sel, media, decls })
      }
      i = j
    }
  }
  walk(css.replace(/\/\*[\s\S]*?\*\//g, ''), '')
  return out
}
const specificity = (sel: string) => {
  const ids = (sel.match(/#[\w-]+/g) ?? []).length
  const cls = (sel.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+(?:\([^)]*\))?/g) ?? []).length
  const el = (sel.replace(/\.[\w-]+|\[[^\]]*\]|:+[\w-]+(\([^)]*\))?|#[\w-]+/g, ' ').match(/[a-z][\w-]*/gi) ?? []).length
  return ids * 10000 + cls * 100 + el
}
/** Classes of the subject (last compound) of a selector. */
const subject = (sel: string) => (sel.split(/\s*[>+~]\s*|\s+/).filter(Boolean).at(-1)!.match(/\.[\w-]+/g) ?? []).map(c => c.slice(1))
const expand = (decls: Record<string, string>) => Object.assign({}, ...Object.entries(decls).map(([p, v]) => {
  const m = p.match(/^(margin|padding)$/)
  if (!m) return { [p]: v }
  const [t, r = t, b = t, l = r] = v.split(/\s+/)
  return { [`${p}-top`]: t, [`${p}-right`]: r, [`${p}-bottom`]: b, [`${p}-left`]: l }
})) as Record<string, string>
const sameFamily = (p: string, q: string) => p === q || p.startsWith(`${q}-`) || q.startsWith(`${p}-`)
/** Every set of classes one element carries in the app's markup (className="…" literals). */
function classSets(dir = 'src'): Set<string>[] {
  const out: Set<string>[] = []
  for (const f of readdirSync(dir)) {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) out.push(...classSets(p))
    else if (f.endsWith('.tsx')) for (const m of readFileSync(p, 'utf8').matchAll(/className=\{?[`"']([^`"']+)[`"']/g)) out.push(new Set(m[1].split(/\s+/)))
  }
  return out
}
/** The value a property gets on an element with these classes (selectors with one compound only), CSS files in this order. */
function cascade(files: string[], classes: string[], prop: string) {
  let best: { spec: number; value: string } | null = null
  for (const r of files.flatMap(f => rules(readFileSync(f, 'utf8')))) {
    if (r.media || /[\s>+~]/.test(r.sel) || !(prop in r.decls)) continue
    const need = (r.sel.match(/\.[\w-]+/g) ?? []).map(c => c.slice(1))
    if (r.sel.replace(/\.[\w-]+/g, '') !== '' || !need.every(c => classes.includes(c))) continue
    const spec = specificity(r.sel)
    if (!best || spec >= best.spec) best = { spec, value: r.decls[prop] }
  }
  return best?.value
}

describe('H20d | CSS of the screen-33 title bar does not depend on the stylesheet order', () => {
  it('no pair of equal-specificity rules on .v3d-* classes, one per file, sets a property two ways on the same element', () => {
    const ex = rules(readFileSync(EXPLORE_CSS, 'utf8')), pv = rules(readFileSync(PROVIDER_CSS, 'utf8'))
    const sets = classSets()
    const together = (a: string[], b: string[]) => { const u = [...new Set([...a, ...b])]; return u.length <= 1 || sets.some(s => u.every(c => s.has(c))) }
    const v3d = (r: Rule) => subject(r.sel).some(c => c.startsWith('v3d-'))
    const conflicts: string[] = []
    for (const a of ex) for (const b of pv) {
      if (!v3d(a) || !v3d(b) || specificity(a.sel) !== specificity(b.sel)) continue
      if (!together(subject(a.sel), subject(b.sel))) continue
      for (const [p, v] of Object.entries(expand(a.decls))) for (const [q, w] of Object.entries(expand(b.decls)))
        if (sameFamily(p, q) && v !== w) conflicts.push(`${a.sel} { ${p}: ${v} } vs ${b.sel} { ${q}: ${w} }`)
    }
    expect(conflicts).toEqual([])
  })

  it('the preview title bar is a column whose children stretch, in either load order of the two files', () => {
    for (const order of [[EXPLORE_CSS, PROVIDER_CSS], [PROVIDER_CSS, EXPLORE_CSS]]) {
      const bar = ['v3d-titlebar', 'v3d-titlebar--preview']
      expect(cascade(order, bar, 'flex-direction')).toBe('column')
      expect(cascade(order, bar, 'align-items')).toBe('stretch')
      expect(cascade(order, bar, 'gap')).toBe('8px')
    }
  })

  it('the name row and the workshop line of the preview fill the width and start at the left edge', () => {
    const css = readFileSync(PROVIDER_CSS, 'utf8')
    const bar = /\.v3d-titlebar\.v3d-titlebar--preview > \.v3d-tb__row, \.v3d-titlebar\.v3d-titlebar--preview > \.v3d-provider \{ ([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(bar).toContain('align-self: stretch')
    expect(bar).toContain('justify-content: flex-start')
    expect(css).toMatch(/\.v3d-titlebar\.v3d-titlebar--preview > \.v3d-titleside \{ align-self: flex-end; \}/)
  })
})

describe('H20d | markup', () => {
  beforeEach(() => demoRepository().reset())

  it('screen 33: the title bar holds, in order, the name row (h1 + pill + pencil), the workshop line, then the price group', async () => {
    account = 'provider'
    const html = renderToStaticMarkup(await ProviderExperienceDetail({ params: { providerId: BAT_TRANG, experienceId: EXPERIENCE }, searchParams: {} }))
    expect(html).toMatch(/<div class="v3d-titlebar v3d-titlebar--preview"><div class="v3d-tb__row"><h1 class="v3d-h1">[^<]+<\/h1><div class="v3d-tb__ctl">[\s\S]*?<\/div><\/div><p class="v3d-provider"><svg[^>]*lucide-map-pin[\s\S]*?<\/p><div class="v3d-titleside">/)
  })

  const workshopPages = {
    'agency workshop page': async () => { account = 'agency'; return renderToStaticMarkup(await ProviderPage({ params: { id: BAT_TRANG }, searchParams: {} })) },
    'guest workshop page': async () => { account = 'guest'; return renderToStaticMarkup(await ProviderPage({ params: { id: BAT_TRANG }, searchParams: {} })) },
    'owner workshop preview': async () => { account = 'provider'; return renderToStaticMarkup(await ProviderProfilePage({ params: { providerId: BAT_TRANG } })) },
  }
  for (const [name, render] of Object.entries(workshopPages)) {
    it(`${name}: under the name, MapPin, a plain link "Làng …" to the public village page, then " · address"`, async () => {
      const view = providerView(await loadExploreRuntime(), BAT_TRANG, { kind: 'guest' }, new Date(), false)!
      expect(view.villageTitle).toMatch(/^Làng /)
      const html = await render()
      const line = html.match(/<div class="v3p-head__who"><div><h1 class="v3d-h1 v3p-h1">[^<]+<\/h1>(<p class="v3d-provider">[\s\S]*?<\/p>)<\/div><\/div>/)?.[1] ?? ''
      expect(line).toMatch(/^<p class="v3d-provider"><svg[^>]*lucide-map-pin[^>]*aria-hidden="true"[\s\S]*?<\/svg><span><a [^>]*>/)
      const link = line.match(/<a [^>]*>[^<]*<\/a>/)?.[0] ?? ''
      expect(link).toContain('class="v3-wlink v3-wlink--plain"')
      expect(link).toContain(`href="/village/${view.villageId}"`)
      expect(link).toContain(`>${view.villageTitle}</a>`)
      expect(line).toMatch(new RegExp(`</a> · ${escape(view.address)}</span></p>$`))
    })
  }
})
