/**
 * After a confirmed logout (AUT026) the browser shows the Guest Explore screen, and going Back never shows the logout
 * popup again (human request 2026-12-18). The popup came back because the page kept it open in memory and the browser
 * restored that page from its back/forward cache.
 */
import { describe, expect, it, vi } from 'vitest'
import { leaveRestoredPage, submitLogout } from '@/app/components/header/AppHeader'

function fakeBrowser(ok: boolean) {
  const steps: string[] = []
  return {
    steps,
    fetch: vi.fn(async () => { steps.push('post'); return { ok } as Response }),
    sessionStorage: { clear: () => { steps.push('clear') } },
    location: { replace: (href: string) => { steps.push(`replace ${href}`) } },
  }
}

describe('logout', () => {
  it('closes the popup before it leaves, and replaces the page with Guest Explore', async () => {
    const browser = fakeBrowser(true)
    await submitLogout(browser, () => { browser.steps.push('close popup') })
    expect(browser.fetch).toHaveBeenCalledWith('/api/auth/logout', { method: 'POST' })
    expect(browser.steps).toEqual(['post', 'clear', 'close popup', 'replace /explore'])
  })

  it('stays on the page with the popup open when the server refuses, so the error can be shown', async () => {
    const browser = fakeBrowser(false)
    await expect(submitLogout(browser, () => { browser.steps.push('close popup') })).rejects.toThrow('Logout failed')
    expect(browser.steps).toEqual(['post'])
  })
})

describe('page restored from the back/forward cache', () => {
  it('goes to Guest Explore when the user had logged out on that page', () => {
    const browser = fakeBrowser(true)
    leaveRestoredPage(true, true, browser)
    expect(browser.steps).toEqual(['replace /explore'])
  })

  it('does nothing on a normal load or when the user is still signed in', () => {
    const browser = fakeBrowser(true)
    leaveRestoredPage(false, true, browser)
    leaveRestoredPage(true, false, browser)
    expect(browser.steps).toEqual([])
  })
})
