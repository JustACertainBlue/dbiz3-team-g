import { describe, expect, it } from 'vitest'
import { formatLocalizedDate, parseLocalizedDate } from '@/app/components/ui/LocalizedDateInput'

describe('Vietnamese date input formatting', () => {
  it('formats ISO dates as day/month/year', () => {
    expect(formatLocalizedDate('2026-12-09')).toBe('09/12/2026')
  })

  it('parses localized dates to ISO without accepting impossible calendar dates', () => {
    expect(parseLocalizedDate('9/12/2026')).toBe('2026-12-09')
    expect(parseLocalizedDate('29/02/2024')).toBe('2024-02-29')
    expect(parseLocalizedDate('29/02/2025')).toBe('')
    expect(parseLocalizedDate('31/04/2026')).toBe('')
  })

  it('preserves the ISO form for URL and API values', () => {
    expect(parseLocalizedDate('2026-12-09')).toBe('2026-12-09')
  })
})
