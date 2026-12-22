// Grafana findings 21/12, item 3: POST /api/explore/events read the catalog, then the session. The two reads do not depend on each other.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const order = vi.hoisted(() => [] as string[])
const slow = async <T>(name: string, work: () => Promise<T>) => { order.push(`${name}:start`); await new Promise(resolve => setTimeout(resolve, 20)); const value = await work(); order.push(`${name}:end`); return value }
vi.mock('@/lib/auth/session', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/auth/session')>()
  return { ...actual, sessionContextFromRequest: (request: Request) => slow('session', () => actual.sessionContextFromRequest(request)) }
})
vi.mock('@/lib/explore/demo-runtime', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/explore/demo-runtime')>()
  return { ...actual, demoRuntime: (source?: never) => slow('runtime', () => actual.demoRuntime(source)) }
})
import { demoRepository } from '@/lib/demo/json-repository'
import { demoRuntime } from '@/lib/explore/demo-runtime'
import { POST } from '@/app/api/explore/events/route'

const AGENCY = '02e568d8-d65e-54b1-a554-b411150d1dcb'
const post = (account: string, sessionId: string) => POST(new NextRequest('http://localhost/api/explore/events', { method: 'POST',
  headers: { cookie: `hab_demo_account=${account}; explore_session=${sessionId}`, 'content-type': 'application/json' }, body: JSON.stringify({ event_id: `e-${account}`, action_type: 'scroll' }) }))
beforeEach(() => { demoRepository().reset() })

describe('POST /api/explore/events', () => {
  it('reads the session and the catalog at the same time, and still records the event', async () => {
    const session = await (await demoRuntime()).startSession({ kind: 'agency', agencyId: AGENCY }, true)
    order.length = 0
    const response = await post('agency', session.session_id)
    expect(response.status).toBe(200)
    expect((await response.json()).logged).toBe(true)
    expect(order.slice(0, 2).sort()).toEqual(['runtime:start', 'session:start'])
  })
  it("still refuses another account's session and writes nothing", async () => {
    const session = await (await demoRuntime()).startSession({ kind: 'agency', agencyId: AGENCY }, true)
    const before = demoRepository().all('explore_interactions').length
    expect((await post('provider', session.session_id)).status).toBe(403)
    expect(demoRepository().all('explore_interactions')).toHaveLength(before)
  })
})
