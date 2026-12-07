/**
 * UI v3 screen 22: each recommendation remains an individual experience card with the data from screen 02.
 */
import { describe, expect, it } from 'vitest'
import { recommendationCardView } from '@/app/ai-matching/card-view'

const rec = {
  experience_id: 'e1', provider_id: 'p1', experience_name: 'Nặn gốm thủ công', provider_name: 'Xưởng Bát Tràng',
  village_name: 'Bát Tràng', rank: 1, match_score: 91, price_per_person: 150000, max_participants: 12,
  explanation: 'Phù hợp với đoàn học sinh vì mỗi em có thể tự làm một sản phẩm gốm.',
}

describe('recommendationCardView', () => {
  it('maps every experience-card field without grouping recommendations by village', () => {
    const view = recommendationCardView({
      ...rec,
      card: {
        id: 'e1', name: rec.experience_name, image: null, fallbackImage: null,
        villageId: 'v1', villageLine: 'Làng Nón, Thanh Oai', providerName: 'Xưởng Nón Lá',
        distance: 'Cách trung tâm Hà Nội khoảng 13,6 km', craft: 'Làm nón lá',
        tags: ['Thời lượng 2 giờ', 'Tối đa 12 khách/ca', 'Mang sản phẩm về', 'Đặt trước 24 giờ'],
        highlights: ['Tự tay làm nón', 'Có nghệ nhân hướng dẫn'], included: true, availability: null,
        price: { kind: 'group', guests: 12, total: 1620000, old: 1800000, note: 'Giảm 10% giá đoàn' },
      },
    })

    expect(view).toEqual({
      id: 'e1', href: '/explore/experiences/e1', scheduleHref: '/explore/experiences/e1#lich',
      name: 'Nặn gốm thủ công', where: 'Làng Nón, Thanh Oai', villageId: 'v1', providerName: 'Xưởng Nón Lá',
      image: null, fallbackImage: null, craft: 'Làm nón lá', distance: 'Khoảng 14 km',
      duration: 'Thời lượng 2 giờ', capacity: 'Tối đa 12 khách/ca', booking: 'Đặt trước 24 giờ',
      extraTags: ['Mang sản phẩm về'], included: true, highlights: ['Tự tay làm nón', 'Có nghệ nhân hướng dẫn'],
      price: { kind: 'group', guests: 12, total: 1620000, old: 1800000, note: 'Giảm 10% giá đoàn' },
      pricePerPerson: 150000, why: 'Phù hợp với đoàn học sinh vì mỗi em có thể tự làm một sản phẩm gốm.',
    })
  })

  it('falls back to recommendation fields when detailed card data is unavailable', () => {
    const view = recommendationCardView(rec)
    expect(view).toMatchObject({
      where: 'Bát Tràng', providerName: 'Xưởng Bát Tràng', distance: '',
      capacity: 'Tối đa 12 khách/ca', pricePerPerson: 150000,
    })
  })

  it('encodes experience ids in detail and schedule links', () => {
    expect(recommendationCardView({ ...rec, experience_id: 'a b' })).toMatchObject({
      href: '/explore/experiences/a%20b',
      scheduleHref: '/explore/experiences/a%20b#lich',
    })
  })
})
