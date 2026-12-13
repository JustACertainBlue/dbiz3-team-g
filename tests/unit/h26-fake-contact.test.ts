/**
 * H26 (Khánh Linh 13/12, item 3): the ONE TypeScript definition of a fake contact, the same as supabase/manual/h21_contacts_rules.sql
 * (pg_temp.h21_is_fake / h21_norm_phone / h21_norm_email), so the app and the manual scripts agree on what "fake" means.
 *   fake phone : +84900000000 after normalisation (0900000000, 84900000000, +84 900 000 000 …)
 *   fake e-mail: ends with @example.invalid, or starts with demo84- (after trim + lower case)
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FAKE_EMAIL_DOMAIN, FAKE_EMAIL_PREFIX, FAKE_PHONE, isFakeContact, normEmail, normPhone } from '@/lib/contact/fake-contact'

describe('H26: shared fake-contact definition (same as h21_contacts_rules.sql)', () => {
  it('the constants are the ones of the SQL rules file', () => {
    const sql = readFileSync(join(process.cwd(), 'supabase', 'manual', 'h21_contacts_rules.sql'), 'utf8')
    expect(sql).toContain(`= '${FAKE_PHONE}'`)
    expect(sql).toContain(`LIKE '%${FAKE_EMAIL_DOMAIN}'`)
    expect(sql).toContain(`LIKE '${FAKE_EMAIL_PREFIX}%'`)
  })

  it.each([
    ['0900000000', '+84900000000'], ['84900000000', '+84900000000'], ['+84 900 000 000', '+84900000000'], ['900000000', '+84900000000'],
    ['(091) 234-5678', '+84912345678'], ['0912.345.678', '+84912345678'], [' 0912 345 678 ', '+84912345678'], ['', null], [undefined, null],
  ])('normPhone(%j) = %j', (raw, want) => expect(normPhone(raw)).toBe(want))

  it.each([[' Xuong@Example.Invalid ', 'xuong@example.invalid'], ['', null], [' ', null], [null, null]])('normEmail(%j) = %j', (raw, want) => expect(normEmail(raw)).toBe(want))

  it.each([
    ['business_email', 'ops@example.invalid', true], ['business_email', ' OPS@EXAMPLE.INVALID', true], ['business_email', 'demo84-agency@gmail.com', true],
    ['business_email', 'lienhe@dulichsonghong.vn', false], ['business_email', 'xuong@example.test', false], ['business_email', '', false], ['business_email', undefined, false],
    ['phone_number', '0900 000 000', true], ['phone_number', '+84912345678', false], ['phone_number', '', false],
  ] as const)('isFakeContact(%s, %j) = %s', (field, value, want) => expect(isFakeContact(field, value)).toBe(want))
})
