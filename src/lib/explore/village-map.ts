// /villages/map (jade 1/1/2027): the villages of /villages placed on a real map. The data model has no coordinates, so the
// positions live here. Source: OpenStreetMap, read on 1/1/2027. Workshops have no address below the village, so they get no
// pin of their own: a pin would claim a place we do not know.
import type { ExploreSeed } from './catalog'
import { villageCards, villageView } from './v3-village'
import { formatVillageName } from '../village-name'
import type { ImageRef } from '../prf/media-urls'

export interface VillagePosition { lat: number; lng: number; approximate: boolean }

const POSITIONS: Record<string, VillagePosition> = {
  'bát tràng': { lat: 20.9796, lng: 105.9146, approximate: false },
  'chuông': { lat: 20.832, lng: 105.7607, approximate: false },
  'phú vinh': { lat: 20.9365, lng: 105.6476, approximate: false },
  'quất động': { lat: 20.8414, lng: 105.8778, approximate: false },
  'sơn đồng': { lat: 21.0441, lng: 105.7006, approximate: false },
  'vạn phúc': { lat: 20.9804, lng: 105.7756, approximate: false },
  // OpenStreetMap has no point for the village itself: centre of Thụy Lâm, the commune it belongs to.
  'đào thục': { lat: 21.1734, lng: 105.896, approximate: true },
}

export function villagePosition(name: string): VillagePosition | null {
  const lower = name.normalize('NFC').toLocaleLowerCase('vi')
  return Object.entries(POSITIONS).find(([key]) => lower.includes(key))?.[1] ?? null
}

export interface VillageMapPoint {
  id: string; name: string; craft: string; area: string; distance: string; image: ImageRef; experiences: number
  position: VillagePosition | null; directions: string
  workshops: Array<{ id: string; name: string; line: string }>
}

export function villageMapPoints(seed: ExploreSeed): VillageMapPoint[] {
  return villageCards(seed).map(card => {
    const view = villageView(seed, card.village_id, { kind: 'guest' }, { date: '', guests: null, ex: '' })
    const destination = [formatVillageName(card.name), card.area].filter(Boolean).join(', ')
    return {
      id: card.village_id, name: card.name, craft: card.craft, area: card.area, distance: card.distance, image: card.image,
      experiences: card.experiences, position: villagePosition(card.name),
      // By name, not by our pin: Google Maps knows the entrance better than one point per village.
      directions: `https://www.google.com/maps/dir/?${new URLSearchParams({ api: '1', destination })}`,
      workshops: (view?.providers ?? []).map(({ id, name, line }) => ({ id, name, line })),
    }
  })
}
