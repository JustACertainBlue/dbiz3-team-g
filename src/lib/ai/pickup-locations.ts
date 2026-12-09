export interface PickupLocation {
  address: string
  lat: number
  lng: number
}

// Closed list of canonical Hanoi pickup districts/areas supplied to the LLM enum and used for coordinate lookup.
export const HANOI_PICKUP_LOCATIONS: readonly PickupLocation[] = [
  { address: 'Phố cổ', lat: 21.0338, lng: 105.8505 },
  { address: 'Ba Đình', lat: 21.0352, lng: 105.8235 },
  { address: 'Hoàn Kiếm', lat: 21.0285, lng: 105.8542 },
  { address: 'Đống Đa', lat: 21.0181, lng: 105.8292 },
  { address: 'Hai Bà Trưng', lat: 21.0091, lng: 105.8568 },
  { address: 'Tây Hồ', lat: 21.0686, lng: 105.8181 },
  { address: 'Cầu Giấy', lat: 21.0333, lng: 105.7945 },
  { address: 'Thanh Xuân', lat: 20.9953, lng: 105.8056 },
  { address: 'Hoàng Mai', lat: 20.9765, lng: 105.8551 },
  { address: 'Long Biên', lat: 21.0457, lng: 105.8952 },
  { address: 'Nam Từ Liêm', lat: 21.0149, lng: 105.7644 },
  { address: 'Bắc Từ Liêm', lat: 21.0695, lng: 105.7685 },
  { address: 'Hà Đông', lat: 20.9693, lng: 105.7752 },
  { address: 'Gia Lâm', lat: 21.0159, lng: 105.9403 },
  { address: 'Đông Anh', lat: 21.1376, lng: 105.8473 },
  { address: 'Thanh Trì', lat: 20.9417, lng: 105.8479 },
  { address: 'Sân bay Nội Bài', lat: 21.2187, lng: 105.8042 },
  { address: 'Hoài Đức', lat: 21.0238, lng: 105.7024 },
  { address: 'Chương Mỹ', lat: 20.9167, lng: 105.6914 },
  { address: 'Thanh Oai', lat: 20.8581, lng: 105.7678 },
  { address: 'Thường Tín', lat: 20.8706, lng: 105.8622 },
  { address: 'Thạch Thất', lat: 21.0468, lng: 105.5653 },
  { address: 'Sơn Tây', lat: 21.1382, lng: 105.5059 },
  { address: 'Ba Vì', lat: 21.1489, lng: 105.3886 },
] as const

export const HANOI_PICKUP_NAMES: readonly string[] = HANOI_PICKUP_LOCATIONS.map(item => item.address)

const PICKUP_BY_NAME = new Map<string, PickupLocation>(
  HANOI_PICKUP_LOCATIONS.map(item => [item.address, item]),
)

export const VILLAGE_COORDINATES: Record<string, { lat: number; lng: number }> = {
  'bát tràng': { lat: 20.9765, lng: 105.9154 },
  'vạn phúc': { lat: 20.9746, lng: 105.7745 },
  'phú vinh': { lat: 20.9035, lng: 105.6894 },
  'chuông': { lat: 20.8588, lng: 105.7647 },
  'quất động': { lat: 20.8414, lng: 105.8623 },
  'đào thục': { lat: 21.1572, lng: 105.8877 },
  'sơn đồng': { lat: 21.0365, lng: 105.7021 },
  'hạ thái': { lat: 20.9056, lng: 105.8758 },
}

export function findPickupLocationByName(name: string | null | undefined): PickupLocation | undefined {
  if (!name) return undefined
  return PICKUP_BY_NAME.get(name.trim())
}

export function coordinatesForVillage(villageName?: string, address?: string): { lat: number; lng: number } | undefined {
  const haystack = `${villageName ?? ''} ${address ?? ''}`.toLowerCase()
  if (!haystack.trim()) return undefined
  for (const [village, coords] of Object.entries(VILLAGE_COORDINATES)) {
    if (haystack.includes(village)) return coords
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
