/** Screen 22 helpers: a concise match reason and per-guest price calculation. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { conciseExplanation, perGuest, recommendationPriceSummary } from '@/app/ai-matching/card-view'

const page = readFileSync('src/app/ai-matching/page.tsx', 'utf8')

describe('concise matching explanation (v2 card)', () => {
  it('keeps distinct reasons while excluding capacity and budget details from the compact reason', () => {
    expect(conciseExplanation(
      'Hợp sở thích làm nón của bạn. Sức chứa tối đa 25 khách cho đoàn 20 khách. 175.000đ/người, trong ngân sách 200.000đ/người. Cách Hồ Gươm khoảng 8,5 km.'
    )).toBe('Hợp sở thích làm nón của bạn. Cách Hồ Gươm khoảng 8,5 km.')
  })
  it('preserves long, complete non-redundant explanations', () => {
    const longReason = `Hợp sở thích ${'làm thủ công '.repeat(30)}của đoàn.`
    expect(conciseExplanation(longReason)).toBe(longReason)
  })
  it('never returns an empty line: if every sentence is a shown detail, the first one stays', () => {
    expect(conciseExplanation('Sức chứa tối đa 25 khách cho đoàn 20 khách.')).toBe('Sức chứa tối đa 25 khách cho đoàn 20 khách.')
  })
})

describe('per-guest price line', () => {
  it('is total ÷ guests, rounded to a whole dong (after the group discount)', () => {
    expect(perGuest({ kind: 'group', guests: 25, total: 4500000, old: 5000000, note: '' })).toBe(180000)
    expect(perGuest({ kind: 'group', guests: 3, total: 100000, old: null, note: '' })).toBe(33333)
    expect(perGuest({ kind: 'from', perPerson: 200000 })).toBeNull()
  })

  it('uses the same per-person price label and estimate when group size is known', () => {
    expect(recommendationPriceSummary({
      kind: 'group', guests: 1, total: 210000, old: 250000, note: 'Giảm 16% giá đoàn',
    }, null, 10)).toEqual({
      label: 'Giá chỉ từ', primary: 210000, estimate: 2100000, guests: 10,
    })
    expect(recommendationPriceSummary({ kind: 'from', perPerson: 210000 }, 250000, 10)).toEqual({
      label: 'Giá chỉ từ', primary: 210000, estimate: 2100000, guests: 10,
    })
  })

  it('shows no total estimate until the group size is known', () => {
    expect(recommendationPriceSummary({
      kind: 'group', guests: 4, total: 840000, old: 840000, note: '',
    }, null)).toEqual({ label: 'Giá chỉ từ', primary: 210000, estimate: null, guests: null })
  })
  it('renders the restored price, metadata and included-cost note', () => {
    expect(page).toContain('aim__card-price')
    expect(page).toContain('aim__card-meta')
    expect(page).toContain('Đã gồm vật liệu và người hướng dẫn')
    expect(page).toContain('priceSummary.estimate !== null')
    expect(page).toContain('Ước tính ~')
    expect(page).toContain('/người')
  })
})
