import { describe, expect, it, vi } from 'vitest'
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

describe('v2 model parse — real-tier fixes (17/12)', () => {
  it('a village quote does not remove its craft', () => {
    const message = 'Không muốn đi Bát Tràng, chỗ khác được không?'
    const out = applyModelValues(parseTurn(message, NOW), { remove_crafts: [{ value: 'pottery', quote: 'Bát Tràng' }] }, message)
    expect(out.parsed.removeCrafts).not.toContain('pottery')
    const said = 'không làm gốm nữa'
    expect(applyModelValues(parseTurn(said, NOW), { remove_crafts: [{ value: 'pottery', quote: 'gốm' }] }, said).parsed.removeCrafts).toContain('pottery')
  })
  it('the whole provider chain is capped: a model that never answers gives null on time', async () => {
    const { ConversationalAiService } = await import('@/lib/ai/llm-service')
    const { modelParse } = await import('@/lib/ait/v2/llm-parse')
    const { emptyConversationState } = await import('@/lib/ait/conversation-state')
    const { restoreRealClients } = await import('../helpers/ait-fake-clients')
    ConversationalAiService.setClients(
      { isConfigured: () => true, runChat: () => new Promise(() => {}), fallbackModel: 'x' } as any,
      { isConfigured: () => false } as any,
    )
    const started = Date.now()
    try {
      expect(await modelParse('đoàn muốn đắm chìm văn hoá', emptyConversationState(), NOW, 200)).toBeNull()
      expect(Date.now() - started).toBeLessThan(1500)
    } finally {
      restoreRealClients()
    }
  })
})

describe('v2 model parse — cache for repeated messages', () => {
  it('the same message and state is read by the model once', async () => {
    const { ConversationalAiService } = await import('@/lib/ai/llm-service')
    const { modelParse, clearParseCache } = await import('@/lib/ait/v2/llm-parse')
    const { emptyConversationState } = await import('@/lib/ait/conversation-state')
    const { restoreRealClients } = await import('../helpers/ait-fake-clients')
    const runChat = vi.fn(async () => ({ success: true, text: '{"intent":"tour_matching","soft":{}}', modelUsed: 'fake' }))
    ConversationalAiService.setClients({ isConfigured: () => true, runChat, fallbackModel: 'x' } as any, { isConfigured: () => false } as any)
    process.env.AIT_V2_PARSE_CACHE = '1'
    clearParseCache()
    try {
      const first = await modelParse('đoàn muốn trải nghiệm nhẹ nhàng', emptyConversationState(), NOW, 500)
      const second = await modelParse('đoàn muốn trải nghiệm nhẹ nhàng', emptyConversationState(), NOW, 500)
      expect(first?.model).toBe('fake')
      expect(second?.model).toBe('fake (cache)')
      expect(runChat).toHaveBeenCalledTimes(1)
      await modelParse('đoàn muốn trải nghiệm khác', emptyConversationState(), NOW, 500)
      expect(runChat).toHaveBeenCalledTimes(2)
    } finally {
      delete process.env.AIT_V2_PARSE_CACHE
      clearParseCache()
      restoreRealClients()
    }
  })
})

describe('v2 model parse — a place the group goes to is not a pickup (PARSE-infer-11, real run 17/12)', () => {
  it('"về kịp ăn trưa ở phố cổ" does not set the pickup; "đón ở phố cổ" does', () => {
    const lunch = 'Đi buổi sáng rồi về kịp ăn trưa ở phố cổ'
    expect(applyModelValues(parseTurn(lunch, NOW), { pickup: { value: 'Phố cổ', quote: 'phố cổ' } }, lunch).parsed.origin).toBeUndefined()
    const pick = 'nhờ bên mình đón ở phố cổ'
    expect(applyModelValues(parseTurn(pick, NOW), { pickup: { value: 'Phố cổ', quote: 'phố cổ' } }, pick).parsed.origin).toBe('Phố cổ')
  })
})
