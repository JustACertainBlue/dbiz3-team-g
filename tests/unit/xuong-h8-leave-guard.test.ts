import { readFileSync } from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { createLeaveGate, internalNavigation, type ClickLike } from '@/app/ui-v3/leave-guard-logic'
import LeaveDialog from '@/app/ui-v3/LeaveDialog'

// Xưởng H8 #3: the "Rời trang khi chưa lưu?" box on Sửa hồ sơ xưởng and Sửa / Thêm trải nghiệm.
const plain: ClickLike = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false }
const here = 'http://localhost:3000/provider/p1/edit'

describe('which clicks leave the page', () => {
  it('an in-app link to another page does', () => {
    expect(internalNavigation(plain, { href: 'http://localhost:3000/provider/p1', target: null, hasDownload: false }, here)).toBe('/provider/p1')
    expect(internalNavigation(plain, { href: '/provider/p1/experiences?x=1#a', target: '_self', hasDownload: false }, here)).toBe('/provider/p1/experiences?x=1#a')
  })
  it('same page, another site, new tab, download, modifier keys, right button, default prevented do not', () => {
    const a = (href: string, extra: Partial<{ target: string; hasDownload: boolean }> = {}) => ({ href, target: null, hasDownload: false, ...extra })
    expect(internalNavigation(plain, a('/provider/p1/edit#top'), here)).toBeNull()
    expect(internalNavigation(plain, a('https://example.com/x'), here)).toBeNull()
    expect(internalNavigation(plain, a('/x', { target: '_blank' }), here)).toBeNull()
    expect(internalNavigation(plain, a('/x', { hasDownload: true }), here)).toBeNull()
    for (const key of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey'] as const) expect(internalNavigation({ ...plain, [key]: true }, a('/x'), here), key).toBeNull()
    expect(internalNavigation({ ...plain, button: 1 }, a('/x'), here)).toBeNull()
    expect(internalNavigation({ ...plain, defaultPrevented: true }, a('/x'), here)).toBeNull()
  })
})

describe('the gate', () => {
  it('nothing unsaved: the move runs at once, no box', () => {
    const open = vi.fn(), go = vi.fn()
    const gate = createLeaveGate(() => false, open)
    expect(gate.request(go)).toBe(true)
    expect(go).toHaveBeenCalledTimes(1)
    expect(open).not.toHaveBeenCalled()
  })
  it('unsaved: the box opens and the move waits; "Ở lại" drops it', () => {
    const open = vi.fn(), go = vi.fn()
    const gate = createLeaveGate(() => true, open)
    expect(gate.request(go)).toBe(false)
    expect(gate.open).toBe(true); expect(open).toHaveBeenLastCalledWith(true); expect(go).not.toHaveBeenCalled()
    gate.stay()
    expect(gate.open).toBe(false); expect(open).toHaveBeenLastCalledWith(false); expect(go).not.toHaveBeenCalled()
    gate.leave() // nothing held any more
    expect(go).not.toHaveBeenCalled()
  })
  it('unsaved: "Rời trang" runs the held move once and closes the box', () => {
    const go = vi.fn(), open = vi.fn()
    const gate = createLeaveGate(() => true, open)
    gate.request(go); gate.leave()
    expect(go).toHaveBeenCalledTimes(1); expect(gate.open).toBe(false); expect(open).toHaveBeenLastCalledWith(false)
  })
  it('the dirty state is read when asked, so saving closes the guard', () => {
    let dirty = true
    const go = vi.fn()
    const gate = createLeaveGate(() => dirty)
    dirty = false
    expect(gate.request(go)).toBe(true)
  })
})

describe('the box', () => {
  const html = renderToStaticMarkup(React.createElement(LeaveDialog, { onStay: () => {}, onLeave: () => {} }))
  it('has the title, the sentence and the two buttons, "Ở lại" first', () => {
    expect(html).toContain('Rời trang khi chưa lưu?')
    expect(html).toContain('Các thay đổi chưa lưu sẽ mất.')
    expect(html).toMatch(/Ở lại<\/button><button[^>]*>Rời trang<\/button>/)
    expect(html).toContain('role="alertdialog"')
  })
  it('"Ở lại" takes the focus when the box opens, Esc stays', () => {
    const source = readFileSync('src/app/ui-v3/LeaveDialog.tsx', 'utf8')
    expect(source).toMatch(/stay\.current\?\.focus\(\)/)
    expect(source).toMatch(/Escape[^\n]*onStay\(\)/)
  })
})

describe('the three forms use the shared guard', () => {
  const forms = ['src/app/provider/[providerId]/edit/page.tsx', 'src/app/provider/[providerId]/experiences/new/page.tsx', 'src/app/provider/[providerId]/experiences/[experienceId]/edit/page.tsx']
  for (const file of forms) {
    it(`${file} calls useLeaveGuard and renders its box`, () => {
      const source = readFileSync(file, 'utf8')
      expect(source).toMatch(/import useLeaveGuard from '@\/app\/ui-v3\/useLeaveGuard'/)
      expect(source).toMatch(/useLeaveGuard\(/)
      expect(source).toMatch(/\{leaveDialog\}/)
    })
  }
})

describe('the hook', () => {
  const source = readFileSync('src/app/ui-v3/useLeaveGuard.tsx', 'utf8')
  it('closing or reloading the tab uses beforeunload only while unsaved', () => {
    expect(source).toMatch(/addEventListener\('beforeunload'/)
    expect(source).toMatch(/event\.preventDefault\(\)/)
  })
  it('links are caught on the capture phase before the Next.js link handler', () => {
    expect(source).toMatch(/addEventListener\('click', [a-zA-Z]+, true\)/)
    expect(source).toMatch(/stopPropagation\(\)/)
  })
})
