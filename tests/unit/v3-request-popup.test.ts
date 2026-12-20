import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }))
import RequestButton from '@/app/explore/v3/RequestButton'

// "Gửi yêu cầu đặt chỗ" popup: red * on the required fields, character counter under the note.
const two = [{ id: 'e1', name: 'N1', max: 12 }, { id: 'e2', name: 'N2', max: 8 }]
const render = (experiences = two) => renderToStaticMarkup(React.createElement(RequestButton, { experiences, initialOpen: true }))
const MARK = '<span class="v3rq__req" aria-hidden="true">*</span>'
const css = readFileSync('src/app/explore/v3/request-v3.css', 'utf8')

describe('request popup: required marks', () => {
  it('marks exactly Trải nghiệm, Ngày, Ca and Số khách, hidden from screen readers', () => {
    const markup = render()
    expect(markup.match(/v3rq__req/g)).toHaveLength(4)
    for (const label of ['Trải nghiệm', 'Ngày', 'Ca', 'Số khách']) expect(markup).toContain(`<span>${label}${MARK}</span>`)
  })
  it('one experience: no experience select, so three marks', () => {
    expect(render([two[0]]).match(/v3rq__req/g)).toHaveLength(3)
  })
  it('the optional note has no mark', () => {
    expect(render()).toMatch(/Ghi chú \(không bắt buộc\)<\//)
  })
  it('the mark is red', () => {
    expect(css).toMatch(/\.v3rq__req\{[^}]*color:#B3261E/)
  })
})

describe('request popup: note counter', () => {
  it('shows 0/500 and limits the textarea to 500, linked by aria-describedby', () => {
    const markup = render()
    const textarea = markup.match(/<textarea[^>]*>/)?.[0] ?? ''
    expect(textarea).toMatch(/maxLength="500"/i)
    expect(textarea).toContain('id="v3rq-note"')
    expect(textarea).toContain('aria-describedby="v3rq-note-count"')
    expect(markup).toMatch(/<span id="v3rq-note-count"[^>]*>0\/500<\/span>/)
  })
  it('the counter stays outside the label, so it is not read as part of the field name', () => {
    expect(render()).toContain('<label for="v3rq-note">Ghi chú (không bắt buộc)</label>')
  })
})
