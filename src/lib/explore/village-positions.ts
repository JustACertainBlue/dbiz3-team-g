// Positions of the villages on /villages/map. No imports: scripts/explore/build-village-routes.mjs loads this file directly.
// Source: OpenStreetMap, read on 1/1/2027.
export interface VillagePosition { lat: number; lng: number; approximate: boolean }

export const VILLAGE_POSITIONS: Record<string, VillagePosition> = {
  'bát tràng': { lat: 20.9796, lng: 105.9146, approximate: false },
  'chuông': { lat: 20.832, lng: 105.7607, approximate: false },
  'phú vinh': { lat: 20.9365, lng: 105.6476, approximate: false },
  'quất động': { lat: 20.8414, lng: 105.8778, approximate: false },
  'sơn đồng': { lat: 21.0441, lng: 105.7006, approximate: false },
  'vạn phúc': { lat: 20.9804, lng: 105.7756, approximate: false },
  // OpenStreetMap has no point for the village itself: centre of Thụy Lâm, the commune it belongs to.
  'đào thục': { lat: 21.1734, lng: 105.896, approximate: true },
}

/** Key of VILLAGE_POSITIONS for a stored village name ("Làng gốm Bát Tràng" → "bát tràng"). */
export function villageKey(name: string): string | null {
  const lower = name.normalize('NFC').toLocaleLowerCase('vi')
  return Object.keys(VILLAGE_POSITIONS).find(key => lower.includes(key)) ?? null
}

export function villagePosition(name: string): VillagePosition | null {
  const key = villageKey(name)
  return key ? VILLAGE_POSITIONS[key] : null
}
