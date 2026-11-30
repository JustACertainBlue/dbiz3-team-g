import { describe, expect, it } from 'vitest'
import { agreedTotal, parsePriceFields, ruleDiscountPct } from '@/lib/booking/agreed-price'
import { priceBreakdown } from '@/lib/booking/group-price'

// Xưởng B #3: the server computes agreed_price_total = per guest × guests × (1 − %/100) and never trusts a client total.
describe('agreedTotal', () => {
  it('multiplies, discounts and rounds to whole VND', () => {
    expect(agreedTotal(150000, 10, 5)).toBe(1425000)
    expect(agreedTotal(150000, 10, 0)).toBe(1500000)
    expect(agreedTotal(100001, 3, 7)).toBe(Math.round(100001 * 3 * 93 / 100))
  })
  it('ruleDiscountPct is the best reached Group Discount, 0 when none', () => {
    const rules = [{ pax: 5, pct: 5 }, { pax: 10, pct: 10 }]
    expect(ruleDiscountPct(4, rules)).toBe(0)
    expect(ruleDiscountPct(5, rules)).toBe(5)
    expect(ruleDiscountPct(12, rules)).toBe(10)
  })
})

describe('parsePriceFields', () => {
  it('no price field at all: null (legacy agreed_price or list price)', () => {
    expect(parsePriceFields({}, 10)).toBeNull()
    expect(parsePriceFields({ agreed_price: 1 }, 10)).toBeNull()
  })
  it('both fields: the computed total, any other value ignored', () => {
    expect(parsePriceFields({ price_per_guest: 150000, discount_percent: 5 }, 10)).toEqual({ total: 1425000 })
  })
  it.each([
    ['one field only', { price_per_guest: 1000 }],
    ['one field only (percent)', { discount_percent: 5 }],
    ['per guest 0', { price_per_guest: 0, discount_percent: 0 }],
    ['per guest negative', { price_per_guest: -5, discount_percent: 0 }],
    ['per guest NaN', { price_per_guest: Number.NaN, discount_percent: 0 }],
    ['per guest text', { price_per_guest: '1000', discount_percent: 0 }],
    ['percent -1', { price_per_guest: 1000, discount_percent: -1 }],
    ['percent 101', { price_per_guest: 1000, discount_percent: 101 }],
    ['percent 7.5', { price_per_guest: 1000, discount_percent: 7.5 }],
    ['percent 100 gives a zero total', { price_per_guest: 1000, discount_percent: 100 }],
    ['both a total and the fields', { agreed_price: 5, price_per_guest: 1000, discount_percent: 0 }],
  ])('rejects %s', (_name, input) => {
    expect(parsePriceFields(input as Record<string, unknown>, 10)).toEqual({ error: expect.any(String) })
  })
})

describe('priceBreakdown, agreed discount (display at 05/06/07/10c)', () => {
  const list = 150000, rules = [{ pax: 5, pct: 5 }]
  it('agreed % equal to the group rule stays "group discount"', () => {
    const view = priceBreakdown({ perGuest: list, guests: 10, agreedTotal: 1425000, rules })
    expect(view).toMatchObject({ discountPct: 5, adjustment: 0, agreedDiscount: false })
  })
  it('another whole % on the list price is an agreed discount, no adjustment line', () => {
    const view = priceBreakdown({ perGuest: list, guests: 10, agreedTotal: 1350000, rules }) // 10 %
    expect(view).toMatchObject({ discountPct: 10, discount: 150000, adjustment: 0, agreedDiscount: true, strike: true })
  })
  it('0 % although the rule would give 5 %: the list price is the total, nothing to show as a discount or adjustment', () => {
    const view = priceBreakdown({ perGuest: list, guests: 10, agreedTotal: 1500000, rules })
    expect(view).toMatchObject({ discount: 0, discountPct: 0, adjustment: 0, agreedDiscount: true, strike: false })
  })
  it('a total that is not a whole % of the list price keeps the old adjustment', () => {
    const view = priceBreakdown({ perGuest: list, guests: 10, agreedTotal: 1330000, rules })
    expect(view).toMatchObject({ discountPct: 5, adjustment: -95000, agreedDiscount: false })
  })
})

describe('discountKind (06 / 07 / 10c wording)', () => {
  it('group rule → "giá đoàn", agreed % → "theo thoả thuận"', async () => {
    const { discountKind } = await import('@/lib/booking/display')
    expect(discountKind(false)).toBe('giá đoàn')
    expect(discountKind(true)).toBe('theo thoả thuận')
  })
})
