import { describe, expect, it } from 'vitest'
import { craftTypeForPreference, detectCraftPreference } from '@/lib/matching/craft-taxonomy'

// T037 (Round 3, D5): every keyword of spec #32 maps to its Provider craft_type.
const MAPPING: Record<string, string[]> = {
  'Silk/Textile': ['silk', 'lụa', 'embroidery', 'thêu', 'textile'],
  Ceramics: ['pottery', 'ceramic', 'gốm'],
  Woodcarving: ['woodcarving', 'wood carving', 'carving', 'chạm gỗ', 'tạc'],
  'Food/Culinary': ['food', 'cooking', 'culinary', 'ẩm thực'],
  Metalwork: ['metal', 'bronze', 'đúc', 'đúc đồng', 'đồ đồng'],
  'Paper/Painting': ['lacquer', 'painting', 'paper', 'sơn mài', 'tranh'],
  Other: ['conical hat', 'nón', 'bamboo', 'rattan', 'mây', 'tre'],
}

describe('T037 | #32 craft preference → craft_type', () => {
  for (const [craftType, keywords] of Object.entries(MAPPING)) {
    it.each(keywords)(`"%s" → ${craftType}`, keyword => {
      const preference = detectCraftPreference(`We would like ${keyword} for our group`)
      expect(preference).toBeDefined()
      expect(craftTypeForPreference(preference!)).toBe(craftType)
    })
  }

  it('no craft keyword → no preference', () => {
    expect(detectCraftPreference('10 pax on 2026-11-20 from Hoàn Kiếm')).toBeUndefined()
  })
})

describe('#37 | "đồng" alone is the currency, not a craft', () => {
  it.each(['budget 500.000 đồng per person', 'đồng'])('"%s" → no preference', text => {
    expect(detectCraftPreference(text)).toBeUndefined()
  })

  describe('fine-craft aliases and grounded name classification', () => {
    it.each([
      ['mây tre đan', 'bamboo'],
      ['đan lát', 'bamboo'],
      ['giỏ mây', 'bamboo'],
      ['nón lá', 'conical hat'],
      ['rối nước', 'water puppetry'],
      ['múa rối', 'water puppetry'],
    ])('normalizes "%s" to %s', (phrase, preference) => {
      expect(detectCraftPreference(phrase)).toBe(preference)
      expect(craftTypeForPreference(preference)).toBe('Other')
    })

    it('does not interpret wood as a craft when it only describes a material', () => {
      expect(detectCraftPreference('lụa dệt trên khung cửi gỗ')).toBe('silk')
      expect(detectCraftPreference('khung cửi gỗ')).toBeUndefined()
    })
  })
})
