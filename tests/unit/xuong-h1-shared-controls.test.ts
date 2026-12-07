/**
 * Xưởng H1: shared foundation from the design of 07/12/2026 (README "Quy tắc chung", 05-nut-icon.html):
 * RemoveButton (✕), AddButton ("+ Thêm …"), IconButton, SectionHeading (action slot), Select size="sm", Toast, header menu spacing.
 * The tests render to static markup and read the CSS files (vitest runs in node, no DOM).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import RemoveButton from '@/app/ui-v3/RemoveButton'
import AddButton from '@/app/ui-v3/AddButton'
import IconButton from '@/app/ui-v3/IconButton'
import SectionHeading from '@/app/ui-v3/SectionHeading'
import Select from '@/app/ui-v3/Select'
import { createToastStore } from '@/app/ui-v3/toast-store'
import { ToastView } from '@/app/ui-v3/Toast'

;(globalThis as { React?: typeof React }).React = React
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const el = React.createElement as (type: unknown, props?: any, ...children: any[]) => React.ReactElement
const css = (path: string) => readFileSync(path, 'utf8')
const rule = (source: string, selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return source.match(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
}

describe('RemoveButton (✕ without a frame)', () => {
  const styles = css('src/app/ui-v3/xuong-controls.css')
  it('renders a button whose aria-label and tooltip are the given label', () => {
    const html = renderToStaticMarkup(el(RemoveButton, { label: 'Xoá ca', onClick: () => {} }))
    expect(html).toMatch(/^<button type="button" class="v3x-remove"[^>]*aria-label="Xoá ca"/)
    expect(html).toContain('title="Xoá ca"')
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"/)
  })
  it('refuses an empty label', () => {
    expect(() => renderToStaticMarkup(el(RemoveButton, { label: ' ', onClick: () => {} }))).toThrow(/label/)
  })
  it('has two variants: onSurface (grey) and onImage (white with a shadow)', () => {
    expect(renderToStaticMarkup(el(RemoveButton, { label: 'Xoá ảnh', variant: 'onImage' }))).toContain('v3x-remove v3x-remove--image')
    expect(rule(styles, '.v3x-remove')).toMatch(/border:\s*0/)
    expect(rule(styles, '.v3x-remove')).toMatch(/background:\s*none|background:\s*transparent/)
    expect(rule(styles, '.v3x-remove')).toMatch(/color:\s*#5F6B65/i)
    expect(rule(styles, '.v3x-remove')).toMatch(/width:\s*40px/)
    expect(rule(styles, '.v3x-remove--image')).toMatch(/color:\s*#fff/i)
    expect(rule(styles, '.v3x-remove--image')).toMatch(/drop-shadow|text-shadow/)
  })
})

describe('AddButton ("+ Thêm …")', () => {
  const styles = css('src/app/ui-v3/xuong-controls.css')
  it('renders the label after a plus icon', () => {
    const html = renderToStaticMarkup(el(AddButton, { onClick: () => {} }, 'Thêm ca'))
    expect(html).toMatch(/^<button type="button" class="v3x-add"/)
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"[\s\S]*<\/svg>Thêm ca<\/button>$/)
  })
  it('is 28px high, 13px/500, border #9FB3A6, radius 8px', () => {
    const r = rule(styles, '.v3x-add')
    expect(r).toMatch(/height:\s*28px/)
    expect(r).toMatch(/font:\s*500 13px/)
    expect(r).toMatch(/border:\s*1px solid #9FB3A6/i)
    expect(r).toMatch(/border-radius:\s*8px/)
  })
})

describe('IconButton (40px, framed)', () => {
  const styles = css('src/app/ui-v3/xuong-controls.css')
  it('renders a button with aria-label and title from the required label', () => {
    const html = renderToStaticMarkup(el(IconButton, { label: 'Sửa', icon: 'edit', onClick: () => {} }))
    expect(html).toMatch(/^<button type="button" class="v3x-icon"[^>]*aria-label="Sửa"/)
    expect(html).toContain('title="Sửa"')
  })
  it('renders an <a> when href is given', () => {
    const html = renderToStaticMarkup(el(IconButton, { label: 'Xem hồ sơ xưởng', icon: 'view', href: '/provider/p-1' }))
    expect(html).toMatch(/^<a[^>]*href="\/provider\/p-1"[^>]*class="v3x-icon"|^<a[^>]*class="v3x-icon"[^>]*href="\/provider\/p-1"/)
    expect(html).toContain('aria-label="Xem hồ sơ xưởng"')
    expect(html).toContain('title="Xem hồ sơ xưởng"')
  })
  it('offers edit, upload, download, view, attach and send icons', () => {
    for (const icon of ['edit', 'upload', 'download', 'view', 'attach', 'send'] as const) {
      expect(renderToStaticMarkup(el(IconButton, { label: icon, icon }))).toMatch(/<svg/)
    }
    expect(renderToStaticMarkup(el(IconButton, { label: 'Gửi', icon: 'send', tone: 'primary' }))).toContain('v3x-icon v3x-icon--primary')
  })
  it('is 40×40, border #CFCAC0, radius 10px; primary tone is #24513A', () => {
    const r = rule(styles, '.v3x-icon')
    expect(r).toMatch(/width:\s*40px/); expect(r).toMatch(/height:\s*40px/)
    expect(r).toMatch(/border:\s*1px solid #CFCAC0/i)
    expect(r).toMatch(/border-radius:\s*10px/)
    expect(rule(styles, '.v3x-icon--primary')).toMatch(/background:\s*#24513A/i)
  })
  it('leaves .pv3-iconbtn untouched', () => {
    const old = css('src/app/provider/v3/provider-v3.css')
    expect(old).toMatch(/\.pv3-iconbtn \{[^}]*width: 44px; height: 44px; border: 0; border-radius: 50%/)
  })
})

describe('SectionHeading (block title with an action slot on the right)', () => {
  const styles = css('src/app/ui-v3/xuong-controls.css')
  it('puts the action after the title in the same row', () => {
    const html = renderToStaticMarkup(el(SectionHeading, { id: 'photos', action: el(AddButton, null, 'Thêm ảnh') }, 'Ảnh xưởng'))
    expect(html).toMatch(/^<div class="v3x-heading"><h2 class="v3x-heading__title" id="photos">Ảnh xưởng<\/h2><div class="v3x-heading__action"><button/)
  })
  it('renders no action wrapper without an action', () => {
    expect(renderToStaticMarkup(el(SectionHeading, null, 'Giờ nhận đoàn'))).not.toContain('v3x-heading__action')
  })
  it('title is #0F3D2A 18px/600 and the action is pushed right', () => {
    expect(rule(styles, '.v3x-heading__title')).toMatch(/font:\s*600 18px/)
    expect(rule(styles, '.v3x-heading__title')).toMatch(/color:\s*#0F3D2A/i)
    expect(rule(styles, '.v3x-heading__action')).toMatch(/margin-left:\s*auto/)
  })
})

describe('Select (#321) arrow offset', () => {
  const styles = css('src/app/ui-v3/form-controls.css')
  it('default arrow sits 16px from the edge with the native arrow off', () => {
    expect(rule(styles, '.v3c-select__icon')).toMatch(/right:\s*16px/)
    expect(rule(styles, '.v3c-select > select.v3c-select__el')).toMatch(/appearance:\s*none/)
  })
  it('size="sm" adds a modifier and moves the arrow to 10px', () => {
    expect(renderToStaticMarkup(el(Select, { size: 'sm' } as never, el('option', null, 'a')))).toMatch(/class="v3c-select v3c-select--sm"/)
    expect(renderToStaticMarkup(el(Select, null, el('option', null, 'a')))).toMatch(/class="v3c-select"/)
    expect(rule(styles, '.v3c-select--sm .v3c-select__icon')).toMatch(/right:\s*10px/)
  })
  it('does not leak size to the native select element', () => {
    expect(renderToStaticMarkup(el(Select, { size: 'sm' } as never, el('option', null, 'a')))).not.toMatch(/<select[^>]* size=/)
  })
})

describe('Toast store', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('a success toast hides itself after 4 seconds', () => {
    const store = createToastStore()
    store.success('Đã lưu thay đổi', 'Hồ sơ xưởng đã cập nhật.')
    expect(store.getSnapshot()).toHaveLength(1)
    expect(store.getSnapshot()[0]).toMatchObject({ kind: 'success', title: 'Đã lưu thay đổi', detail: 'Hồ sơ xưởng đã cập nhật.' })
    vi.advanceTimersByTime(3999); expect(store.getSnapshot()).toHaveLength(1)
    vi.advanceTimersByTime(1); expect(store.getSnapshot()).toHaveLength(0)
  })
  it('an error toast stays until dismissed', () => {
    const store = createToastStore()
    store.error('Chưa lưu được thay đổi', { detail: 'Mất kết nối.' })
    vi.advanceTimersByTime(600_000)
    expect(store.getSnapshot()).toHaveLength(1)
    store.dismiss(store.getSnapshot()[0].id)
    expect(store.getSnapshot()).toHaveLength(0)
  })
  it('Thử lại runs the callback and closes the toast', () => {
    const store = createToastStore(); const retry = vi.fn()
    store.error('Chưa lưu được thay đổi', { onRetry: retry })
    const id = store.getSnapshot()[0].id
    store.retry(id)
    expect(retry).toHaveBeenCalledTimes(1)
    expect(store.getSnapshot()).toHaveLength(0)
  })
  it('notifies subscribers and stops after unsubscribe', () => {
    const store = createToastStore(); const seen = vi.fn()
    const off = store.subscribe(seen)
    store.success('A'); expect(seen).toHaveBeenCalled()
    off(); seen.mockClear(); store.success('B'); expect(seen).not.toHaveBeenCalled()
  })
  it('keeps at most 3 toasts, dropping the oldest', () => {
    const store = createToastStore()
    for (const title of ['1', '2', '3', '4']) store.error(title)
    expect(store.getSnapshot().map(t => t.title)).toEqual(['2', '3', '4'])
  })
})

describe('Toast view and layout', () => {
  const styles = css('src/app/ui-v3/toast.css')
  const success = { id: 1, kind: 'success' as const, title: 'Đã lưu thay đổi', detail: 'Hồ sơ xưởng đã cập nhật.' }
  const failure = { id: 2, kind: 'error' as const, title: 'Chưa lưu được thay đổi', detail: 'Mất kết nối.', onRetry: () => {} }
  it('success is role="status", error is role="alert"', () => {
    const html = renderToStaticMarkup(el(ToastView, { toasts: [success, failure], onDismiss: () => {}, onRetry: () => {} }))
    expect(html).toMatch(/<div[^>]*class="v3x-toast v3x-toast--success"[^>]*role="status"|role="status"[^>]*class="v3x-toast v3x-toast--success"/)
    expect(html).toMatch(/class="v3x-toast v3x-toast--error"[^>]*role="alert"|role="alert"[^>]*class="v3x-toast v3x-toast--error"/)
  })
  it('error shows "Thử lại" and a ✕ with a label; success has no "Thử lại"', () => {
    const errorHtml = renderToStaticMarkup(el(ToastView, { toasts: [failure], onDismiss: () => {}, onRetry: () => {} }))
    expect(errorHtml).toContain('Thử lại'); expect(errorHtml).toContain('aria-label="Đóng thông báo"')
    expect(renderToStaticMarkup(el(ToastView, { toasts: [success], onDismiss: () => {}, onRetry: () => {} }))).not.toContain('Thử lại')
  })
  it('renders nothing when there are no toasts', () => {
    expect(renderToStaticMarkup(el(ToastView, { toasts: [], onDismiss: () => {}, onRetry: () => {} }))).toBe('')
  })
  it('sits top right under the menu bar, fixed so it sticks while scrolling', () => {
    const r = rule(styles, '.v3x-toasts')
    expect(r).toMatch(/position:\s*fixed/)
    expect(r).toMatch(/top:\s*calc\(var\(--nav-h\) \+ 12px\)/)
    expect(r).toMatch(/right:\s*24px/)
    expect(rule(styles, '.v3x-toast--success')).toMatch(/border-color:|border:/)
  })
  it('the root layout mounts the provider so every screen can call useToast()', () => {
    const layout = css('src/app/layout.tsx')
    expect(layout).toMatch(/import ToastProvider from '\.\/ui-v3\/Toast'/)
    expect(layout).toMatch(/<ToastProvider>[\s\S]*<SessionHeader \/>[\s\S]*<\/ToastProvider>/)
  })
})

describe('Header menu spacing, design 07/12 (one component, every role)', () => {
  const shell = css('src/app/shell.css')
  it('items are 8px apart', () => { expect(rule(shell, '.hab-nav__items')).toMatch(/gap:\s*8px/) })
  it('every item has padding 8px 12px, is centred vertically, 15px/20px', () => {
    const r = rule(shell, '.hab-nav__items a')
    expect(r).toMatch(/padding:\s*8px 12px/)
    expect(r).toMatch(/align-items:\s*center/)
    expect(r).toMatch(/font:\s*500 15px\/20px/)
    expect(r).not.toMatch(/min-height/)
  })
  it('the selected item differs only by background (no weight, size or padding change)', () => {
    const r = rule(shell, '.hab-nav__items a[aria-current="page"]')
    expect(r).toMatch(/background:\s*var\(--c-nav-active\)/)
    expect(r).not.toMatch(/font|padding|border|min-height|height/)
  })
})
