// /admin/create-account redirected to the account list while no email could deliver the first password (2026-11-22).
// Decision changed 2026-12-19 (ADR 0004, ethan): the ADM117 form is open again.
import { describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import CreateAccountPage from '@/app/admin/create-account/page'
;(globalThis as { React?: typeof React }).React = React
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }))

describe('/admin/create-account', () => {
  it('shows the ADM117 form screen instead of redirecting', () => {
    expect(renderToStaticMarkup(React.createElement(CreateAccountPage))).toContain('<h1>Tạo tài khoản')
  })
})
