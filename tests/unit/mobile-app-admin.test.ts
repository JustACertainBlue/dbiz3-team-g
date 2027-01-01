// Phone layout, admin decision (approved mockup of 01/01/2027): the decisions are buttons at the bottom of the screen.
import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import DecisionForm from '../../src/app/admin/_v3/DecisionForm'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }))

const bar = (target: React.ComponentProps<typeof DecisionForm>['target']) => {
  const html = renderToStaticMarkup(React.createElement(DecisionForm, { target, backHref: '/admin/providers' }))
  return /<div class="adm-bar m-only">.*?<\/div>/.exec(html)?.[0] ?? ''
}

describe('decision bar on phones', () => {
  it('has the two decisions of a workshop, and none that the API lacks', () => {
    const html = bar({ type: 'provider', id: 'p1' })
    expect(html).toContain('Yêu cầu bổ sung')
    expect(html).toContain('Duyệt')
    expect(html).not.toContain('Từ chối')
  })
  it('has the three decisions of a company, never as a form submit', () => {
    const html = bar({ type: 'agency', id: 'a1', kind: 'registration' })
    expect(html.match(/<button/g)).toHaveLength(3)
    expect(html).toContain('Từ chối')
    expect(html).not.toContain('type="submit"')
  })
})
