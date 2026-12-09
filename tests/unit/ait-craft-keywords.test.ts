import { describe, expect, it } from 'vitest'
import {
  ALL_CATALOG_CRAFT_ENUMS,
  CATALOG_CRAFTS,
  catalogCraftEnumsFromExperiences,
  classifyCandidateCraft,
  craftLabel,
  craftTypeForPreference,
  normalizeCraftPreference,
} from '@/lib/matching/craft-taxonomy'

describe('closed DB craft enum catalog (no natural-language keyword dictionaries)', () => {
  it('validates canonical enum keys case-insensitively and rejects free-form phrases', () => {
    expect(normalizeCraftPreference('pottery')).toBe('pottery')
    expect(normalizeCraftPreference('Silk')).toBe('silk')
    expect(normalizeCraftPreference('Conical Hat')).toBe('conical hat')
    expect(normalizeCraftPreference('muon lam lua')).toBeUndefined()
    expect(normalizeCraftPreference('tò he')).toBeUndefined()
  })

  it('extracts closed enum entries from verified DB experience records', () => {
    const dbEnums = catalogCraftEnumsFromExperiences([
      { business_name: 'Xưởng thủ công Bát Tràng', craft_type: 'Ceramics', experience_name: 'Nặn gốm thủ công' },
      { business_name: 'Xưởng thủ công Vạn Phúc', craft_type: 'Silk/Textile', experience_name: 'Dệt lụa truyền thống' },
      { business_name: 'Xưởng thủ công Chuông', craft_type: 'Other', experience_name: 'Làm nón lá' },
      { business_name: 'Xưởng thủ công Phú Vinh', craft_type: 'Other', experience_name: 'Đan mây tre' },
      { business_name: 'Xưởng thủ công Quất Động', craft_type: 'Silk/Textile', experience_name: 'Thêu họa tiết' },
    ])
    expect(dbEnums.map(e => e.preference)).toEqual(['pottery', 'silk', 'conical hat', 'bamboo', 'embroidery'])
    expect(ALL_CATALOG_CRAFT_ENUMS.length).toBe(CATALOG_CRAFTS.length)
  })

  it('classifies DB candidate records accurately by village/experience record data and craft_type', () => {
    expect(classifyCandidateCraft({ business_name: 'Xưởng thủ công Bát Tràng', craft_type: 'Ceramics' })).toBe('pottery')
    expect(classifyCandidateCraft({ business_name: 'Xưởng thủ công Vạn Phúc', craft_type: 'Silk/Textile' })).toBe('silk')
    expect(classifyCandidateCraft({ business_name: 'Xưởng thủ công Quất Động', craft_type: 'Silk/Textile' })).toBe('embroidery')
    expect(classifyCandidateCraft({ business_name: 'Xưởng thủ công Phú Vinh', craft_type: 'Other' })).toBe('bamboo')
    expect(classifyCandidateCraft({ business_name: 'Xưởng thủ công Chuông', craft_type: 'Other' })).toBe('conical hat')
    expect(craftTypeForPreference('pottery')).toBe('Ceramics')
    expect(craftLabel('bamboo')).toBe('bamboo and rattan weaving')
  })
})
