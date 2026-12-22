// On the PostgreSQL client (fake connection): the email goes out after the writes and before COMMIT; a failed send ends in ROLLBACK.
import { describe, expect, it } from 'vitest'
import type { Pool } from 'pg'
import { AsyncPostgresStore } from '@/lib/db/async-store'
import { createDbClient } from '@/lib/db/client'
import { withApplicationStore, type ApplicationStore } from '@/lib/db/application-store'
import { withDelivery } from '@/lib/email/deferred'

function setup() {
  const events: string[] = []
  let connections = 0
  const connection = { query: async (sql: string) => { events.push(sql); return { rows: [], rowCount: 0 } }, release: () => { events.push('release') } }
  const client = createDbClient({ connect: async () => { connections++; return connection }, query: connection.query } as unknown as Pool)
  const store = new AsyncPostgresStore(client) as unknown as ApplicationStore
  const run = (send: () => Promise<void>) => withApplicationStore(store, () => withDelivery<string, string>(() => send, async hand => {
    await client.transaction(async tx => { await tx.query('WRITE'); hand('message') })
    return 'saved'
  }))
  return { events, run, connections: () => connections }
}

describe('email inside the unit of work', () => {
  it('sends after the writes and before the commit, on one connection', async () => {
    const { events, run, connections } = setup()
    await expect(run(async () => { events.push('SEND') })).resolves.toBe('saved')
    expect(events.filter(event => ['BEGIN', 'WRITE', 'SEND', 'COMMIT', 'ROLLBACK', 'release'].includes(event))).toEqual(['BEGIN', 'WRITE', 'SEND', 'COMMIT', 'release'])
    expect(connections()).toBe(1)
  })
  it('rolls the writes back when the send fails', async () => {
    const { events, run } = setup()
    await expect(run(async () => { throw new Error('send failed') })).rejects.toThrow('send failed')
    expect(events).toContain('WRITE'); expect(events).toContain('ROLLBACK'); expect(events).not.toContain('COMMIT')
  })
})
