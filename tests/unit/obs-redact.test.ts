import { describe, expect, it } from 'vitest'
import { redactData, redactString } from '@/lib/log/redact'

describe('observability | redactString', () => {
  it('removes a PostgreSQL connection string with credentials and host', () => {
    const out = redactString('connect postgresql://hab_app.abc:S3cret!@aws-0-eu.pooler.supabase.com:6543/postgres failed')
    expect(out).not.toContain('S3cret'); expect(out).not.toContain('pooler.supabase.com'); expect(out).toContain('<url>')
    expect(redactString('postgres://u:p@h/db')).not.toContain('p@h')
  })
  it('removes URLs with credentials and any other URL', () => {
    expect(redactString('GET https://user:pw@example.com/a?token=1')).not.toMatch(/pw|token=1|example\.com/)
  })
  it('removes Bearer tokens and JWTs', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.abcDEF123_-xyz'
    expect(redactString(`Authorization: Bearer ${jwt}`)).not.toContain('eyJ')
    expect(redactString('Bearer abc.def.ghi')).toBe('Bearer <redacted>')
    expect(redactString(`token leaked ${jwt}`)).not.toContain(jwt)
  })
  it('removes key=value secrets', () => {
    for (const text of ['password=hunter2', 'api_key: sk-live-123', 'secret=abc', 'token=zzz', 'passwd = qwerty']) {
      expect(redactString(text)).toContain('<redacted>')
      expect(redactString(text)).not.toMatch(/hunter2|sk-live-123|abc|zzz|qwerty/)
    }
  })
  it('removes cookies (header form and product session pair)', () => {
    expect(redactString('cookie: hab_session=abc123def; other=1')).not.toMatch(/abc123def|other=1/)
    expect(redactString('Set-Cookie: hab_session=abc123def; Path=/; HttpOnly')).not.toContain('abc123def')
    expect(redactString('got hab_session=abc123def here')).not.toContain('abc123def')
  })
  it('masks e-mail addresses and Vietnamese phone numbers', () => {
    expect(redactString('contact nguyen.van.a+x@example.com now')).toBe('contact <email> now')
    for (const phone of ['0912345678', '+84 912 345 678', '0912.345.678', '84912345678', '091 234 5678']) {
      expect(redactString(`call ${phone} today`)).toBe('call <phone> today')
    }
  })
  it('leaves harmless text, UUIDs, timestamps and short numbers alone', () => {
    const text = 'request 1234567 at 2026-12-08T10:00:00.000Z id 123e4567-e89b-12d3-a456-426614174000 ok'
    expect(redactString(text)).toBe(text)
  })
})

describe('observability | redactData', () => {
  it('drops sensitive keys entirely, at any depth and case', () => {
    const out = redactData({
      password: 'x', Token: 'x', cookie: 'x', Authorization: 'x', 'x-api-key': 'x', content: 'tin nhắn', body: { a: 1 }, message_text: 'hi',
      file: Buffer.from('x'), attachments: [1], email: 'a@b.co', phone: '0912345678', session_id: 's', prompt: 'p',
      ok: 1, route: '/x', nested: { secret: 's', fine: 'yes' }, list: [{ password: 'p', keep: 2 }],
    }) as Record<string, unknown>
    expect(Object.keys(out).sort()).toEqual(['list', 'nested', 'ok', 'route'])
    expect(out.nested).toEqual({ fine: 'yes' })
    expect(out.list).toEqual([{ keep: 2 }])
  })
  it('redacts string values, survives cycles and caps depth, size and length', () => {
    const cyc: Record<string, unknown> = { a: 'user@example.com' }; cyc.self = cyc
    const out = redactData(cyc) as Record<string, unknown>
    expect(out.a).toBe('<email>')
    expect(JSON.stringify(out)).toContain('<circular>')
    expect(JSON.stringify(redactData({ s: 'x'.repeat(5000) })).length).toBeLessThan(700)
    expect((redactData({ list: Array.from({ length: 100 }, (_, i) => i) }) as { list: unknown[] }).list.length).toBeLessThanOrEqual(21)
  })
})
