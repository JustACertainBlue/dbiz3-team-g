// Grafana findings 21/12, item 2: every page change read /api/auth/account and /api/iac/chats twice (the new session object started the
// effect again), the header and the page each read /api/auth/session, and /messages polled the Chat list for users who have no Chat (403).
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sharedGet, SHARE_WINDOW_MS } from '@/lib/client/shared-get'
import { canUseChat, keepSession } from '@/lib/auth/session-view'
import { lastReadSession, readSessionContext } from '@/lib/auth/client-session'
import type { SessionContext } from '@/lib/auth/session'

const session = (changes: Partial<SessionContext> = {}): SessionContext => ({
  authenticated: true, userId: 'u1', role: 'Tour_Agency', adminType: null, agencyId: 'a1', providerId: null, assignedVillageId: null, permissions: ['P1'], dataScope: 'Own organization', ...changes,
})
let fetchMock: ReturnType<typeof vi.fn>
let answers: Array<(response: Response) => void>
beforeEach(() => { answers = []; fetchMock = vi.fn(() => new Promise<Response>(resolve => { answers.push(resolve) })); vi.stubGlobal('fetch', fetchMock) })
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe('sharedGet', () => {
  it('two callers at the same time share one request; a later caller asks again', async () => {
    const first = sharedGet('/x'), second = sharedGet('/x')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    answers[0](Response.json({ n: 1 }))
    expect(await first).toEqual({ ok: true, status: 200, body: { n: 1 } })
    expect(await second).toEqual(await first)
    const third = sharedGet('/x')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    answers[1](Response.json({ error: 'no' }, { status: 401 }))
    expect(await third).toEqual({ ok: false, status: 401, body: { error: 'no' } })
  })
  it('does not join a request that is already old (it may be from before a login), and a failure is not kept', async () => {
    vi.useFakeTimers()
    void sharedGet('/old'); vi.advanceTimersByTime(SHARE_WINDOW_MS + 1); void sharedGet('/old')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    fetchMock.mockImplementationOnce(() => Promise.reject(new Error('offline')))
    await expect(sharedGet('/fail')).rejects.toThrow('offline')
    void sharedGet('/fail')
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })
})

describe('session helpers', () => {
  it('keepSession keeps the same object while nothing changed', () => {
    const current = session()
    expect(keepSession(current, session())).toBe(current)
    const next = session({ role: 'Local_Provider' })
    expect(keepSession(current, next)).toBe(next)
    expect(keepSession(current, null)).toBeNull()
  })
  it('canUseChat: a signed-in Tour Agency or Local Provider only', () => {
    expect(canUseChat(session())).toBe(true)
    expect(canUseChat(session({ role: 'Local_Provider' }))).toBe(true)
    expect(canUseChat(session({ role: 'ADMIN' }))).toBe(false)
    expect(canUseChat(session({ authenticated: false, role: null }))).toBe(false)
    expect(canUseChat(null)).toBe(false)
  })
  it('lastReadSession is the last session the page read', async () => {
    const read = readSessionContext()
    answers[0](Response.json({ data: { session: session({ role: 'ADMIN' }) } }))
    await read
    expect(lastReadSession()?.role).toBe('ADMIN')
  })
})

describe('wiring', () => {
  const header = readFileSync('src/app/components/SessionHeader.tsx', 'utf8')
  const messages = readFileSync('src/app/messages/page.tsx', 'utf8')
  it('the header keeps the session object, shares its reads and stops polling after a 403', () => {
    expect(header).toMatch(/keepSession\(/)
    expect(header).toMatch(/readSessionContext\(\)/)
    expect(header).toMatch(/sharedGet[^\n]*'\/api\/auth\/account'/)
    expect(header).toMatch(/response\.status === 403/)
  })
  it('/messages asks for the Chat list and polls only for a user who has Chat', () => {
    expect(messages).toMatch(/lastReadSession\(\)/)
    expect(messages).toMatch(/\}, session === null \|\| canUseChat\(session\)\)/)
  })
})
