// Builds src/lib/explore/village-routes.json: road distance, driving time and line between the villages and
// the pickup points of AI matching. Run by hand after a position changes (needs the network, about a minute):
//   node --experimental-strip-types scripts/explore/build-village-routes.mjs
// The page reads the file, so the demo does not depend on a routing server. Source: OSRM demo server on OpenStreetMap data
// (at most 1 request a second); car, free-flowing traffic.
import { writeFileSync } from 'node:fs'
import { VILLAGE_POSITIONS } from '../../src/lib/explore/village-positions.ts'
import { HANOI_PICKUP_LOCATIONS } from '../../src/lib/ai/pickup-locations.ts'

const at = new Map([
  ...Object.entries(VILLAGE_POSITIONS).map(([key, p]) => [key, p]),
  ...HANOI_PICKUP_LOCATIONS.map(p => [p.address, p]),
])
const villages = Object.keys(VILLAGE_POSITIONS), starts = HANOI_PICKUP_LOCATIONS.map(p => p.address)
// Every needed pair, once: village → village, start → village → start.
const todo = new Set()
for (const a of villages) { for (const b of villages) if (a !== b) todo.add(`${a}|${b}`); for (const s of starts) { todo.add(`${s}|${a}`); todo.add(`${a}|${s}`) } }

// One request carries a chain of points and returns one leg per pair, so chain the pairs instead of asking one by one.
const chains = []
while (todo.size) {
  const chain = [...todo][0].split('|')
  todo.delete(chain.join('|'))
  while (chain.length < 50) {
    const next = [...todo].find(pair => pair.startsWith(`${chain.at(-1)}|`))
    if (!next) break
    todo.delete(next); chain.push(next.split('|')[1])
  }
  chains.push(chain)
}

function encode(points) {
  let out = '', last = [0, 0]
  for (const point of points) for (const i of [0, 1]) {
    const now = Math.round(point[i] * 1e5)
    let value = now - last[i]; last[i] = now
    value = value < 0 ? ~(value << 1) : value << 1
    for (; value >= 0x20; value >>= 5) out += String.fromCharCode((0x20 | (value & 0x1f)) + 63)
    out += String.fromCharCode(value + 63)
  }
  return out
}
/** Douglas–Peucker, about 25 m: enough at the zoom the route is shown. */
function simplify(points, tolerance = 0.00023) {
  if (points.length < 3) return points
  const [a, b] = [points[0], points.at(-1)], length = Math.hypot(b[0] - a[0], b[1] - a[1])
  let far = 0, index = 0
  points.forEach((p, i) => {
    const d = length ? Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / length : Math.hypot(p[0] - a[0], p[1] - a[1])
    if (d > far) [far, index] = [d, i]
  })
  return far > tolerance ? [...simplify(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(points.slice(index), tolerance)] : [a, b]
}

const legs = {}
for (const chain of chains) {
  const path = chain.map(key => `${at.get(key).lng},${at.get(key).lat}`).join(';')
  const response = await fetch(`https://router.project-osrm.org/route/v1/driving/${path}?steps=true&geometries=geojson&overview=false&continue_straight=false`, { headers: { 'User-Agent': 'village-route-builder/1.0' }, signal: AbortSignal.timeout(40000) })
  const body = await response.json()
  if (body.code !== 'Ok') throw new Error(`${response.status} ${body.code} ${body.message ?? ''}`)
  body.routes[0].legs.forEach((leg, i) => {
    const line = leg.steps.flatMap(step => step.geometry.coordinates.map(([lng, lat]) => [lat, lng]))
    legs[`${chain[i]}|${chain[i + 1]}`] = [Math.round(leg.distance / 100) / 10, Math.round(leg.duration / 60), encode(simplify(line))]
  })
  await new Promise(done => setTimeout(done, 1100))
}
writeFileSync(new URL('../../src/lib/explore/village-routes.json', import.meta.url), `${JSON.stringify(legs, null, 0).replaceAll('],"', '],\n"')}\n`)
console.log(`${Object.keys(legs).length} legs, ${chains.length} requests`)
