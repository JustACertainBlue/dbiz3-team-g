import { describe, expect, it } from 'vitest'
import {
  blurDatePart,
  editDatePart,
  formatLocalizedDate,
  isoDateFromParts,
  parseLocalizedDate,
  type SegmentedDateParts,
} from '@/app/components/ui/LocalizedDateInput'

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

  function typeDigits(digits: string): SegmentedDateParts {
    let parts: SegmentedDateParts = ['', '', '']
    let activePart = 0
    for (const digit of digits) {
      const result = editDatePart(parts, activePart, `${parts[activePart]}${digit}`)
      parts = result.parts
      if (result.shouldAdvance) {
        parts = blurDatePart(parts, activePart)
        activePart += 1
      }
    }
    return parts
  }

  it.each([
    ['10022026', ['10', '02', '2026'], '2026-02-10'],
    ['01122027', ['01', '12', '2027'], '2027-12-01'],
    ['31122026', ['31', '12', '2026'], '2026-12-31'],
  ] as const)('keeps digit order for %s', (digits, expectedParts, expectedIso) => {
    const parts = typeDigits(digits)
    expect(parts).toEqual(expectedParts)
    expect(isoDateFromParts(parts)).toBe(expectedIso)
  })

  it('allows Backspace and retyping a digit in the middle segment', () => {
    let parts = typeDigits('10022026')
    parts = editDatePart(parts, 1, '0').parts // Backspace from 02 leaves 0.
    expect(parts).toEqual(['10', '0', '2026'])
    parts = editDatePart(parts, 1, `${parts[1]}2`).parts
    expect(parts).toEqual(['10', '02', '2026'])
    expect(isoDateFromParts(parts)).toBe('2026-02-10')
  })
})
