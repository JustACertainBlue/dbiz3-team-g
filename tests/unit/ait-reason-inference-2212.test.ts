import { afterEach, describe, expect, it } from 'vitest'
import { audienceGuess, prepareReasonJob, runReasonJob, wishGuess } from '@/lib/matching/recommendation-service'
import { introProblem, noteProblem } from '@/lib/ait/v2/intro'
import { parseTurn } from '@/lib/ait/v2/parse'
import { softFromRules } from '@/lib/ait/v2/soft'
import { installFakeModel, restoreRealClients } from '../helpers/ait-fake-clients'

// jade 22/12: "tìm A xong gợi ý kèm lý do là chưa xác nhận A có hay không rất kì… tham quan thì đi nhiều nên không hợp
// và làm sản phẩm thì không phải đi lại nhiều nên có thể sẽ hợp".
const handsOn = { activity_types: ['Workshop/Hands-on'], duration_minutes: 60 }
const sightseeing = { activity_types: ['Sightseeing'], duration_minutes: 120 }

describe('reasons guess from the activity instead of "Chưa xác nhận được" (jade 22/12)', () => {
  afterEach(() => restoreRealClients())

  it('guesses for seniors from the kind: hands-on means little walking, a tour means walking', () => {
    expect(audienceGuess('seniors', handsOn)).toBe('Có thể hợp với khách lớn tuổi vì khách làm tại chỗ, ít phải đi lại, thời lượng ngắn (60 phút); nên hỏi xưởng về chỗ ngồi nghỉ và lối đi trong xưởng.')
    expect(audienceGuess('seniors', sightseeing)).toContain('có đi lại trong xưởng, hợp nếu đoàn đi lại được')
    expect(audienceGuess('seniors', {})).toBe('')
    expect(audienceGuess('general', handsOn)).toBe('')
  })

  it('guesses a photo or take-home wish from the kind, and says nothing when the kind says nothing', () => {
    expect(wishGuess('photo', sightseeing)).toBe('Có thể có góc chụp ảnh vì đoàn đi tham quan không gian xưởng; nên hỏi xưởng chỗ nào trong xưởng được chụp ảnh.')
    expect(wishGuess('take_home', handsOn)).toContain('khách tự tay làm ra sản phẩm')
    expect(wishGuess('take_home', sightseeing)).toBe('')
  })

  it('a card for "12 người muốn chỗ để chụp ảnh" talks about the photo wish, not only the capacity', async () => {
    const item = { experience_id: 'e1', experience_name: 'Tham quan xưởng chạm khắc gỗ', craft_type: 'Woodwork', max_participants: 30, duration_minutes: 120, experience_types: ['Sightseeing'] }
    installFakeModel({ reasons: { e1: { claims: [{ text: 'Nhận tối đa 30 khách, đủ cho đoàn 12 người.', fact_id: 'e1#capacity' }], criteria: [{ criterion_id: 'wish_photo', fact_id: null }] } } })
    const reasons = await runReasonJob(prepareReasonJob([item], { hard_constraints: { group_size: 12 } }, { wishes: { photo: true } }))
    expect(reasons.get('e1')).toContain('Có thể có góc chụp ảnh vì đoàn đi tham quan không gian xưởng')
    expect(reasons.get('e1')).not.toContain('Chưa xác nhận được')
  })
})

describe('the AI never invents access or facilities (jade 22/12, "đi bộ ngắn từ chỗ đỗ xe… chọn xe 16 chỗ")', () => {
  const job = { requirements: { group_size: 12 }, experiences: [{ experience_id: 'a', facts: { name: 'Nặn cốc gốm', village: 'Bát Tràng' } }] }
  it('refuses parking, walking and vehicle claims that no fact has', () => {
    expect(introProblem('Các xưởng đều có khoảng thời gian đi bộ ngắn từ chỗ đỗ xe, bạn nên chọn xe 16 chỗ.', job)).toBe('unverified_claim')
    expect(noteProblem('Bạn nên chọn xe 16 chỗ cho đoàn.', false, job)).toBe('unverified_claim')
    expect(introProblem('Mình gợi ý xưởng ở làng Bát Tràng cho đoàn 12 khách.', job)).toBeUndefined()
  })
})

describe('reading the group (jade 22/12)', () => {
  it('"khách lớn tuổi" is seniors and "ngồi là chính" means seated activities', () => {
    expect(parseTurn('12 khách lớn tuổi, thích việc nhẹ nhàng, ngồi là chính', new Date()).audience).toBe('seniors')
    expect(softFromRules('ngồi là chính').kinds).toEqual(['hands_on', 'show'])
  })
})
