/**
 * Human review 30/11 (workshop preview, round C3, decision A1): the "Lịch trống" of screen 30 (/provider/[id]) was the calendar of
 * screen 24 in preview mode. H20 (design 12/12, screen 13) removed "Lịch trống" from screens 24 and 30 and deleted the calendar
 * component (src/app/explore/providers/[id]/MonthCalendar.tsx); its page checks moved to h20-thong-tin-lien-he.test.ts. The
 * provider-scoped loader stays (lib kept, human decision H20 Q2). OwnerSlotTable (the owner's own slot table of the old screen
 * 33) is deleted.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'

import { demoRepository } from '@/lib/demo/json-repository'
import { loadProviderCalendarSeed } from '@/lib/explore/seed-repository'

const BAT_TRANG = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'

describe('loadProviderCalendarSeed', () => {
  beforeEach(() => demoRepository().reset())
  it('returns the bookings and opening hours of that provider only', async () => {
    const all = await demoRepository().all('bookings')
    expect(all.some(row => row.provider_id !== BAT_TRANG)).toBe(true)
    const scoped = await loadProviderCalendarSeed(BAT_TRANG)
    expect(scoped.provider_operating_hours.length).toBeGreaterThan(0)
    expect(scoped.bookings.length).toBe(all.filter(row => row.provider_id === BAT_TRANG).length)
    for (const row of [...scoped.bookings, ...scoped.provider_operating_hours]) expect(row.provider_id).toBe(BAT_TRANG)
  })
})

describe('OwnerSlotTable is gone', () => {
  it('the file is deleted and nothing in src or tests mentions it except this check and the history docs', () => {
    expect(existsSync('src/app/provider/v3/OwnerSlotTable.tsx')).toBe(false)
    const hits: string[] = []
    const walk = (dir: string) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else if (/\.(tsx?|css)$/.test(name) && !path.endsWith('v3-owner-calendar-preview.test.ts') && readFileSync(path, 'utf8').includes('OwnerSlotTable')) hits.push(path) } }
    walk('src'); walk('tests')
    expect(hits).toEqual([])
  })
})
