/**
 * Admin overview (Sở and UBND), human request 2026-12-19: the period filter covers at most 31 days, both days included;
 * a longer one is not applied. The default follows spec-ADM FR-004 (last 30 days). The server enforces it too, because
 * ?from=&to= can be typed in the address bar.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MAX_RANGE_DAYS, RANGE_LIMIT_MESSAGE, rangeDays, resolveRange } from '@/lib/adm/overview-range'

const TODAY = '2026-12-19'

describe('overview period limit', () => {
  it('counts both days, also across a month and a leap day', () => {
    expect(rangeDays('2026-12-01', '2026-12-01')).toBe(1)
    expect(rangeDays('2026-10-01', '2026-10-31')).toBe(31)
    expect(rangeDays('2028-02-01', '2028-03-01')).toBe(30)
    expect(rangeDays('2026-10-31', '2026-10-01')).toBe(31)
  })

  it('default is the last 30 days', () => {
    expect(resolveRange(TODAY)).toEqual({ from: '2026-11-20', to: TODAY })
  })

  it('keeps a range of exactly 31 days', () => {
    expect(resolveRange(TODAY, '2026-10-01', '2026-10-31')).toEqual({ from: '2026-10-01', to: '2026-10-31' })
  })

  it('cuts a longer range from the URL to the 31 days that end on its last day', () => {
    expect(resolveRange(TODAY, '2026-10-01', '2026-11-01')).toEqual({ from: '2026-10-02', to: '2026-11-01' })
    expect(resolveRange(TODAY, '2000-01-01', '2026-12-19')).toEqual({ from: '2026-11-19', to: TODAY })
    expect(resolveRange(TODAY, undefined, '2026-03-31')).toEqual({ from: '2026-03-02', to: '2026-03-31' })
  })

  it('never returns more than the limit, also for swapped or invalid dates', () => {
    for (const [from, to] of [['2026-12-31', '2026-01-01'], ['2026-01-01', undefined], ['abc', '2026-05-05'], ['2027-06-01', undefined]] as const) {
      const r = resolveRange(TODAY, from, to)
      expect(r.from <= r.to).toBe(true)
      expect(rangeDays(r.from, r.to)).toBeLessThanOrEqual(MAX_RANGE_DAYS)
    }
  })

  it('the date fields show the message inline in red (no toast) and return before the page is filtered', () => {
    expect(RANGE_LIMIT_MESSAGE).toContain('31 ngày')
    const source = readFileSync('src/app/admin/_v3/DateRange.tsx', 'utf8')
    expect(source).not.toMatch(/toast/i)
    expect(source).toMatch(/<p [^>]*className="av3-range__error" role="alert">\{RANGE_LIMIT_MESSAGE\}/)
    expect(readFileSync('src/app/admin/_v3/admin-v3.css', 'utf8')).toMatch(/\.av3-range__error \{[^}]*color: var\(--c-error\)/)
    const check = source.indexOf('rangeDays('), block = source.indexOf('setTooLong(true)'), filter = source.indexOf('router.replace(')
    expect(check).toBeGreaterThan(0)
    expect(block).toBeGreaterThan(check)
    expect(source.slice(block, filter)).toContain('return')
    expect(filter).toBeGreaterThan(block)
  })
})
