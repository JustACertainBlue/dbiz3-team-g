/** /villages/map: villages on a real map (jade 1/1/2027). Leaflet runs in the browser only; the list is server-rendered. */
import { describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { seed } from './v3-village-fixtures'

;(globalThis as { React?: typeof React }).React = React

vi.mock('@/lib/explore/seed-repository', () => ({ loadExploreRuntime: async () => seed() }))

import { villageMapPoints, villagePosition } from '@/lib/explore/village-map'
import VillageMapPage from '@/app/villages/map/page'
import VillagesPage from '@/app/villages/page'

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ')

describe('villageMapPoints', () => {
  it('uses the same villages as /villages, with their workshops', () => {
    const points = villageMapPoints(seed())
    expect(points.map(point => point.name)).toEqual(['Bát Tràng', 'Vạn Phúc'])
    expect(points[0].workshops.map(row => row.id).sort()).toEqual(['p1', 'p3'])
    expect(points[0].experiences).toBe(4)
  })
  it('every demo village lies inside Hà Nội and has its own position', () => {
    const names = ['Bát Tràng', 'Vạn Phúc', 'Phú Vinh', 'Chuông', 'Quất Động', 'Đào Thục', 'Sơn Đồng']
    const positions = names.map(name => villagePosition(name)!)
    for (const p of positions) {
      expect(p.lat).toBeGreaterThan(20.56); expect(p.lat).toBeLessThan(21.39)
      expect(p.lng).toBeGreaterThan(105.28); expect(p.lng).toBeLessThan(106.02)
    }
    expect(new Set(positions.map(p => `${p.lat},${p.lng}`)).size).toBe(names.length)
  })
  it('finds a village stored with a longer name, and invents no position for an unknown one', () => {
    expect(villagePosition('Làng gốm Bát Tràng')).toEqual(villagePosition('Bát Tràng'))
    expect(villagePosition('Làng chưa biết')).toBeNull()
  })
  it('keeps a village without a position in the list, without a pin', () => {
    const data = seed()
    data.villages[0] = { ...data.villages[0], name: 'Làng chưa biết' }
    const point = villageMapPoints(data).find(row => row.id === 'v1')
    expect(point).toBeDefined()
    expect(point!.position).toBeNull()
  })
  it('directions search by village name, not by our pin', () => {
    const url = new URL(villageMapPoints(seed())[0].directions)
    expect(url.origin + url.pathname).toBe('https://www.google.com/maps/dir/')
    expect(url.searchParams.get('destination')).toBe('Làng Bát Tràng, Gia Lâm, Hà Nội')
  })
})

describe('pages', () => {
  it('/villages/map renders the list of villages before any script runs', async () => {
    const html = renderToStaticMarkup(await VillageMapPage())
    expect(text(html)).toContain('Bản đồ làng nghề')
    expect(text(html)).toMatch(/Bát Tràng Làm gốm · Gia Lâm, Hà Nội/)
    expect(html).toContain('href="/villages"')
  })
  it('/villages links to the map', async () => {
    expect(renderToStaticMarkup(await VillagesPage({ searchParams: {} }))).toContain('href="/villages/map"')
  })
})
