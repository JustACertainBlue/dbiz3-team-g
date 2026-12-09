import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import ErrorPage from '@/app/error'

// error.tsx uses the classic JSX runtime (no React import), so React must be global when it is called outside Next.
;(globalThis as { React?: unknown }).React = React
const render = (error: Error & { digest?: string }) => renderToStaticMarkup(React.createElement(ErrorPage, { error, reset: () => undefined }))

describe('app error page | digest', () => {
  it('shows "Mã lỗi: <digest>" in small text when Next supplies a digest', () => {
    const html = render(Object.assign(new Error('secret internal message'), { digest: '1234567890' }))
    expect(html).toContain('Mã lỗi: 1234567890'); expect(html).toContain('<small')
  })
  it('never shows the error message or stack', () => {
    const html = render(Object.assign(new Error('secret internal message'), { digest: 'abc' }))
    expect(html).not.toContain('secret internal message')
  })
  it('shows no code line when there is no digest, and keeps the old text and actions', () => {
    const html = render(new Error('x'))
    expect(html).not.toContain('Mã lỗi'); expect(html).toContain('Không thể tải nội dung'); expect(html).toContain('Thử lại')
  })
})
