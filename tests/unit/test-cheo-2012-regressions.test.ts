import { describe, expect, it } from 'vitest'
import { parseTurn, hasValues } from '@/lib/ait/v2/parse'
import { userMessage } from '@/lib/prf/user-message'
import { groupDetailsText } from '@/lib/demo/commercial-handoff-service'
import { experienceLoginHref } from '@/app/explore/v3/login-href'
import { setDayOpen } from '@/lib/prf/provider-edit-form'
import { messageOutcome } from '@/app/ai-matching/matching-view'

// Cross-team test 20/12/2026 (Test-cheo-Hanoi-Artisan-Bridge): regressions of the Fail cases fixed on fix/cross-test-2012.
const NOW = new Date('2026-12-20T03:00:00Z') // Sunday 20/12/2026, 10:00 in Hanoi
const VILLAGES = ['Bát Tràng', 'Vạn Phúc', 'Quất Động', 'Phú Vinh', 'Chuông']
const p = (text: string) => parseTurn(text, NOW, VILLAGES)

describe('AI-04: a budget written with đ is read', () => {
  it('reads "tối đa 150.000đ mỗi khách" as 150 000 per person', () => {
    expect(p('Đoàn 10 người, tối đa 150.000đ mỗi khách').budget).toEqual({ amount: 150000, scope: 'per_person' })
  })
  it('reads "150.000 đồng", "150000vnd" and keeps "150.000/người"', () => {
    expect(p('đoàn 10 người 150.000 đồng mỗi người').budget?.amount).toBe(150000)
    expect(p('đoàn 10 người 150000vnd/người').budget?.amount).toBe(150000)
    expect(p('đoàn 10 người 150.000/người').budget?.amount).toBe(150000)
  })
})

describe('AI-06: a full date already over is not searched', () => {
  it('01/12/2026 on 20/12/2026 is a past date, not a date', () => {
    const parsed = p('Đoàn 10 người làm gốm ngày 01/12/2026')
    expect(parsed.date).toBeUndefined()
    expect(parsed.pastDate).toBe('2026-12-01')
    expect(hasValues(parsed)).toBe(true)
  })
  it('a future full date and a day without year still work', () => {
    expect(p('gốm 10 người ngày 27/12/2026').date).toBe('2026-12-27')
    expect(p('gốm 10 người ngày 01/12').date).toBe('2027-12-01')
  })
})

describe('AI-10: a village that is not on the platform is named', () => {
  it('finds "Chu Đậu" in "làng gốm Chu Đậu"', () => {
    expect(p('Tôi muốn đưa 10 khách đến làng gốm Chu Đậu').unknownVillage).toBe('Chu Đậu')
  })
  it('never flags a known village or a lower-case phrase', () => {
    expect(p('10 khách đi làng Bát Tràng').unknownVillage).toBeUndefined()
    expect(p('10 khách đi làng gốm Bát Tràng').unknownVillage).toBeUndefined()
    expect(p('làng gốm cho 10 khách').unknownVillage).toBeUndefined()
    expect(p('đi làng nghề nào cũng được').unknownVillage).toBeUndefined()
  })
})

describe('AI-14: a premium wish is read', () => {
  it('"cao cấp trọn ngày" is premium; a plain request is not', () => {
    expect(p('Đoàn 10 người, ngân sách 50.000đ mỗi người nhưng muốn chương trình cao cấp trọn ngày').premium).toBe(true)
    expect(p('Đoàn 10 người làm gốm').premium).toBe(false)
  })
})

describe('AI-06 / AI-10: the notice is shown before the reply on the page', () => {
  it('a clarify turn puts the notice first', () => {
    const outcome = messageOutcome({ ok: true, status: 201, body: { extraction: { is_complete: false, processing_status: 'Success', conversational_reply: 'Mình tìm xưởng làm gốm.', follow_up_text: 'Đoàn dự kiến đi ngày nào khác?', notice: 'Ngày 01/12/2026 đã qua.' }, tour_preference_profile: null } } as never)
    expect(outcome).toMatchObject({ kind: 'clarify', reply: 'Ngày 01/12/2026 đã qua. Mình tìm xưởng làm gốm.' })
  })
  it('a match turn carries the notice apart from the reply', () => {
    const outcome = messageOutcome({ ok: true, status: 201, body: { extraction: { is_complete: true, processing_status: 'Success', conversational_reply: 'Mình tìm xưởng làm gốm.', notice: 'Hiện chưa có làng Chu Đậu trên nền tảng.' }, tour_preference_profile: { hard_constraints: {} } } } as never)
    expect(outcome).toMatchObject({ kind: 'match', reply: 'Mình tìm xưởng làm gốm.', notice: 'Hiện chưa có làng Chu Đậu trên nền tảng.' })
  })
})

describe('AI-17: the first message to the workshop carries the group', () => {
  it('writes the head count and the day', () => {
    expect(groupDetailsText({ guests: 10, date: '2026-12-27' })).toBe('Đoàn 10 khách, dự kiến ngày 27/12/2026.')
    expect(groupDetailsText({ guests: 10 })).toBe('Đoàn 10 khách.')
    expect(groupDetailsText({ date: '2026-12-27' })).toBe('Đoàn, dự kiến ngày 27/12/2026.')
  })
  it('writes nothing for missing or invalid values', () => {
    expect(groupDetailsText(undefined)).toBe('')
    expect(groupDetailsText({ guests: 0, date: '27/12/2026' })).toBe('')
  })
})

describe('EX-14: sign-in from an experience comes back to it', () => {
  it('links to /login with the experience, day and group size as next', () => {
    const href = experienceLoginHref('abc-1', { date: '2026-12-27', guests: 20 })
    expect(href.startsWith('/login?next=')).toBe(true)
    expect(decodeURIComponent(href.slice('/login?next='.length))).toBe('/explore/experiences/abc-1?date=2026-12-27&guests=20')
    expect(experienceLoginHref('abc-1')).toBe(`/login?next=${encodeURIComponent('/explore/experiences/abc-1')}`)
  })
})

describe('EX-07: a day closed and opened again in the form keeps its hours', () => {
  const week = [{ weekday: 1, local_start: '07:00', local_end: '16:00' }, { weekday: 2, local_start: '07:00', local_end: '16:00' }]
  it('takes the hours the day had when the form opened', () => {
    const before = [...week, { weekday: 7, local_start: '06:30', local_end: '11:30' }]
    expect(setDayOpen(week, 7, true, before).find(row => row.weekday === 7)).toEqual({ weekday: 7, local_start: '06:30', local_end: '11:30' })
  })
  it('a day that was closed before still opens with 08:00-17:00', () => {
    expect(setDayOpen(week, 7, true).find(row => row.weekday === 7)).toEqual({ weekday: 7, local_start: '08:00', local_end: '17:00' })
  })
})

describe('EX-01: messages on the experience screens', () => {
  it('drops the rule code and says known messages in Vietnamese', () => {
    expect(userMessage('Image must be at least 800 px wide (BR-008)')).toBe('Ảnh cần rộng ít nhất 800 px.')
    expect(userMessage('Cần ít nhất một ca trong ngày (BR-020)')).toBe('Cần ít nhất một ca trong ngày')
    expect(userMessage('Internal Server Error')).toBe('Hệ thống đang gặp lỗi, bạn thử lại sau ít phút nhé.')
    expect(userMessage('', 'Không thể xử lý.')).toBe('Không thể xử lý.')
    expect(userMessage('Something new')).toBe('Something new')
  })
})
