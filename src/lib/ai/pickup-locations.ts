import { isNationalityOrigin } from './grounding'

export interface PickupLocation {
  address: string
  lat: number
  lng: number
}

interface PickupEntry extends PickupLocation {
  aliases: string[]
}

function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Specific Hanoi pickup districts, quarters and landmarks (order: finer quarters first, then districts).
const HANOI_PICKUP_ENTRIES: PickupEntry[] = [
  {
    address: 'Phố cổ',
    lat: 21.0338,
    lng: 105.8505,
    aliases: ['pho co', 'old quarter', 'hang dao', 'hang bac', 'hang buom', 'hang gai', 'ta hien', 'luong ngoc quyen'],
  },
  {
    address: 'Ba Đình',
    lat: 21.0352,
    lng: 105.8235,
    aliases: ['ba dinh', 'lang bac', 'hoang thanh thang long', 'kim ma', 'ngoc ha', 'doi can', 'giang vo'],
  },
  {
    address: 'Hoàn Kiếm',
    lat: 21.0285,
    lng: 105.8542,
    aliases: ['hoan kiem', 'bo ho', 'ho guom', 'trang tien', 'nha hat lon', 'ga ha noi'],
  },
  {
    address: 'Đống Đa',
    lat: 21.0181,
    lng: 105.8292,
    aliases: ['dong da', 'van mieu', 'thai ha', 'chua boc', 'nga tu so', 'xa dan', 'lang ha'],
  },
  {
    address: 'Hai Bà Trưng',
    lat: 21.0091,
    lng: 105.8568,
    aliases: ['hai ba trung', 'ba trieu', 'pho hue', 'bach mai', 'times city'],
  },
  {
    address: 'Tây Hồ',
    lat: 21.0686,
    lng: 105.8181,
    aliases: ['tay ho', 'ho tay', 'west lake', 'xuan dieu', 'lac long quan'],
  },
  {
    address: 'Cầu Giấy',
    lat: 21.0333,
    lng: 105.7945,
    aliases: ['cau giay', 'dich vong', 'tran thai tong', 'trung hoa', 'hoang quoc viet'],
  },
  {
    address: 'Thanh Xuân',
    lat: 20.9953,
    lng: 105.8056,
    aliases: ['thanh xuan', 'nguyen trai', 'royal city', 'le van luong'],
  },
  {
    address: 'Hoàng Mai',
    lat: 20.9765,
    lng: 105.8551,
    aliases: ['hoang mai', 'giap bat', 'linh dam', 'tan mai'],
  },
  {
    address: 'Long Biên',
    lat: 21.0457,
    lng: 105.8952,
    aliases: ['long bien', 'aeon long bien', 'ngoc lam', 'viet hung'],
  },
  {
    address: 'Nam Từ Liêm',
    lat: 21.0149,
    lng: 105.7644,
    aliases: ['nam tu liem', 'my dinh', 'keangnam', 'me tri'],
  },
  {
    address: 'Bắc Từ Liêm',
    lat: 21.0695,
    lng: 105.7685,
    aliases: ['bac tu liem', 'co nhue', 'xuan dinh'],
  },
  {
    address: 'Hà Đông',
    lat: 20.9693,
    lng: 105.7752,
    aliases: ['ha dong', 'van quan', 'mo lao'],
  },
  {
    address: 'Gia Lâm',
    lat: 21.0159,
    lng: 105.9403,
    aliases: ['gia lam', 'trau quy', 'ocean park'],
  },
  {
    address: 'Đông Anh',
    lat: 21.1376,
    lng: 105.8473,
    aliases: ['dong anh'],
  },
  {
    address: 'Thanh Trì',
    lat: 20.9417,
    lng: 105.8479,
    aliases: ['thanh tri'],
  },
  {
    address: 'Sân bay Nội Bài',
    lat: 21.2187,
    lng: 105.8042,
    aliases: ['noi bai', 'san bay noi bai', 'soc son'],
  },
  {
    address: 'Hoài Đức',
    lat: 21.0238,
    lng: 105.7024,
    aliases: ['hoai duc'],
  },
  {
    address: 'Chương Mỹ',
    lat: 20.9167,
    lng: 105.6914,
    aliases: ['chuong my'],
  },
  {
    address: 'Thanh Oai',
    lat: 20.8581,
    lng: 105.7678,
    aliases: ['thanh oai'],
  },
  {
    address: 'Thường Tín',
    lat: 20.8706,
    lng: 105.8622,
    aliases: ['thuong tin'],
  },
  {
    address: 'Thạch Thất',
    lat: 21.0468,
    lng: 105.5653,
    aliases: ['thach that'],
  },
  {
    address: 'Sơn Tây',
    lat: 21.1382,
    lng: 105.5059,
    aliases: ['son tay'],
  },
  {
    address: 'Ba Vì',
    lat: 21.1489,
    lng: 105.3886,
    aliases: ['ba vi'],
  },
]

const VILLAGE_COORDINATES: Record<string, { lat: number; lng: number }> = {
  'bat trang': { lat: 20.9765, lng: 105.9154 },
  'van phuc': { lat: 20.9746, lng: 105.7745 },
  'phu vinh': { lat: 20.9035, lng: 105.6894 },
  chuong: { lat: 20.8588, lng: 105.7647 },
  'quat dong': { lat: 20.8414, lng: 105.8623 },
  'dao thuc': { lat: 21.1572, lng: 105.8877 },
  'son dong': { lat: 21.0365, lng: 105.7021 },
  'ha thai': { lat: 20.9056, lng: 105.8758 },
}

const ORIGIN_CUE = /(?:^|[\s,])(?:xuất\s*phát(?:\s+từ)?|điểm\s*đón|khu\s*vực\s*đón|đón\s*(?:ở|tại|từ|khách)?|khởi\s*hành(?:\s+từ)?|pickup(?:\s+(?:at|from))?|from|near)\b/iu
const NO_PICKUP_CUE = /(?:không\s*cần\s*(?:xe\s*)?đón|khong\s*can\s*(?:xe\s*)?don|không\s*đón|khong\s*don|không\s*cần\s*điểm\s*đón|bỏ\s*qua\s*(?:điểm|khu\s*vực)\s*đón|tự\s*túc(?:\s+di\s*chuyển)?|tu\s*tuc|tự\s*đi|no\s+pickup|without\s+pickup)/iu
const AMBIGUOUS_ORIGIN_CUE = /^(?:(?:ở|tại|từ|khu\s*vực|quanh|gần|trong|bên)?\s*)?(?:hà\s*nội|ha\s*noi|hanoi|trung\s*tâm(?:\s+hà\s*nội)?|trung\s*tam(?:\s+ha\s*noi)?|nội\s*thành|noi\s*thanh|gần\s*đây|gan\s*day|quanh\s*đây|chỗ\s*mình|chỗ\s*nào\s*cũng\s*được|ở\s*đây|ngoại\s*thành|khu\s*vực\s*(?:trung\s*tâm|nội\s*thành))[\s!.?]*$/iu

function hasPhrase(haystackFolded: string, aliasFolded: string): boolean {
  return new RegExp(`(?:^| )${aliasFolded.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?: |$)`, 'i').test(haystackFolded)
}

export function isNoPickupNeeded(text: string): boolean {
  return NO_PICKUP_CUE.test(text)
}

export function hasExplicitOriginCue(text: string): boolean {
  return ORIGIN_CUE.test(text)
}

export function resolveHanoiPickupLocation(text: string): PickupLocation | undefined {
  const folded = fold(text)
  if (!folded) return undefined
  for (const entry of HANOI_PICKUP_ENTRIES) {
    if (entry.aliases.some(alias => hasPhrase(folded, alias))) {
      return { address: entry.address, lat: entry.lat, lng: entry.lng }
    }
  }
  return undefined
}

export function coordinatesForVillage(villageName?: string, address?: string): { lat: number; lng: number } | undefined {
  const target = fold(`${villageName ?? ''} ${address ?? ''}`)
  if (!target) return undefined
  for (const [key, coords] of Object.entries(VILLAGE_COORDINATES)) {
    if (hasPhrase(target, key)) return coords
  }
  return undefined
}

/** Road-adjusted Haversine distance in km (rounded to 1 decimal, minimum 1 km). */
export function estimateDistanceKm(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const R = 6371
  const dLat = toRad(to.lat - from.lat)
  const dLng = toRad(to.lng - from.lng)
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(from.lat)) * Math.cos(toRad(to.lat)) * Math.sin(dLng / 2) ** 2
  const straightKm = 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  const roadKm = straightKm * 1.25
  return Math.max(1, Math.round(roadKm * 10) / 10)
}

export type PickupResolution =
  | { kind: 'resolved'; location: PickupLocation; rawSpan: string }
  | { kind: 'waived'; rawSpan: string }
  | { kind: 'ambiguous'; rawSpan: string }
  | { kind: 'none' }

export function resolvePickupInput(text: string, isOriginPending: boolean): PickupResolution {
  const trimmed = text.trim()
  if (!trimmed) return { kind: 'none' }

  const noPickup = trimmed.match(NO_PICKUP_CUE)
  if (noPickup) {
    return { kind: 'waived', rawSpan: noPickup[0].trim() }
  }

  const originCue = hasExplicitOriginCue(trimmed)
  const matchedLocation = resolveHanoiPickupLocation(trimmed)
  if (matchedLocation) {
    if (originCue || isOriginPending || fold(trimmed).split(' ').length <= 5) {
      return { kind: 'resolved', location: matchedLocation, rawSpan: trimmed }
    }
  }

  if (isOriginPending || originCue) {
    // Reject nationality phrasing like "từ Ý" from counting as ambiguous pickup area.
    const candidatePhrase = trimmed
      .replace(/^(?:đón\s*(?:ở|tại|từ)|xuất\s*phát\s*từ|khởi\s*hành\s*từ|từ|ở|tại|from|near|pickup(?:\s+(?:at|from))?)\s+/iu, '')
      .trim()
    if (candidatePhrase && isNationalityOrigin(candidatePhrase)) {
      return { kind: 'none' }
    }
    if (AMBIGUOUS_ORIGIN_CUE.test(trimmed) || AMBIGUOUS_ORIGIN_CUE.test(candidatePhrase)) {
      return { kind: 'ambiguous', rawSpan: trimmed }
    }
    if (isOriginPending && !matchedLocation && trimmed.length <= 60) {
      return { kind: 'ambiguous', rawSpan: trimmed }
    }
  }

  return { kind: 'none' }
}
