// jade 1/1/2027: the written reply said the nón lá workshops were "tại Cầu Giấy" (the pickup) and told a group of 10 to split.
import { describe, expect, it } from 'vitest'
import { introInput, introProblem, noteProblem } from '@/lib/ait/v2/intro'
import { prepareReasonJob } from '@/lib/matching/recommendation-service'

const item = (id: string, more = {}) => ({ experience_id: id, experience_name: 'Khâu nón lá', village_name: 'Chuông', craft_display: 'Nón lá', max_participants: 12, price_per_person: 150000, distance_km: 25, duration_minutes: 120, ...more })
const profile = { hard_constraints: { group_size: 10, origin: { origin_address: 'Cầu Giấy' } }, matching_attributes: [] }
const job = prepareReasonJob([item('a'), item('b')], profile)

describe('the pickup is not where the workshops are', () => {
  it('is given to the writer as the pickup, never as an area', () => {
    expect(job.requirements).not.toHaveProperty('area')
    expect(job.requirements.pickup_point).toBe('Cầu Giấy')
  })
  it.each([
    'Mình đã hiểu đoàn muốn tham quan làng nghề tại Cầu Giấy, tập trung vào làm nón lá với 10 khách.',
    'Có 2 xưởng nón lá ở Cầu Giấy hợp với đoàn.',
    'Các xưởng làm nón lá ở đây đều cho khách tự tay làm.',
  ])('refuses "%s"', text => { expect(introProblem(text, job)).toBe('pickup_as_place') })
  it.each(['Đoàn 10 khách đón ở Cầu Giấy, muốn tự tay làm nón lá.', 'Xuất phát từ Cầu Giấy, đoàn sẽ tới các xưởng nón lá.', 'Các xưởng cách Cầu Giấy 25 km.'])('keeps "%s"', text => {
    expect(introProblem(text, job)).toBeUndefined()
  })
  it('a workshop really in that place may be said so', () => {
    const local = prepareReasonJob([item('a', { recommendation_facts: { experience_name: 'Khâu nón lá', address: 'Chuông, Thanh Oai, Hà Nội' } })], { hard_constraints: { origin: { origin_address: 'Thanh Oai' } } })
    expect(introProblem('Có xưởng nón lá ở Thanh Oai cho đoàn.', local)).toBeUndefined()
  })
})

describe('splitting the group', () => {
  const advice = 'Bạn có thể chia nhóm thành 2 phần nhỏ hơn 12 khách để trải nghiệm tốt hơn.'
  const facts = { handsOnMax: 12, groups: 2 }
  it('is refused when the workshops already take the whole group', () => {
    expect(noteProblem(advice, false, job, facts)).toBe('needless_split')
  })
  it('is kept when the group is larger than a session', () => {
    const large = prepareReasonJob([item('a')], { hard_constraints: { group_size: 20 } })
    expect(noteProblem(advice, false, large, facts)).toBeUndefined()
  })
  it('the writer gets the hands-on limit only for a larger group', async () => {
    expect((await introInput(job, 'Mình tìm xưởng nón lá.', { groupSize: 2 })).input.suc_chua_toi_da_xuong_tu_tay_lam).toBeUndefined()
    expect((await introInput(job, 'Mình tìm xưởng nón lá.', { groupSize: 500 })).input.suc_chua_toi_da_xuong_tu_tay_lam).toBeGreaterThan(0)
  })
})
