import { describe, expect, it } from 'vitest'
import { parseTurn, hasValues } from '@/lib/ait/v2/parse'

const NOW = new Date('2026-12-15T03:00:00Z') // Tuesday in Hanoi
const p = (t: string) => parseTurn(t, NOW)

describe('v2 parseTurn — VN cases', () => {
  const rows: Array<[string, Record<string, unknown>]> = [
    ['tim cho 20 hs lam gom t7 tuan sau duoi 300k', { crafts: ['pottery'], groupSize: 20, date: '2026-12-26', amount: 300000 }],
    ['doan 15 ng lam lua, ngan sach 200k/ng', { crafts: ['silk'], groupSize: 15, amount: 200000, scope: 'per_person' }],
    ['cho mk 10 khach di bat trang cn nay', { crafts: ['pottery'], villages: ['Bát Tràng'], groupSize: 10, date: '2026-12-20' }],
    ['theu tay cho 12 nguoi ngay mai', { crafts: ['embroidery'], groupSize: 12, date: '2026-12-16' }],
    ['may tre dan 8 ng, tầm 1tr cả đoàn', { crafts: ['bamboo'], groupSize: 8, amount: 1000000, scope: 'total' }],
    ['gốm 25 khách 20/12', { crafts: ['pottery'], groupSize: 25, date: '2026-12-20' }],
    ['đi làm nón lá ở làng chuông cho 16 bạn', { crafts: ['conical hat'], groupSize: 16 }],
    ['lam gom cho tre con vui vui', { crafts: ['pottery'], audience: 'families_with_kids' }],
    ['sv 30 bạn muốn xem rối nước', { crafts: ['water puppetry'], groupSize: 30, audience: 'university_students' }],
    ['ko can don, doan 10ng lam gom', { crafts: ['pottery'], groupSize: 10, originNone: true }],
    ['đón ở phố cổ, 10 khách làm gốm', { crafts: ['pottery'], groupSize: 10, origin: 'Phố cổ' }],
    ['lam gôm 10 ng', { crafts: ['pottery'], groupSize: 10 }],
    ['chạm gỗ 12 ng thứ 6 tuần này', { crafts: ['woodcarving'], groupSize: 12, date: '2026-12-18' }],
    ['dệt lụa vạn phúc 2tr cả đoàn 10 ng', { crafts: ['silk'], villages: ['Vạn Phúc'], groupSize: 10, amount: 2000000, scope: 'total' }],
    ['20 hs cấp 1 đi trải nghiệm làng nghề', { groupSize: 20, audience: 'primary_students' }],
    ['Khoảng 2 xe 16 chỗ đi làm gốm', { crafts: ['pottery'], groupSize: 32, guessed: true }],
    ['gia đình có 2 bé muốn làm gốm', { crafts: ['pottery'], groupSize: 4, guessed: true }],
    ['Làm gốm cho 10 khách ngày 10', { crafts: ['pottery'], groupSize: 10, date: '2027-01-10' }],
    ['gốm 3 triệu 6 cả đoàn 12 người', { amount: 3600000, scope: 'total', groupSize: 12 }],
    ['làm gốm cuối tuần này', { date: '2026-12-19' }],
    ['gốm 10 người, à quên, lụa', { crafts: ['silk'] }],
    ['không làm gốm nữa', { crafts: [], removeCrafts: ['pottery'] }],
  ]
  for (const [text, want] of rows) {
    it(text, () => {
      const r = p(text)
      if ('crafts' in want) expect(r.crafts).toEqual(want.crafts)
      if ('removeCrafts' in want) expect(r.removeCrafts).toEqual(want.removeCrafts)
      if ('villages' in want) expect(r.villages).toEqual(want.villages)
      if ('groupSize' in want) expect(r.groupSize).toBe(want.groupSize)
      if ('guessed' in want) expect(Boolean(r.groupSizeGuessed)).toBe(want.guessed)
      if ('date' in want) expect(r.date).toBe(want.date)
      if ('amount' in want) expect(r.budget?.amount).toBe(want.amount)
      if ('scope' in want) expect(r.budget?.scope).toBe(want.scope)
      if ('audience' in want) expect(r.audience).toBe(want.audience)
      if ('origin' in want) expect(r.origin).toBe(want.origin)
      if ('originNone' in want) expect(r.originNone).toBe(want.originNone)
    })
  }
})

describe('v2 parseTurn — cues', () => {
  it('bare number', () => { expect(p('15').bareNumber).toBe(15); expect(hasValues(p('15'))).toBe(false) })
  it('agree', () => { expect(p('ok').cues.agree).toBe(true); expect(p('ừ').cues.agree).toBe(true) })
  it('why question', () => { const r = p('Sao gợi ý xưởng đầu tiên?'); expect(r.cues.why).toBe(true); expect(r.crafts).toEqual([]) })
  it('more options', () => expect(p('cho mình chỗ khác').cues.moreOptions).toBe(true))
  it('nearest', () => expect(p('chỗ nào gần hơn không').nearest).toBe(true))
  it('new request', () => expect(p('làm lại từ đầu nhé').cues.newRequest).toBe(true))
  it('lùi 1 ngày', () => expect(p('lùi 1 ngày').dateShiftDays).toBe(1))
  it('nâng lên 400', () => { const r = p('nâng lên 400'); expect(r.budget?.amount ?? r.bareNumber).toBeDefined() })
  it('kệ điểm đón', () => expect(p('kệ điểm đón').originNone).toBe(true))
  it('lựa chọn is not silk', () => expect(p('có lựa chọn nào khác').crafts).toEqual([]))
  it('bao gồm is not pottery', () => expect(p('giá bao gồm gì').crafts).toEqual([]))
})

describe('v2 parseTurn — step 4 fixes', () => {
  const at = new Date('2026-12-15T03:00:00Z')
  it('"một" is not "mốt"', () => {
    expect(parseTurn('team công ty 30 người, làm chung một sản phẩm', at).date).toBeUndefined()
    expect(parseTurn('ngày mốt đi làm gốm', at).date).toBe('2026-12-17')
  })
  it('a list after a removal word is removed whole', () => {
    expect(parseTurn('tìm gì đó độc lạ, không phải gốm lụa phổ biến', at)).toMatchObject({ crafts: [], removeCrafts: ['pottery', 'silk'] })
    expect(parseTurn('không muốn gốm và lụa', at)).toMatchObject({ crafts: [], removeCrafts: ['pottery', 'silk'] })
    expect(parseTurn('không phải gốm mà là lụa', at)).toMatchObject({ crafts: ['silk'], removeCrafts: ['pottery'] })
  })
  it('"nghe kể chuyện nghề" is not out of scope; "kể chuyện cười" still is', () => {
    expect(parseTurn('muốn nghe kể chuyện nghề, không cần tự làm', at).cues.outOfScope).toBe(false)
    expect(parseTurn('kể chuyện cười đi', at).cues.outOfScope).toBe(true)
  })
})
