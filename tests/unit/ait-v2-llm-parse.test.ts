import { describe, expect, it } from 'vitest'
import { applyModelValues, quoted } from '@/lib/ait/v2/llm-parse'
import { parseTurn } from '@/lib/ait/v2/parse'

const NOW = new Date('2026-12-15T03:00:00Z')

describe('v2 model parse — values must be quoted from the message', () => {
  it('quote check ignores accents and case', () => {
    expect(quoted('Bọn mình muốn nặn đồ đất', 'nan do dat')).toBe(true)
    expect(quoted('Bọn mình muốn nặn đồ đất', 'gốm')).toBe(false)
  })
  it('keeps quoted values, drops invented ones', () => {
    const message = 'tụi nhỏ lớp mình tầm ba chục đứa thích vọc đất sét'
    const out = applyModelValues(parseTurn(message, NOW), {
      intent: 'search',
      crafts: [{ value: 'pottery', quote: 'vọc đất sét' }],
      group_size: { value: 30, quote: 'ba chục đứa' },
      budget: { amount_vnd: 300000, scope: 'per_person', quote: '300k' },
      pickup: { value: 'Phố cổ', quote: 'phố cổ' },
    }, message)
    expect(out.parsed.crafts).toEqual(['pottery'])
    expect(out.parsed.groupSize).toBe(30)
    expect(out.parsed.budget).toBeUndefined()
    expect(out.parsed.origin).toBeUndefined()
    expect(out.accepted).toBe(2)
    expect(out.dropped).toBe(2)
  })
  it('drops values outside the allowed lists', () => {
    const message = 'muốn làm tò he'
    const out = applyModelValues(parseTurn(message, NOW), { crafts: [{ value: 'tò he', quote: 'tò he' }] }, message)
    expect(out.parsed.crafts).toEqual([])
  })
})
