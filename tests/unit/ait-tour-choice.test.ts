/** Ghép tour AI: the tour appears only when the Agency settles on villages in the chat (jade 1/1/2027), never by itself. */
import { describe, expect, it } from 'vitest'
import React from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { settledTour, tourChoice, tourReply } from '@/lib/ait/tour-choice'
import { minutesText, planTour, type RouteLegs } from '@/lib/ait/tour-route'
import routes from '@/lib/explore/village-routes.json'

;(globalThis as { React?: typeof React }).React = React
const rec = (id: string, village: string) => ({ experience_id: id, experience_name: `Trải nghiệm ${id}`, village_name: village, card: { villageId: `v-${id}`, tags: ['90 phút'] } })
const first = { recommendations: [rec('1', 'Sơn Đồng'), rec('2', 'Đào Thục')], tourOrigin: 'Ba Đình' }
const latest = { recommendations: [rec('3', 'Bát Tràng'), rec('4', 'Vạn Phúc'), rec('5', 'Chuông')], additionalSuggestions: [rec('6', 'Quất Động')], tourOrigin: 'Cầu Giấy' }
const chosen = (text: string, turns: object[] = [first, latest]) => tourChoice(text, turns)?.stops.filter(stop => !stop.suggested).map(stop => stop.village)

describe('settling on villages', () => {
  it.each(['chốt 3 làng này', 'Chốt ba làng này nhé', 'ok chốt cả 3 làng', 'chot 3 lang nay', 'ghép mấy làng này lại giúp mình', 'chốt các làng này đi'])('"%s" takes the villages of the latest cards', text => {
    expect(chosen(text)).toEqual(['Bát Tràng', 'Vạn Phúc', 'Chuông'])
  })
  it('"2 làng này" takes the first two, and the others can still be added', () => {
    expect(chosen('chốt 2 làng này')).toEqual(['Bát Tràng', 'Vạn Phúc'])
    expect(tourChoice('chốt 2 làng này', [first, latest])!.stops.filter(stop => stop.suggested).map(stop => stop.village)).toEqual(['Chuông', 'Quất Động'])
  })
  it('named villages win over the count, and may come from an earlier answer', () => {
    expect(chosen('chốt 2 làng Bát Tràng với Chuông')).toEqual(['Bát Tràng', 'Chuông'])
    expect(chosen('ghép Sơn Đồng và Vạn Phúc')).toEqual(['Sơn Đồng', 'Vạn Phúc'])
    expect(chosen('chot bat trang voi chuong')).toEqual(['Bát Tràng', 'Chuông'])
  })
  it('starts from the pickup of the latest cards', () => {
    expect(tourChoice('chốt 3 làng này', [first, latest])!.origin).toBe('Cầu Giấy')
  })
})

describe('everything else still goes to the AI', () => {
  it.each([
    'còn làng nào khác không', 'chốt tour này', 'chốt Bát Tràng', 'chưa chốt 3 làng này đâu', 'nên chốt 2 làng nào', 'Bát Tràng với Vạn Phúc khác gì nhau',
    'chọn 3 làng gần Hoàn Kiếm', 'chốt Bát Tràng với Chuông, 25 khách, 300k', 'chốt chương trình ở Bát Tràng', 'đổi sang 2 làng khác', 'chốt 2 làng này nhưng bỏ Chuông',
  ])('"%s"', text => { expect(tourChoice(text, [first, latest])).toBeNull() })
  it('before any card, or when the cards are all in one village', () => {
    expect(tourChoice('chốt 3 làng này', [])).toBeNull()
    expect(tourChoice('chốt 2 làng này', [{ recommendations: [rec('1', 'Bát Tràng'), rec('2', 'Bát Tràng')] }])).toBeNull()
  })
})

describe('the answer', () => {
  it('names the villages, and says when fewer were suggested than asked for', () => {
    expect(tourReply(tourChoice('chốt 2 làng này', [latest])!)).toContain('Bát Tràng và Vạn Phúc')
    expect(tourReply(tourChoice('chốt 3 làng này', [{ recommendations: [rec('1', 'Bát Tràng'), rec('2', 'Chuông')] }])!)).toContain('mới có 2 làng')
  })
  it('never reads as a booking', () => {
    expect(tourReply(tourChoice('chốt 3 làng này', [latest])!)).toMatch(/chưa giữ chỗ/)
  })
  it('the page shows a tour only in a message that has one', () => {
    const page = readFileSync('src/app/ai-matching/page.tsx', 'utf8')
    expect(page).toContain('{msg.tour && <TourRoute tour={msg.tour} />}')
    expect(page.match(/<TourRoute/g)).toHaveLength(1)
  })
  it('the tour is planned with exactly the chosen villages', async () => {
    const { TourRouteView } = await import('@/app/ai-matching/TourRoute')
    const legs = routes as unknown as RouteLegs
    const tour = tourChoice('chốt 4 làng này', [latest])!
    const html = renderToStaticMarkup(React.createElement(TourRouteView, { ...tour, legs }))
    expect(html).toContain(minutesText(planTour('Cầu Giấy', tour.stops.map(stop => stop.key), legs)!.minutes))
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(4)
  }, 30_000) // the first import of the icons can be slow on a busy machine
})

describe('"chỉ đường đi" in the same chat', () => {
  const way = (more: object = {}) => ({ stops: tourChoice('chốt 2 làng này', [latest])!.stops.slice(0, 1), origin: 'Hà Đông', byDefault: true as const, ...more })
  it('after settling on villages, shows those from the new pickup', () => {
    const settled = tourChoice('chốt 3 làng này', [latest])!
    expect(settledTour(way(), [latest, { tour: settled }])).toEqual({ stops: settled.stops, origin: 'Hà Đông' })
    expect(settledTour(way(), [latest])).toBeNull()
    expect(settledTour(way(), [{ tour: settled }, latest])).toBeNull() // newer cards
    expect(settledTour(way({ byDefault: undefined }) as never, [latest, { tour: settled }])).toBeNull() // a village was named
  })
  it('a later "chốt" starts from the pickup given with it', () => {
    expect(tourChoice('chốt 3 làng này', [latest, { tour: way() }])!.origin).toBe('Hà Đông')
  })
})
