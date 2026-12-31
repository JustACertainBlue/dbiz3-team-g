// /villages/map (jade 1/1/2027): the villages of /villages placed on a real map. The data model has no coordinates, so the
// positions live in village-positions.ts. Workshops have no address below the village, so they get no
// pin of their own: a pin would claim a place we do not know.
import type { ExploreSeed } from './catalog'
import { villageCards, villageView } from './v3-village'
import { formatVillageName } from '../village-name'
import type { ImageRef } from '../prf/media-urls'
import { villagePosition, type VillagePosition } from './village-positions'

export { villagePosition }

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
