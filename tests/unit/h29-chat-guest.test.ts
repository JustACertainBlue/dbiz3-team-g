/**
 * H29 Việc 1 (Khánh Linh 20/12): chat buttons for a Guest and for signed-in actors that are not a Tour Agency.
 * - Guest: the chat entry leads to /login?next=<this page> and reads "Đăng nhập để nhắn xưởng" (login keeps `next`).
 * - Signed in but not an Agency (workshop, UBND, Sở): no chat entry and no "Đăng nhập…" link.
 * - Experience detail for a Guest keeps "Xem hồ sơ xưởng" and adds the login button (decision Q5).
 * - Every chat error is shown in Vietnamese from the status, never the server's English text; 401/403 go to login.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

;(globalThis as { React?: typeof React }).React = React
let account = 'guest'
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => ({ value: account }) }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), useParams: () => ({}), usePathname: () => '/', useSearchParams: () => new URLSearchParams(), redirect: () => { throw new Error('redirect') }, notFound: () => { throw new Error('notFound') } }))

import { CHAT_LOGIN_LABEL, chatErrorText, chatLoginHref, chatOpenOutcome, CHAT_OPEN_FAILURE } from '@/app/messages/chat-open'
import ExperienceEntry from '@/app/explore/experiences/[id]/page'
import ProviderPage from '@/app/explore/providers/[id]/page'
import VillagePage from '@/app/village/[villageId]/page'

const BAT_TRANG = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const BAT_TRANG_VILLAGE = '20896522-6235-5699-aeaf-f48b8150d895'
const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'
const ENGLISH = /[A-Za-z]{4,} [A-Za-z]{2,} [A-Za-z]{2,}/
const as = async (who: string, render: () => Promise<React.ReactElement>) => { account = who; return renderToStaticMarkup(await render()) }
const workshop = (who: string) => as(who, () => ProviderPage({ params: { id: BAT_TRANG }, searchParams: {} }))
const detail = (who: string, searchParams: Record<string, string> = {}) => as(who, () => ExperienceEntry({ params: { id: EXPERIENCE }, searchParams }))
const village = (who: string) => as(who, () => VillagePage({ params: { villageId: BAT_TRANG_VILLAGE }, searchParams: {} }))
const attr = (value: string) => value.replace(/&/g, '&amp;')

describe('H29 chat error helper', () => {
  it('401 / 403 send the visitor to login instead of showing the server text', () => {
    expect(chatOpenOutcome({ ok: false, status: 403, body: { error: { message: 'Only an authenticated Tour Agency can contact a Provider' } } })).toEqual({ kind: 'login' })
    expect(chatOpenOutcome({ ok: false, status: 401, body: null })).toEqual({ kind: 'login' })
  })

  it('other failures read Vietnamese from the status, never the English server message', () => {
    for (const status of [400, 404, 409, 500, 502]) {
      const outcome = chatOpenOutcome({ ok: false, status, body: { error: { message: 'Provider is not available for this request' } } })
      expect(outcome.kind).toBe('error')
      const message = (outcome as { message: string }).message
      expect(message).toBe(chatErrorText(status))
      expect(message).not.toMatch(ENGLISH)
    }
    expect(chatOpenOutcome({ networkError: true })).toEqual({ kind: 'error', message: CHAT_OPEN_FAILURE })
    expect(chatOpenOutcome({ ok: true, status: 200, body: { data: {} } })).toEqual({ kind: 'error', message: CHAT_OPEN_FAILURE })
  })

  it('the login link keeps the page and its query in next', () => {
    expect(chatLoginHref('/explore/experiences/e1?date=2027-01-05&guests=10')).toBe('/login?next=%2Fexplore%2Fexperiences%2Fe1%3Fdate%3D2027-01-05%26guests%3D10')
    expect(CHAT_LOGIN_LABEL).toBe('Đăng nhập để nhắn xưởng')
  })

  it('both chat buttons use the helper: no server message is rendered, 401/403 go to login', () => {
    for (const file of ['src/app/explore/v3/ChatButton.tsx', 'src/app/messages/ChatOpenButton.tsx']) {
      const source = readFileSync(file, 'utf8')
      expect(source).toContain('chatOpenOutcome(')
      expect(source).toContain('chatLoginHref(')
      expect(source).not.toMatch(/error\?\.message/)
    }
  })
})

describe('H29 workshop page (/explore/providers/[id])', () => {
  it('Guest: the round button goes to login with next = this page', async () => {
    const html = await workshop('guest')
    expect(html).toContain(`href="${attr(chatLoginHref(`/explore/providers/${BAT_TRANG}`))}"`)
    expect(html).toContain(`aria-label="${CHAT_LOGIN_LABEL}"`)
  })

  for (const who of ['provider', 'ubnd', 'hdt']) {
    it(`${who}: no chat entry and no login link`, async () => {
      const html = await workshop(who)
      expect(html).not.toContain('v3p-chat')
      expect(html).not.toContain(CHAT_LOGIN_LABEL)
      expect(html).not.toContain('href="/login"')
    })
  }

  it('Agency: the chat button stays', async () => {
    const html = await workshop('agency')
    expect(html).toContain('v3p-chat')
    expect(html).not.toContain(CHAT_LOGIN_LABEL)
  })
})

describe('H29 experience detail (/explore/experiences/[id])', () => {
  it('Guest keeps "Xem hồ sơ xưởng" and gets "Đăng nhập để nhắn xưởng" with next = this page and its query', async () => {
    const html = await detail('guest', { date: '2027-01-05', guests: '10' })
    expect(html).toContain('Xem hồ sơ xưởng')
    expect(html).toContain(`href="${attr(chatLoginHref(`/explore/experiences/${EXPERIENCE}?date=2027-01-05&guests=10`))}"`)
    expect(html).toContain(`>${CHAT_LOGIN_LABEL}</a>`)
  })

  for (const who of ['provider', 'ubnd', 'hdt']) {
    it(`${who}: no chat button and no login button`, async () => {
      const html = await detail(who)
      expect(html).not.toContain(CHAT_LOGIN_LABEL)
      expect(html).not.toContain('Nhắn tin cho xưởng')
    })
  }
})

describe('H29 village page (/village/[id])', () => {
  it('Guest: each workshop card links to login with next = this page', async () => {
    const html = await village('guest')
    expect(html).toContain(`href="${attr(chatLoginHref(`/village/${BAT_TRANG_VILLAGE}`))}"`)
    expect(html).toContain(`aria-label="${CHAT_LOGIN_LABEL}"`)
  })

  for (const who of ['provider', 'ubnd', 'hdt']) {
    it(`${who}: no chat entry on the workshop cards`, async () => {
      const html = await village(who)
      expect(html).not.toContain('v3v-chat')
      expect(html).not.toContain(CHAT_LOGIN_LABEL)
    })
  }
})
