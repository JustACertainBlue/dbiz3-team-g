import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Pool } from 'pg'
import { localPgEnabled, LOCAL_PG_URL, openLocalPg, type LocalPg } from '../helpers/local-pg'
import { createDbClient } from '@/lib/db/client'
import { AsyncPostgresStore } from '@/lib/db/async-store'
import { withApplicationStore } from '@/lib/db/application-store'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { sessionContextFor } from '@/lib/auth/session'
import { deleteExperience } from '@/lib/prf/experience-service'

// Render log 20/12: `update or delete on table "experiences" violates foreign key constraint "explore_interactions_experience_id_fkey"`.
// Run: HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_x npm run test:postgres:local (all migrations applied)
describe.skipIf(!localPgEnabled())('delete an experience an agency has viewed, on PostgreSQL as hab_app', () => {
  let pg: LocalPg, appPool: Pool, app: AsyncPostgresStore
  beforeAll(() => {
    pg = openLocalPg(4)
    appPool = new Pool({ connectionString: LOCAL_PG_URL, max: 4, options: '-c role=hab_app' })
    app = new AsyncPostgresStore(createDbClient(appPool))
  })
  afterAll(async () => { if (appPool) await appPool.end(); if (pg) await pg.close() })

  it('archives it and keeps the view, where a plain DELETE breaks the foreign key', async () => {
    await pg.reseed()
    const session = await withApplicationStore(app, () => sessionContextFor(DEMO_IDENTITIES.provider))
    // A copy of a seed experience, so that explore_interactions is its only reference.
    const id = randomUUID()
    await pg.db.query(`INSERT INTO experiences SELECT (jsonb_populate_record(e, jsonb_build_object('experience_id',$1::text,'archived_at',null))).* FROM experiences e WHERE provider_id=$2 LIMIT 1`, [id, session.providerId])
    await pg.db.query(`INSERT INTO explore_interactions SELECT (jsonb_populate_record(i, jsonb_build_object('interaction_id',$1::text,'experience_id',$2::text,'client_event_id',null))).* FROM explore_interactions i WHERE experience_id IS NOT NULL LIMIT 1`, [randomUUID(), id])
    await expect(pg.db.query('DELETE FROM experiences WHERE experience_id=$1', [id])).rejects.toMatchObject({ code: expect.stringMatching(/^(23503|23001)$/), constraint: 'explore_interactions_experience_id_fkey' })

    expect(await withApplicationStore(app, () => deleteExperience(id, session as never))).toMatchObject({ action: 'archived' })
    expect((await pg.db.query('SELECT archived_at FROM experiences WHERE experience_id=$1', [id])).rows[0].archived_at).toBeTruthy()
    expect((await pg.db.query('SELECT 1 FROM explore_interactions WHERE experience_id=$1', [id])).rows).toHaveLength(1)
  }, 60_000)
})
