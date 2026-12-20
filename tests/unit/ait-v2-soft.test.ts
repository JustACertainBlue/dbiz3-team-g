import { describe, expect, it } from 'vitest'
import { cleanSoft, combineSoft, isBrowse, priceCaps, softFromModel, softFromRules, softRanking, softScore, wantsModel } from '@/lib/ait/v2/soft'
import { parseTurn } from '@/lib/ait/v2/parse'
import { diversifyTop, rankCandidates } from '@/lib/matching/scoring-engine'

// Step 4 (jade 16/12): soft ideas from vague messages rank the cards and never hide one.
const now = new Date('2026-12-15T03:00:00Z')
const V1 = 'cho t các hoạt động nào phù hợp với đoàn du lịch không quá giàu có nhu cầu muốn biết thêm văn hóa, muốn được đắm chìm vào văn hóa nếu được nhưng chi phí sương sương'

describe('soft ideas', () => {
  it('reads the common phrases without a model', () => {
    const soft = softFromRules(V1)
    expect(soft.price_level).toBe('moderate')
    expect(soft.culture).toBe(true)
    expect(softFromRules('ngân sách eo hẹp nhưng vẫn muốn trải nghiệm tự tay')).toMatchObject({ price_level: 'cheap', kinds: ['hands_on'] })
    expect(softFromRules('không cần tự làm, chỉ xem thôi')).toMatchObject({ kinds: ['show', 'sightseeing'], avoid_kinds: ['hands_on'] })
    expect(softFromRules('đi nửa ngày thôi, chiều phải về sớm').max_minutes).toBe(120)
    // V2 (jade): "không đứng lâu" is a seated workshop or a show, not a walk round the workshop.
    expect(softFromRules('không leo trèo hay đứng lâu')).toMatchObject({ kinds: ['hands_on', 'show'], avoid_kinds: ['sightseeing'], max_minutes: 90 })
  })

  it('keeps only model ideas whose quote is in the message', () => {
    const { soft, accepted, dropped } = softFromModel({
      price_level: { value: 'moderate', quote: 'chi phí sương sương' },
      take_home: { value: true, quote: 'quà mang về' },
      kinds: [{ value: 'show', quote: 'đắm chìm vào văn hóa' }, { value: 'boat', quote: 'văn hóa' }],
    }, V1)
    expect(soft.price_level).toBe('moderate')
    expect(soft.take_home).toBeUndefined()
    expect(soft.kinds).toEqual(['show'])
    expect(accepted).toBe(2)
    expect(dropped).toBe(1)
  })

  it('sends long vague messages and wishes to the model, not plain criteria', () => {
    expect(wantsModel(V1, parseTurn(V1, now))).toBe(true)
    expect(wantsModel('Làm gốm cho 10 khách dưới 300k', parseTurn('Làm gốm cho 10 khách dưới 300k', now))).toBe(false)
    expect(isBrowse('cho t xem mấy cái hay hay')).toBe(true)
    expect(isBrowse('làm gốm cho 10 khách')).toBe(false)
  })

  it('price caps follow the agency usual budget (Q1)', () => {
    expect(priceCaps()).toEqual({ cheap: 150_000, moderate: 250_000 })
    expect(priceCaps(400_000)).toEqual({ cheap: 150_000, moderate: 400_000 })
    expect(priceCaps(180_000)).toEqual({ cheap: 126_000, moderate: 180_000 })
  })

  it('reads a saved value back safely', () => {
    expect(cleanSoft({ price_level: 'free', kinds: ['show', 'x'], quotes: [1, 'a'], max_minutes: 5 })).toEqual({ quotes: ['a'], kinds: ['show'] })
    expect(combineSoft({ quotes: ['a'], kinds: ['show'] }, { quotes: ['b'], avoid_kinds: ['show', 'hands_on'] })).toEqual({ quotes: ['a', 'b'], kinds: ['show'], avoid_kinds: ['hands_on'] })
  })
})

describe('soft ranking', () => {
  const rows = [
    { experience_id: 'a', name: 'Tham quan xưởng gốm', category: 'Sightseeing', price_per_person: 100_000, duration_minutes: 60, provider_name: 'Xưởng gốm A', match_score: 90 },
    { experience_id: 'b', name: 'Nặn gốm', category: 'Workshop/Hands-on', price_per_person: 180_000, duration_minutes: 90, provider_name: 'Xưởng gốm B', match_score: 80 },
    { experience_id: 'c', name: 'Nặn cốc gốm', category: 'Workshop/Hands-on', price_per_person: 150_000, duration_minutes: 60, provider_name: 'Xưởng gốm C', match_score: 70 },
    { experience_id: 'd', name: 'Dệt lụa', category: 'Workshop/Hands-on', price_per_person: 175_000, duration_minutes: 75, provider_name: 'Xưởng lụa D', match_score: 75 },
  ]

  it('wanted kind beats price; cheaper first among equals; nothing is dropped', async () => {
    const soft = softRanking({ quotes: [], price_level: 'cheap', kinds: ['hands_on'] }, priceCaps(), false)!
    expect(softScore(rows[0], soft)).toBeLessThan(softScore(rows[1], soft))
    const ranked = await rankCandidates(rows, { ranking_preferences: { soft } })
    expect(ranked.map(r => r.experience_id)).toEqual(['c', 'd', 'b', 'a'])
  })

  it('no craft named: the first three come from different crafts', () => {
    const list = [{ name: 'Nặn gốm', provider_name: 'Xưởng gốm' }, { name: 'Vẽ gốm', provider_name: 'Gốm X' }, { name: 'Dệt lụa', provider_name: 'Lụa Y' }, { name: 'Thêu', provider_name: 'Thêu Z' }]
    diversifyTop(list, 3)
    expect(list.map(item => item.name)).toEqual(['Nặn gốm', 'Dệt lụa', 'Thêu', 'Vẽ gốm'])
  })
})
