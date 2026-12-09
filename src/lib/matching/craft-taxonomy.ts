// Closed catalog craft enums mapped from DB craft_type and verified village/experience catalog records.

export type CraftType =
  | 'Ceramics'
  | 'Silk/Textile'
  | 'Woodcarving'
  | 'Food/Culinary'
  | 'Metalwork'
  | 'Paper/Painting'
  | 'Other'

export interface CraftCandidateClassification {
  business_name?: string
  provider_name?: string
  experience_name?: string
  name?: string
  craft_type?: string
}

export interface CatalogCraftEntry {
  preference: string
  label: string
  labelVi: string
  craftType: CraftType
}

export const CATALOG_CRAFTS: readonly CatalogCraftEntry[] = [
  { preference: 'pottery', label: 'pottery', labelVi: 'làm gốm', craftType: 'Ceramics' },
  { preference: 'silk', label: 'silk weaving', labelVi: 'dệt lụa', craftType: 'Silk/Textile' },
  { preference: 'embroidery', label: 'embroidery', labelVi: 'thêu tay', craftType: 'Silk/Textile' },
  { preference: 'bamboo', label: 'bamboo and rattan weaving', labelVi: 'mây tre đan', craftType: 'Other' },
  { preference: 'conical hat', label: 'conical hat making', labelVi: 'làm nón lá', craftType: 'Other' },
  { preference: 'woodcarving', label: 'woodcarving', labelVi: 'chạm khắc gỗ', craftType: 'Woodcarving' },
  { preference: 'food', label: 'food and cooking', labelVi: 'ẩm thực làng nghề', craftType: 'Food/Culinary' },
  { preference: 'metalwork', label: 'metalwork', labelVi: 'đúc đồng', craftType: 'Metalwork' },
  { preference: 'painting', label: 'lacquer and painting', labelVi: 'sơn mài và tranh', craftType: 'Paper/Painting' },
  { preference: 'water puppetry', label: 'water puppetry', labelVi: 'múa rối nước', craftType: 'Other' },
] as const

export const ALL_CATALOG_CRAFT_ENUMS: readonly string[] = CATALOG_CRAFTS.map(c => c.preference)

const BY_PREFERENCE = new Map<string, CatalogCraftEntry>(
  CATALOG_CRAFTS.map(entry => [entry.preference.toLowerCase(), entry]),
)

export function normalizeCraftPreference(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const key = value.trim().toLowerCase()
  return BY_PREFERENCE.get(key)?.preference
}

export function craftTypeForPreference(preference: string): CraftType | undefined {
  const key = normalizeCraftPreference(preference)
  return key ? BY_PREFERENCE.get(key)?.craftType : undefined
}

export function craftLabel(preference: string): string {
  const key = normalizeCraftPreference(preference)
  return key ? BY_PREFERENCE.get(key)!.label : preference
}

// Closed DB catalog identifier mapping for matching experience/provider records.
const DB_RECORD_CRAFTS: Array<{ preference: string; markers: string[] }> = [
  { preference: 'embroidery', markers: ['quất động', 'thêu'] },
  { preference: 'silk', markers: ['vạn phúc', 'lụa'] },
  { preference: 'pottery', markers: ['bát tràng', 'kim lan', 'gốm'] },
  { preference: 'conical hat', markers: ['chuông', 'nón lá'] },
  { preference: 'bamboo', markers: ['phú vinh', 'mây tre', 'đan'] },
  { preference: 'water puppetry', markers: ['đào thục', 'rối nước'] },
  { preference: 'woodcarving', markers: ['sơn đồng', 'chàng sơn', 'tạc tượng', 'chạm gỗ'] },
  { preference: 'painting', markers: ['hạ thái', 'sơn mài', 'tranh'] },
  { preference: 'metalwork', markers: ['ngũ xã', 'định công', 'đúc đồng'] },
  { preference: 'food', markers: ['ẩm thực'] },
]

function classifyDbText(text: string): string | undefined {
  const lower = text.toLowerCase()
  return DB_RECORD_CRAFTS.find(entry => entry.markers.some(marker => lower.includes(marker)))?.preference
}

export function classifyCandidateCraft(candidate: CraftCandidateClassification): string | undefined {
  const providerName = candidate.business_name ?? candidate.provider_name ?? ''
  const providerCraft = classifyDbText(providerName)
  if (providerCraft) return providerCraft

  const experienceName = candidate.experience_name ?? candidate.name ?? ''
  const namedCraft = classifyDbText(experienceName)
  if (namedCraft) return namedCraft

  switch (candidate.craft_type) {
    case 'Ceramics': return 'pottery'
    case 'Silk/Textile': return 'silk'
    case 'Woodcarving': return 'woodcarving'
    case 'Paper/Painting': return 'painting'
    case 'Metalwork': return 'metalwork'
    case 'Food/Culinary': return 'food'
    default: return undefined
  }
}

/** Extracts the closed enum list of crafts currently active in the verified DB catalog. */
export function catalogCraftEnumsFromExperiences(
  experiences: CraftCandidateClassification[],
): CatalogCraftEntry[] {
  const seen = new Set<string>()
  const entries: CatalogCraftEntry[] = []
  for (const exp of experiences) {
    const pref = classifyCandidateCraft(exp)
    if (!pref || seen.has(pref)) continue
    seen.add(pref)
    const entry = BY_PREFERENCE.get(pref)
    if (entry) entries.push(entry)
  }
  return entries
}
