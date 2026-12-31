/** Ghép tour AI: one tour through the suggested villages (jade 1/1/2027), by road time measured on OpenStreetMap. */
import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { decodeLine, durationMinutes, googleMapsTour, minutesText, planTour, tourStops, DEFAULT_START, type RouteLegs } from '@/lib/ait/tour-route'
import { VILLAGE_POSITIONS } from '@/lib/explore/village-positions'
import { HANOI_PICKUP_LOCATIONS } from '@/lib/ai/pickup-locations'
import routes from '@/lib/explore/village-routes.json'

;(globalThis as { React?: typeof React }).React = React
const legs = routes as unknown as RouteLegs
const rec = (id: string, village: string, duration = '90 phút') => ({ experience_id: id, provider_id: `p-${id}`, experience_name: `Trải nghiệm ${id}`, village_name: village, card: { villageId: `v-${village}`, tags: [duration] } })

describe('tourStops', () => {
  it('keeps one stop per village, the best ranked experience first; suggestions only add villages', () => {
    const stops = tourStops([rec('1', 'Bát Tràng'), rec('2', 'Bát Tràng'), rec('3', 'Vạn Phúc')], [rec('4', 'Vạn Phúc'), rec('5', 'Chuông', '2 giờ')])
    expect(stops.map(stop => [stop.key, stop.experience, stop.minutes, stop.suggested])).toEqual([
      ['bát tràng', 'Trải nghiệm 1', 90, false], ['vạn phúc', 'Trải nghiệm 3', 90, false], ['chuông', 'Trải nghiệm 5', 120, true],
    ])
  })
  it('leaves out a village with no measured road', () => {
    expect(tourStops([rec('1', 'Làng chưa biết')], [])).toEqual([])
  })
})

describe('durationMinutes', () => {
  it('reads the duration shown on the card, and says nothing for other text', () => {
    expect(durationMinutes('90 phút')).toBe(90)
    expect(durationMinutes('2 giờ')).toBe(120)
    expect(durationMinutes('2 giờ 30 phút')).toBe(150)
    expect(durationMinutes('Tối đa 12 khách/ca')).toBeNull()
  })
})

describe('planTour', () => {
  const small: RouteLegs = {
    'S|a': [10, 10, ''], 'S|b': [30, 30, ''], 'a|b': [5, 5, ''], 'b|a': [5, 50, ''], 'a|S': [10, 10, ''], 'b|S': [12, 12, ''],
  }
  it('chooses the order with the least driving and comes back to the start', () => {
    const plan = planTour('S', ['b', 'a'], small)!
    expect(plan.order).toEqual(['a', 'b'])
    expect(plan.legs.map(leg => [leg.from, leg.to, leg.minutes])).toEqual([['S', 'a', 10], ['a', 'b', 5], ['b', 'S', 12]])
    expect([plan.km, plan.minutes]).toEqual([27, 27])
  })
  it('returns null instead of a partial tour when a road is missing or no village is chosen', () => {
    expect(planTour('S', ['a', 'x'], small)).toBeNull()
    expect(planTour('S', [], small)).toBeNull()
  })
})

describe('village-routes.json', () => {
  it('has every road the screen can ask for', () => {
    const villages = Object.keys(VILLAGE_POSITIONS)
    for (const start of HANOI_PICKUP_LOCATIONS) expect(planTour(start.address, villages.slice(0, 3), legs), start.address).not.toBeNull()
    for (const a of villages) {
      for (const b of villages) if (a !== b) expect(legs[`${a}|${b}`], `${a}|${b}`).toBeDefined()
      expect(legs[`${DEFAULT_START}|${a}`]).toBeDefined()
    }
  })
  it('the line of a road starts and ends near its two places', () => {
    const line = decodeLine(legs['bát tràng|chuông'][2])
    const near = (point: [number, number], key: string) => Math.hypot(point[0] - VILLAGE_POSITIONS[key].lat, point[1] - VILLAGE_POSITIONS[key].lng)
    expect(near(line[0], 'bát tràng')).toBeLessThan(0.01)
    expect(near(line.at(-1)!, 'chuông')).toBeLessThan(0.01)
  })
})

describe('texts', () => {
  it('writes time as hours and minutes', () => {
    expect([45, 60, 135].map(minutesText)).toEqual(['45 phút', '1 giờ', '2 giờ 15 phút'])
  })
  it('opens the same tour in Google Maps, in the same order', () => {
    const url = new URL(googleMapsTour('Hoàn Kiếm', ['Vạn Phúc', 'Chuông']))
    expect(url.searchParams.get('origin')).toBe('Hoàn Kiếm, Hà Nội')
    expect(url.searchParams.get('destination')).toBe('Hoàn Kiếm, Hà Nội')
    expect(url.searchParams.get('waypoints')).toBe('Làng Vạn Phúc, Hà Nội|Làng Chuông, Hà Nội')
  })
})

describe('TourRoute', () => {
  it('starts from the pickup of the conversation and plans the matched villages; a suggested one waits for a tap', async () => {
    const { TourRouteView } = await import('@/app/ai-matching/TourRoute')
    const html = renderToStaticMarkup(React.createElement(TourRouteView, { stops: tourStops([rec('1', 'Vạn Phúc'), rec('2', 'Chuông')], [rec('3', 'Quất Động')]), origin: 'Cầu Giấy', legs }))
    const plan = planTour('Cầu Giấy', ['vạn phúc', 'chuông'], legs)!
    expect(html).toMatch(/<option value="Cầu Giấy" selected="">/)
    expect(html).toContain(minutesText(plan.minutes))
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(2)
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(1)
  }, 30_000) // the first import of the icons can be slow on a busy machine
  it('an unknown pickup falls back to Hoàn Kiếm and says so', async () => {
    const { TourRouteView } = await import('@/app/ai-matching/TourRoute')
    const html = renderToStaticMarkup(React.createElement(TourRouteView, { stops: tourStops([rec('1', 'Vạn Phúc'), rec('2', 'Chuông')], []), origin: 'Hải Phòng', legs }))
    expect(html).toMatch(/<option value="Hoàn Kiếm" selected="">/)
    expect(html).toContain('Chưa có đường đi từ Hải Phòng')
  })
})
