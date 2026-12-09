import { describe, expect, it } from 'vitest'
import { isKnownPlace } from '@/lib/ai/place-names'
import { buildSystemPrompt } from '@/lib/ai/prompt-templates'
import { shortLabel, conflictCriteria } from '@/lib/ai/llm-service'

const villages = [{ village_name: 'Làng gốm Bát Tràng' }, { village_name: 'Làng lụa Vạn Phúc' }, { village_name: 'Làng Chuông' }]

describe('isKnownPlace compares names with the villages of the database', () => {
  it('ignores case, diacritics and a leading "làng"', () => {
    expect(isKnownPlace('bat trang', villages)).toBe(true)
    expect(isKnownPlace('Làng Vạn Phúc', villages)).toBe(true)
    expect(isKnownPlace('chuông', villages)).toBe(true)
  })
  it('does not know a village that is not in the list', () => {
    expect(isKnownPlace('Chu Đậu', villages)).toBe(false)
    expect(isKnownPlace('', villages)).toBe(false)
  })
})

describe('the model fields are read for structure only', () => {
  it('shortLabel is one clean line of at most 80 characters', () => {
    expect(shortLabel('  bãi\nđỗ   xe <b>x</b> ')).toBe('bãi đỗ xe x')
    expect(shortLabel('a'.repeat(200))?.length).toBe(80)
    expect(shortLabel(42)).toBeUndefined()
    expect(shortLabel('   ')).toBeUndefined()
  })
  it('a conflict needs at least two criteria and keeps at most four', () => {
    expect(conflictCriteria(['ngân sách'])).toBeUndefined()
    expect(conflictCriteria('ngân sách')).toBeUndefined()
    expect(conflictCriteria(['a', 'b', 'c', 'd', 'e'])).toEqual(['a', 'b', 'c', 'd'])
  })
})

describe('the system prompt holds no price table, workshop list or facility description', () => {
  const prompt = buildSystemPrompt(undefined, { now: new Date('2026-12-09T03:00:00Z') })
  it('does not carry data that belongs to the database', () => {
    for (const stale of ['BẢNG ĐƠN GIÁ', '150.000 đ/khách', 'Team Pottery Challenge', 'sân lò rộng rãi', 'tối đa 12 khách']) {
      expect(prompt, stale).not.toContain(stale)
    }
  })
  it('describes the three structured fields', () => {
    for (const field of ['unknown_place', 'requirement_conflict', 'place_detail_topic']) expect(prompt).toContain(`"${field}"`)
  })
})
