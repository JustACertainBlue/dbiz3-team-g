// jade 1/1/2027: the village map also closes the Explore page, for a Guest and for a Tour Agency (fixture store).
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { invalidateReadCache } from '@/lib/db/read-cache'
import type { SessionContext } from '@/lib/auth/session'
import { addVillageCovers } from '../helpers/village-covers'
import { AGENCY } from '../unit/iac-fixtures'
;(globalThis as { React?: typeof React }).React = React

let viewer: SessionContext
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => undefined }), headers: () => new Headers() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }))
vi.mock('@/lib/auth/server-session', () => ({ currentServerSession: async () => viewer }))
const GUEST = { authenticated: false, role: 'Guest', agencyId: null, userId: null, providerId: null, villageId: null, adminType: null, permissions: [] } as unknown as SessionContext

describe('the map at the end of /explore', { timeout: 30_000 }, () => {
  beforeEach(() => { demoRepository().reset(); addVillageCovers(demoRepository()); invalidateReadCache() })
  for (const [name, who] of [['Guest', GUEST], ['Tour Agency', AGENCY]] as const) it(`${name}: last section of the page, with a link to the large map`, async () => {
    viewer = who
    const { default: ExplorePage } = await import('@/app/explore/page')
    const html = renderToStaticMarkup(await ExplorePage({ searchParams: {} }))
    expect(html).toContain('id="ban-do"')
    const map = html.slice(html.indexOf('id="ban-do"'))
    expect(map).toContain('href="/villages/map"')
    expect(map).not.toContain('<section')
  })
})
