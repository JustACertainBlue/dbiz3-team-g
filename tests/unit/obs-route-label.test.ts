import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { normalizePath, routeLabel } from '@/lib/observability/route-label'
import { ROUTE_TEMPLATES } from '@/lib/observability/route-templates'

const UUID = '123e4567-e89b-12d3-a456-426614174000'
describe('observability | route label', () => {
  it('normalizePath drops query and hash, maps UUID to :id and numbers to :n', () => {
    expect(normalizePath(`/api/iac/chats/${UUID}/messages?token=abc#x`)).toBe('/api/iac/chats/:id/messages')
    expect(normalizePath('/provider/42/items/7')).toBe('/provider/:n/items/:n')
    expect(normalizePath('/a/b/')).toBe('/a/b'); expect(normalizePath('/')).toBe('/')
  })
  it('routeLabel maps a known route with ids or slugs to its template', () => {
    expect(routeLabel(`/api/iac/chats/${UUID}/messages?x=1`)).toBe('/api/iac/chats/:id/messages')
    expect(routeLabel('/village/bat-trang')).toBe('/village/:id')
    expect(routeLabel(`/provider/${UUID}/dashboard`)).toBe('/provider/:id/dashboard')
    expect(routeLabel('/login')).toBe('/login'); expect(routeLabel('/')).toBe('/')
    expect(routeLabel('/api/metrics')).toBe('/api/metrics'); expect(routeLabel('/livez')).toBe('/livez'); expect(routeLabel('/readyz')).toBe('/readyz')
  })
  it('static assets become "static"', () => {
    for (const p of ['/_next/static/chunks/main-abc.js', '/_next/image?url=x', '/favicon.ico', '/explore-hero.webp', '/fonts/a.woff2']) expect(routeLabel(p)).toBe('static')
  })
  it('the redirect of the removed schedule page keeps a label', () => {
    expect(routeLabel(`/provider/${UUID}/schedule`)).toBe('/provider/:id/schedule')
  })
  it('anything unknown or odd becomes "other" (bounds the cardinality)', () => {
    for (const p of ['/wp-login.php', '/api/nope/123', '/a/../b', 'no-slash', '', '/x'.repeat(200), '/login/extra', `/api/auth/login/${UUID}`]) expect(routeLabel(p)).toBe('other')
  })
  it('contains no query string, UUID or e-mail in any label', () => {
    const label = routeLabel(`/api/prf/media/${UUID}?email=a@b.co`)
    expect(label).toBe('/api/prf/media/:id'); expect(label).not.toMatch(/[?@]|[0-9a-f]{8}-/)
  })
  it('ROUTE_TEMPLATES matches the page.tsx / route.ts tree of src/app (regenerate: node tools/observability/gen-route-templates.mjs)', () => {
    const found: string[] = []
    const walk = (dir: string, rel: string[]) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name)
        if (statSync(full).isDirectory()) { walk(full, /^\(.*\)$/.test(name) ? rel : [...rel, name]); continue }
        if (/^(page\.tsx|route\.ts)$/.test(name)) found.push('/' + rel.join('/'))
      }
    }
    walk(join(process.cwd(), 'src/app'), [])
    const normalized = [...new Set(found.map(p => p.replace(/\[[^\]]+\]/g, '[id]')))].sort()
    const known = [...new Set(ROUTE_TEMPLATES.map(p => p.replace(/\[[^\]]+\]/g, '[id]')))].sort()
    expect(known).toEqual(normalized)
  })
})
