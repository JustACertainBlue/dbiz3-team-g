/**
 * After a logout the user stays on Guest Explore: Back never shows a screen from before the logout, not even its
 * "Agency only, please log in" gate (human request 2026-12-18). Screens opened after the logout keep a normal Back.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { forgetLoggedOutHistory, leaveLoggedOutHistory, rememberLoggedOutHistory } from '@/app/components/header/logout-history'

/** One tab: a list of history slots, the current position, and sessionStorage. */
function fakeTab(urls: string[]) {
  const store = new Map<string, string>()
  const slots = urls.map((url, i) => ({ key: `k${i}`, url }))
  let at = slots.length - 1
  let nextKey = slots.length
  return {
    sessionStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value) },
      removeItem: (key: string) => { store.delete(key) },
    },
    navigation: { entries: () => slots, get currentEntry() { return { key: slots[at].key, index: at } } },
    location: { replace: (url: string) => { slots[at].url = url } },
    open(url: string) { slots.splice(at + 1); slots.push({ key: `k${nextKey++}`, url }); at++ },
    back() { at-- },
    url: () => slots[at].url,
  }
}

describe('Back after a logout', () => {
  let tab: ReturnType<typeof fakeTab>
  beforeEach(() => {
    tab = fakeTab(['/login', '/explore', '/ai-matching', '/agency/ag-1/bookings'])
    rememberLoggedOutHistory(tab)
    tab.location.replace('/explore')
  })

  it('shows Guest Explore for every screen from before the logout', () => {
    for (let step = 0; step < 3; step++) {
      tab.back()
      expect(leaveLoggedOutHistory(tab)).toBe(true)
      expect(tab.url()).toBe('/explore')
    }
  })

  it('leaves Guest Explore itself alone', () => {
    expect(leaveLoggedOutHistory(tab)).toBe(false)
  })

  it('keeps a normal Back between screens opened after the logout', () => {
    tab.open('/villages'); tab.open('/village/v-1'); tab.back()
    expect(leaveLoggedOutHistory(tab)).toBe(false)
    expect(tab.url()).toBe('/villages')
  })

  it('keeps a normal Back for a screen opened in a slot that was already replaced', () => {
    tab.back(); leaveLoggedOutHistory(tab)
    tab.back(); leaveLoggedOutHistory(tab)
    tab.open('/villages'); tab.open('/village/v-1'); tab.back()
    expect(leaveLoggedOutHistory(tab)).toBe(false)
    expect(tab.url()).toBe('/villages')
  })

  it('stops after the next login', () => {
    forgetLoggedOutHistory(tab)
    tab.back()
    expect(leaveLoggedOutHistory(tab)).toBe(false)
    expect(tab.url()).toBe('/ai-matching')
  })
})

it('does nothing in a browser without the Navigation API', () => {
  const tab = { ...fakeTab(['/ai-matching']), navigation: undefined }
  rememberLoggedOutHistory(tab)
  expect(leaveLoggedOutHistory(tab)).toBe(false)
})
