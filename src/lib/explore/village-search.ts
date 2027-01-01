import type { VillageMapPoint } from './village-map'
import { fold } from '../text/fold'

/** Villages whose name, craft, area or workshops contain every word of the query; a match in the name comes first. */
export function searchVillages(points: VillageMapPoint[], query: string): VillageMapPoint[] {
  const words = fold(query).split(/[\s,]+/).filter(word => word && word !== 'lang')
  if (!words.length) return points
  const has = (text: string) => words.every(word => fold(text).includes(word))
  const hits = points.filter(point => has([point.name, point.craft, point.area, ...point.workshops.map(row => row.name)].join(' ')))
  return [...hits.filter(point => has(point.name)), ...hits.filter(point => !has(point.name))]
}
