// jade 1/1/2027: a search box on the village map, so that a long list of villages stays usable.
import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { VillageMapPoint } from '@/lib/explore/village-map'
import { searchVillages } from '@/lib/explore/village-search'
import VillageMap from '@/app/villages/map/VillageMap'

;(globalThis as { React?: typeof React }).React = React

const point = (id: string, name: string, craft: string, area: string, workshop: string): VillageMapPoint => ({
  id, name, craft, area, distance: '', image: { url: '/x.png', alt: '' } as unknown as VillageMapPoint['image'], experiences: 1,
  position: { lat: 21, lng: 105.8, approximate: false }, directions: 'https://www.google.com/maps/dir/?api=1', workshops: [{ id: `p-${id}`, name: workshop, line: craft }],
})
const points = [
  point('1', 'Bát Tràng', 'Làm gốm', 'Gia Lâm, Hà Nội', 'Gốm Minh Châu'),
  point('2', 'Vạn Phúc', 'Dệt lụa', 'Hà Đông, Hà Nội', 'Lụa Hà Đông'),
  point('3', 'Chuông', 'Làm nón lá', 'Thanh Oai, Hà Nội', 'Nón Cô Lan'),
]
const found = (query: string) => searchVillages(points, query).map(row => row.name)

describe('searchVillages', () => {
  it('shows every village for an empty query', () => {
    expect(found('')).toHaveLength(3)
    expect(found('   ')).toHaveLength(3)
  })
  it('finds by village, craft, area and workshop, with or without accents', () => {
    expect(found('bat trang')).toEqual(['Bát Tràng'])
    expect(found('LỤA')).toEqual(['Vạn Phúc'])
    expect(found('thanh oai')).toEqual(['Chuông'])
    expect(found('minh chau')).toEqual(['Bát Tràng'])
  })
  it('takes the words in any order, and "làng" as a word people add', () => {
    expect(found('gốm gia lâm')).toEqual(['Bát Tràng'])
    expect(found('làng chuông')).toEqual(['Chuông'])
    expect(found('làng')).toHaveLength(3)
  })
  it('puts a village named by the query before one that only matches elsewhere', () => {
    const rows = [point('a', 'Phú Vinh', 'Mây tre', 'Chương Mỹ', 'Xưởng Vạn Phúc'), points[1]]
    expect(searchVillages(rows, 'vạn phúc').map(row => row.id)).toEqual(['2', 'a'])
  })
  it('finds nothing for an unknown word', () => { expect(found('pizza')).toEqual([]) })
})

describe('the search box', () => {
  it('is on the large map and on the map inside a page', () => {
    for (const embed of [false, true]) {
      const html = renderToStaticMarkup(React.createElement(VillageMap, { points, embed }))
      expect(html).toMatch(/<input[^>]*type="search"[^>]*>/)
      expect(html).toContain('Tìm làng, nghề hoặc xưởng')
    }
  })
})
