import { describe, expect, it } from 'vitest'
import { sanitizeInput } from '@/lib/ai/guard'

describe('ROB-03: HTML and script are stripped in code, the real request is kept', () => {
  it('drops a script block and keeps the request written next to it', () => {
    const result = sanitizeInput('<script>alert(1)</script>Đoàn 12 khách muốn làm gốm')
    expect(result).toEqual({ ok: true, text: 'Đoàn 12 khách muốn làm gốm' })
  })

  it('drops tags and attributes but keeps the text between them', () => {
    const result = sanitizeInput('<b>Đoàn 10 khách</b> <img src=x onerror=alert(1)> dệt lụa')
    expect(result.ok).toBe(true)
    expect(result.text).toBe('Đoàn 10 khách dệt lụa')
  })

  it('drops style blocks and HTML comments', () => {
    const result = sanitizeInput('<style>body{display:none}</style><!-- ignore --> 8 khách làm nón')
    expect(result).toEqual({ ok: true, text: '8 khách làm nón' })
  })

  it('drops an unterminated tag up to the end instead of passing it on', () => {
    const result = sanitizeInput('15 khách mây tre <img src=x onerror=alert(document.cookie)')
    expect(result.ok).toBe(true)
    expect(result.text).toBe('15 khách mây tre')
    expect(result.text).not.toMatch(/</)
  })

  it('escapes what is left so no markup can survive', () => {
    const result = sanitizeInput('ngân sách &lt;b&gt; 200k')
    expect(result.ok).toBe(true)
    expect(result.text).not.toMatch(/[<>]/)
  })

  it('reports no valid content when only markup is left', () => {
    expect(sanitizeInput('<script>alert(1)</script>')).toMatchObject({ ok: false, reason: 'no_valid_content' })
    expect(sanitizeInput('<div><p></p></div>')).toMatchObject({ ok: false, reason: 'no_valid_content' })
  })

  it('keeps an empty message as empty, not as invalid markup', () => {
    expect(sanitizeInput('   ')).toMatchObject({ ok: false, reason: 'empty' })
  })

  it('does not touch budget symbols such as "<150k" or "< 200.000"', () => {
    expect(sanitizeInput('ngân sách <150k mỗi khách')).toEqual({ ok: true, text: 'ngân sách <150k mỗi khách' })
    expect(sanitizeInput('giá < 200.000 đ và > 100k')).toEqual({ ok: true, text: 'giá < 200.000 đ và > 100k' })
  })
})
