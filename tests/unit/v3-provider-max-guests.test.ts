import { beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
;(globalThis as { React?: typeof React }).React = React
const cookie = vi.hoisted(() => ({ account: 'agency' }))
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => ({ value: cookie.account }) }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))
import { demoRepository } from '@/lib/demo/json-repository'
import { renderToStaticMarkup } from 'react-dom/server'
import ExperienceEntry from '@/app/explore/experiences/[id]/page'

// The request form gets each experience's maximum guests from the stored experiences.max_participants (loadExploreRuntime =
// snapshot of the application store: PostgreSQL in dev and production), not from a constant or the CSV seed. Until H20 this was
// the month calendar of screen 24; since H20 it is the slot calendar "Giá & lịch trống" of the experience page (04/23).
const PROVIDER = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'

describe('24: guests maximum per experience comes from the stored experience', () => {
  // H20 (human decision 12/12): screen 24 no longer has the month calendar and its request form, so the check "max equals
  // max_participants of each row, and follows a change of the row" moved to the slot calendar of the experience page below.
  it('the page does not use the CSV seed loader or a fixed number for it', async () => {
    const { readFileSync } = await import('node:fs')
    const source = readFileSync('src/app/explore/providers/[id]/page.tsx', 'utf8')
    expect(source).toMatch(/loadExploreRuntime\(/) // egress round 4: called with { providerBookings }
    expect(source).not.toContain('loadExploreSeed')
  })
})

describe('04: guests maximum of the slot calendar comes from the stored experience (moved from screen 24 by H20)', () => {
  beforeEach(() => demoRepository().reset())
  const guestsMax = async (id: string) => {
    cookie.account = 'agency'
    const html = renderToStaticMarkup(await ExperienceEntry({ params: { id }, searchParams: {} }))
    const schedule = html.match(/<section id="lich"[\s\S]*?<\/section>/)?.[0] ?? ''
    const input = schedule.match(/<input[^>]*id="v3d-guests"[^>]*>/)?.[0] ?? ''
    return Number(input.match(/max="(\d+)"/)?.[1])
  }
  it('max equals max_participants of each row, and follows a change of the row', async () => {
    const repo = demoRepository()
    const mine = repo.all('experiences').filter(row => row.provider_id === PROVIDER && !row.archived_at)
    expect(mine.length).toBeGreaterThan(0)
    for (const row of mine) expect(await guestsMax(row.experience_id), row.experience_id).toBe(Number(row.max_participants))
    const id = mine[0].experience_id
    repo.update('experiences', row => row.experience_id === id, { max_participants: '7' })
    expect(await guestsMax(id)).toBe(7)
    repo.update('experiences', row => row.experience_id === id, { max_participants: '9' })
    expect(await guestsMax(id)).toBe(9)
  })
  it('the page does not use the CSV seed loader for it', async () => {
    const { readFileSync } = await import('node:fs')
    const source = readFileSync('src/app/explore/experiences/[id]/page.tsx', 'utf8')
    expect(source).toContain('loadExploreRuntime()')
    expect(source).not.toContain('loadExploreSeed')
  })
})
