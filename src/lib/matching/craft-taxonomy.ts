// Craft and Experience-type vocabulary for AI Tour Matching (spec AIT §10 #32, #34).
// craft_type and category values are the enums of data/04-data-model.md. "đồng" alone is the currency (#37).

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

interface CraftEntry {
  preference: string
  label: string
  craftType: CraftType
  keywords: string[]
}

// Order matters only when one message names several crafts: the first entry wins.
// Unaccented forms are listed only where they cannot be an ordinary word (no 'may', 'non', 'duc', 'chuong').
const CRAFTS: CraftEntry[] = [
  { preference: 'silk', label: 'silk weaving', craftType: 'Silk/Textile', keywords: ['silk', 'lụa', 'lua', 'textile', 'vạn phúc', 'van phuc', 'nha xá', 'nha xa'] },
  { preference: 'embroidery', label: 'embroidery', craftType: 'Silk/Textile', keywords: ['embroidery', 'thêu', 'theu', 'quất động', 'quat dong'] },
  { preference: 'pottery', label: 'pottery', craftType: 'Ceramics', keywords: ['pottery', 'ceramic', 'gốm', 'gom', 'bát tràng', 'bat trang', 'kim lan'] },
  { preference: 'woodcarving', label: 'woodcarving', craftType: 'Woodcarving', keywords: ['woodcarving', 'wood carving', 'woodworking', 'carving', 'chạm gỗ', 'cham go', 'đồ gỗ mỹ nghệ', 'do go my nghe', 'gỗ mỹ nghệ', 'go my nghe', 'tạc', 'mộc', 'chạm khắc', 'cham khac', 'chàng sơn', 'chang son', 'sơn đồng', 'son dong'] },
  { preference: 'food', label: 'food and cooking', craftType: 'Food/Culinary', keywords: ['culinary', 'cooking', 'food', 'ẩm thực', 'am thuc', 'cự đà', 'cu da'] },
  { preference: 'metalwork', label: 'metalwork', craftType: 'Metalwork', keywords: ['metal', 'bronze', 'đúc đồng', 'duc dong', 'đồ đồng', 'do dong', 'đúc', 'định công', 'dinh cong', 'ngũ xã', 'ngu xa'] },
  { preference: 'painting', label: 'lacquer and painting', craftType: 'Paper/Painting', keywords: ['lacquer', 'painting', 'paper', 'sơn mài', 'son mai', 'tranh', 'hạ thái', 'ha thai'] },
  { preference: 'conical hat', label: 'conical hat making', craftType: 'Other', keywords: ['conical hat', 'leaf hat', 'nón lá', 'non la', 'nón', 'chuông'] },
  { preference: 'bamboo', label: 'bamboo and rattan weaving', craftType: 'Other', keywords: ['bamboo', 'rattan', 'rattan weaving', 'mây tre đan', 'may tre dan', 'đan lát', 'dan lat', 'giỏ mây', 'gio may', 'mây', 'tre', 'phú vinh', 'phu vinh'] },
  { preference: 'water puppetry', label: 'water puppetry', craftType: 'Other', keywords: ['water puppetry', 'water puppet', 'múa rối nước', 'mua roi nuoc', 'rối nước', 'roi nuoc', 'múa rối', 'mua roi', 'rối', 'roi'] },
]

const EXPERIENCE_TYPES: { category: string; keywords: string[] }[] = [
  { category: 'Workshop/Hands-on', keywords: ['workshop', 'hands-on'] },
  { category: 'Cultural Show', keywords: ['show', 'performance', 'puppet'] },
  { category: 'Sightseeing', keywords: ['sightseeing'] },
  { category: 'Culinary/Tasting', keywords: ['tasting', 'culinary'] },
  { category: 'Combo', keywords: ['combo'] },
]

// Whole-word match that also works for Vietnamese letters (\b is ASCII-only).
function hasWord(text: string, keyword: string): boolean {
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu').test(text)
}

/** Every craft the text names, in the order they first appear. Additive: detectCraftPreference is unchanged. */
export function detectAllCraftPreferences(text: string): string[] {
  if (!text) return []
  const found: { preference: string; index: number }[] = []
  for (const entry of CRAFTS) {
    let earliest = -1
    for (const keyword of entry.keywords) {
      const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const match = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu').exec(text)
      if (match && (earliest === -1 || match.index < earliest)) earliest = match.index
    }
    if (earliest !== -1) found.push({ preference: entry.preference, index: earliest })
  }
  return found.sort((a, b) => a.index - b.index).map(item => item.preference)
}

/** Crafts the text names, each with the exact text span that named it (for grounded conversation deltas). */
export function findCraftMentions(text: string): { preference: string; span: string }[] {
  if (!text) return []
  const found: { preference: string; span: string; index: number }[] = []
  for (const entry of CRAFTS) {
    let best: { span: string; index: number } | undefined
    for (const keyword of entry.keywords) {
      const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const match = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, 'iu').exec(text)
      if (match && (!best || match.index < best.index)) best = { span: match[0], index: match.index }
    }
    if (best) found.push({ preference: entry.preference, ...best })
  }
  return found.sort((a, b) => a.index - b.index).map(({ preference, span }) => ({ preference, span }))
}

export function detectCraftPreference(text: string): string | undefined {
  return CRAFTS.find(entry => entry.keywords.some(keyword => hasWord(text, keyword)))?.preference
}

function foldCraftName(value: string): string {
  return value.toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function normalizeCraftPreference(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined
  const folded = foldCraftName(value)
  const exact = CRAFTS.find(entry =>
    [entry.preference, entry.label, ...entry.keywords].some(keyword => foldCraftName(keyword) === folded)
  )
  return exact?.preference ?? detectCraftPreference(value)
}

export function craftTypeForPreference(preference: string): CraftType | undefined {
  const normalized = normalizeCraftPreference(preference)
  return CRAFTS.find(entry => entry.preference === normalized)?.craftType
}

export function craftLabel(preference: string): string {
  const normalized = normalizeCraftPreference(preference)
  return CRAFTS.find(entry => entry.preference === normalized)?.label ?? preference
}

function namedCandidatePreference(value: string): string | undefined {
  return detectAllCraftPreferences(value)[0]
}

export function classifyCandidateCraft(candidate: CraftCandidateClassification): string | undefined {
  const providerName = candidate.business_name ?? candidate.provider_name ?? ''
  const providerCraft = namedCandidatePreference(providerName)
  if (providerCraft) return providerCraft

  const experienceName = candidate.experience_name ?? candidate.name ?? ''
  const namedCraft = namedCandidatePreference(experienceName)
  if (namedCraft) return namedCraft

  switch (candidate.craft_type) {
    case 'Ceramics': return 'pottery'
    case 'Silk/Textile': return 'silk'
    case 'Woodcarving': return 'woodcarving'
    case 'Paper/Painting': return 'painting'
    default: return undefined
  }
}

export function detectExperienceTypes(text: string): string[] {
  return EXPERIENCE_TYPES.filter(entry => entry.keywords.some(keyword => hasWord(text, keyword))).map(entry => entry.category)
}
