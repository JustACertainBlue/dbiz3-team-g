import { describe, expect, it } from 'vitest'
import { introProblem } from '@/lib/ait/v2/intro'

const job = {
  requirements: { crafts: ['pottery'], group_size: 10, budget_per_person: 300000 },
  experiences: [
    { experience_id: 'a', facts: { name: 'Làm gốm thủ công', provider_name: 'Xưởng Gốm Minh', village: 'Bát Tràng', price_per_person: 250000 } },
    { experience_id: 'b', facts: { name: 'Vẽ gốm', provider_name: 'Gốm Hạnh', village: 'Bát Tràng', price_per_person: 180000 } },
  ],
}

describe('v2 intro checks', () => {
  it('accepts a grounded intro', () => {
    expect(introProblem('Mình tìm được 2 xưởng gốm ở làng Bát Tràng hợp với đoàn 10 khách, giá từ 180.000 ₫/người.', job)).toBeUndefined()
  })
  it('refuses an amount that is not in the facts', () => {
    expect(introProblem('Có xưởng gốm chỉ 150.000 ₫/người cho đoàn bạn.', job)).toBe('unknown_amount')
  })
  it('refuses a number that is not in the facts', () => {
    expect(introProblem('Mình tìm được 7 xưởng gốm cho đoàn 10 khách.', job)).toBe('unknown_number')
  })
  it('refuses a place that is not in the facts', () => {
    expect(introProblem('Mình gợi ý các xưởng ở làng Phù Lãng cho đoàn.', job)).toBe('unknown_place')
  })
  it('refuses a question and a booking claim', () => {
    expect(introProblem('Đoàn mình muốn đi ngày nào nhỉ?', job)).toBe('question')
    expect(introProblem('Tour của bạn đã được xác nhận với xưởng Gốm Minh.', job)).toBe('unsafe')
  })
})

describe('step 4: the line after the cards (Q2)', () => {
  it('is a suggestion while the machine still asks, one open question otherwise', async () => {
    const { noteProblem } = await import('@/lib/ait/v2/intro')
    expect(noteProblem('Nếu đoàn ở cả ngày, bạn có thể ghép thêm buổi vẽ gốm ở Bát Tràng.', false, job)).toBeUndefined()
    expect(noteProblem('Đoàn có muốn ghép thêm buổi vẽ gốm không?', false, job)).toBe('question')
    expect(noteProblem('Đoàn có muốn ghép thêm buổi vẽ gốm không?', true, job)).toBeUndefined()
    expect(noteProblem('Đoàn muốn vẽ gốm? Hay nặn gốm?', true, job)).toBe('two_questions')
  })
  it('refuses superlatives and scenery claims the data cannot back (V4, V6)', async () => {
    const { noteProblem } = await import('@/lib/ait/v2/intro')
    expect(introProblem('Bát Tràng có cảnh đẹp để chụp ảnh cho khách.', job)).toBe('superlative')
    expect(introProblem('Đây là xưởng gốm độc đáo nhất Hà Nội.', job)).toBe('superlative')
    expect(noteProblem('Không gian làng nghề khác cảnh thiên nhiên nhưng khu phơi gốm có nét riêng hợp để chụp ảnh.', false, job)).toBeUndefined()
  })
})
