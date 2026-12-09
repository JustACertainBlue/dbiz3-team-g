import { describe, expect, it } from 'vitest'
import { classifyCandidateCraft, craftTypeForPreference, normalizeCraftPreference } from '@/lib/matching/craft-taxonomy'

describe('craft enum mapping to provider craft_type and DB classification', () => {
  it.each([
    ['silk', 'Silk/Textile'],
    ['embroidery', 'Silk/Textile'],
    ['pottery', 'Ceramics'],
    ['woodcarving', 'Woodcarving'],
    ['food', 'Food/Culinary'],
    ['metalwork', 'Metalwork'],
    ['painting', 'Paper/Painting'],
    ['conical hat', 'Other'],
    ['bamboo', 'Other'],
    ['water puppetry', 'Other'],
  ])('enum "%s" maps to %s', (preference, craftType) => {
    expect(normalizeCraftPreference(preference)).toBe(preference)
    expect(craftTypeForPreference(preference)).toBe(craftType)
  })

  it('does not interpret currency or free text as a catalog enum', () => {
    expect(normalizeCraftPreference('500.000 đồng')).toBeUndefined()
    expect(normalizeCraftPreference('khung cửi gỗ')).toBeUndefined()
  })

  it('classifies verified catalog records by provider/experience identifiers and craft_type', () => {
    expect(classifyCandidateCraft({ provider_name: 'Xưởng thủ công Đào Thục', craft_type: 'Other' })).toBe('water puppetry')
    expect(classifyCandidateCraft({ provider_name: 'Xưởng thủ công Sơn Đồng', craft_type: 'Woodcarving' })).toBe('woodcarving')
    expect(classifyCandidateCraft({ experience_name: 'Vẽ sơn mài', craft_type: 'Paper/Painting' })).toBe('painting')
  })
})
