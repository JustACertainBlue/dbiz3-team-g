import { describe, expect, it } from 'vitest'
import { detectDiscoveryRequest } from '@/lib/ai/discovery-intent'

describe('discovery safety net (model-independent)', () => {
  it.each([
    ['làng thêu có gì', false, ['embroidery']],
    ['làng chuông có gì', false, ['conical hat']],
    ['chi tiết làng mộc có gì', false, ['woodcarving']],
    ['Thêu tay có hoạt động nào', false, ['embroidery']],
  ])('"%s" names a catalog craft and asks for suggestions', (text, hasCraft, crafts) => {
    const result = detectDiscoveryRequest(text, hasCraft)
    expect(result.isDiscovery).toBe(true)
    expect(result.crafts.map(item => item.preference)).toEqual(crafts)
    for (const item of result.crafts) expect(text.toLowerCase()).toContain(item.span.toLowerCase())
  })

  it.each([
    'gợi ý hoạt động hay làng nghề nào thú vị đi',
    'gợi ý random',
    'gợi ý hoạt động đi',
    'gợi ý',
  ])('"%s" asks for suggestions without a craft', text => {
    const result = detectDiscoveryRequest(text, false)
    expect(result.isDiscovery).toBe(true)
    expect(result.crafts).toEqual([])
  })

  it('treats a short follow-up as discovery only after a craft was discussed', () => {
    expect(detectDiscoveryRequest('hoạt động nào', true).isDiscovery).toBe(true)
    expect(detectDiscoveryRequest('giá sao', true).isDiscovery).toBe(true)
    expect(detectDiscoveryRequest('giá sao', false).isDiscovery).toBe(false)
  })

  it.each([
    'ghép như nào v',
    'phức tạp là như nào, cụ thể đi',
    'hệ thống xếp hạng như thế nào',
    'giải thích cách ghép tour',
    'làm sao để báo giá',
    'xin chào',
    'hello',
  ])('"%s" stays platform guidance or out of scope', text => {
    expect(detectDiscoveryRequest(text, true).isDiscovery).toBe(false)
  })
})
