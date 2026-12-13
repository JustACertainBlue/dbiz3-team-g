import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Pool } from 'pg'
import { localPgEnabled, LOCAL_PG_URL, openLocalPg, type LocalPg } from '../helpers/local-pg'
import { createDbClient } from '@/lib/db/client'
import { AsyncPostgresStore } from '@/lib/db/async-store'
import { withApplicationStore } from '@/lib/db/application-store'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { sessionContextFor } from '@/lib/auth/session'
import { createExperience, updateExperience, getExperienceById, ExperienceError } from '@/lib/prf/experience-service'
import { createBooking } from '@/lib/booking/create-booking'
import { SEED_NOW } from '@/lib/booking/clock'

// Xưởng E2 on a LOCAL PostgreSQL (migrations up to 20261203110000 applied), connected as the restricted app role hab_app:
// slot writes work with the migration, fail with a clear 503 and roll the whole create back without it, and the files in
// supabase/manual (check, undo) do what the PROD guide says.
// Run: HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_xuong_e2 npm run test:postgres:local
const PROVIDER_ID = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const AGENCY_ID = '02e568d8-d65e-54b1-a554-b411150d1dcb'
const MIGRATION = 'supabase/migrations/20261203110000_hab_experience_slots_write.sql'
const CHECK = 'supabase/manual/20261203110000_hab_experience_slots_write_check.sql'
const UNDO = 'supabase/manual/20261203110000_hab_experience_slots_write_undo.sql'
const image = (category: string, name: string) => ({ url: `https://img.test/${name}.jpg`, category, media_type: 'image/jpeg', file_size_bytes: 1_000_000, width_px: 1920, height_px: 1080 })
const input = (extra: Record<string, unknown> = {}) => ({
  name: 'Ca giờ trên PostgreSQL', description: 'Trải nghiệm kiểm thử ca giờ trên cơ sở dữ liệu thật.', category: 'Workshop/Hands-on',
  duration_minutes: 120, price_per_person: 250000, max_participants: 10, notice_period_hours: 24,
  images: [image('Activity', 'a'), image('Space', 's'), image('Product', 'p')], slots: [{ start: '09:00' }], ...extra,
}) as never

describe.skipIf(!localPgEnabled())('Xưởng E2 | experience_slots on PostgreSQL as hab_app', () => {
  let pg: LocalPg, appPool: Pool, app: AsyncPostgresStore
  beforeAll(() => {
    pg = openLocalPg(4)
    appPool = new Pool({ connectionString: LOCAL_PG_URL, max: 6, options: '-c role=hab_app' }) // every statement runs with the app role's privileges
    app = new AsyncPostgresStore(createDbClient(appPool))
  })
  afterAll(async () => { if (appPool) await appPool.end(); if (pg) await pg.close() })
  const asApp = <T>(work: () => Promise<T>) => withApplicationStore(app, work)
  const admin = (sql: string, params: unknown[] = []) => pg.db.query(sql, params)
  const script = async (file: string) => { await pg.pool.query(readFileSync(file, 'utf8')) }
  const ledger = () => admin('CREATE SCHEMA IF NOT EXISTS hab_internal').then(() => admin('CREATE TABLE IF NOT EXISTS hab_internal.migrations (name text PRIMARY KEY, sha256 text)')) // scratch database only
  const owner = () => asApp(() => sessionContextFor(DEMO_IDENTITIES.provider))
  const slotsOf = async (id: string) => (await admin('SELECT label, start_time::text AS s, end_time::text AS e, weekdays FROM experience_slots WHERE experience_id=$1 ORDER BY start_time', [id])).rows
  const checks = async () => (await pg.pool.query(readFileSync(CHECK, 'utf8'))).rows as Array<{ check: string; ok: boolean }>

  it('with the migration: the check file is all true, and create / edit / delete of slots run as hab_app in one unit of work', async () => {
    await ledger(); await script(MIGRATION); await script(MIGRATION) // twice: the file is re-runnable
    const rows = await checks()
    expect(rows.length).toBeGreaterThanOrEqual(8)
    expect(rows.filter(row => !row.ok).map(row => row.check)).toEqual([])
    await pg.reseed()
    const session = await owner()
    const created = await asApp(() => createExperience(session as never, input({ slots: [{ start: '09:00' }, { start: '14:00' }] })))
    expect(await slotsOf(created.experience_id)).toEqual([
      { label: 'Ca sáng', s: '09:00:00', e: '11:00:00', weekdays: [1] }, { label: 'Ca chiều', s: '14:00:00', e: '16:00:00', weekdays: [1] },
    ])
    await asApp(() => updateExperience(created.experience_id, session as never, { slots: [{ start: '14:00' }, { start: '15:00' }] } as never))
      .then(() => { throw new Error('15:00 overlaps 14:00–16:00 and must be refused') }, (error: ExperienceError) => expect(error.statusCode).toBe(400))
    await asApp(() => updateExperience(created.experience_id, session as never, { slots: [{ start: '14:00' }, { start: '11:30' }] } as never))
    expect((await slotsOf(created.experience_id)).map(row => row.s)).toEqual(['11:30:00', '14:00:00'])
    const detail = await asApp(() => getExperienceById(created.experience_id)) as { slots: Array<{ start: string; locked_bookings: number }> }
    expect(detail.slots.map(slot => slot.start)).toEqual(['11:30', '14:00'])
    await asApp(() => updateExperience(created.experience_id, session as never, { duration_minutes: 60 } as never))
    expect((await slotsOf(created.experience_id)).map(row => row.e)).toEqual(['12:30:00', '15:00:00'])
  })

  it('a slot with a future booking is locked on PostgreSQL too', async () => {
    await pg.reseed()
    await admin(`INSERT INTO chat_sessions (chat_session_id,agency_id,provider_id,source,status,started_at,closed_at,closed_by)
      VALUES ('f0f0f0f0-0000-4000-8000-000000000001',$1,$2,'Explore','Closed','2026-09-01T08:00:00+07:00','2026-09-02T08:00:00+07:00','ac233721-7dd3-5466-941b-dc7d5d1b0bfa')`, [AGENCY_ID, PROVIDER_ID])
    const session = await owner()
    const { experience_id } = await asApp(() => createExperience(session as never, input({ slots: [{ start: '09:00' }, { start: '13:00' }] })))
    const monday = '2026-10-12' // after SEED_NOW, a Monday
    await asApp(() => createBooking(session as never, {
      experience_id, agency_id: AGENCY_ID, start_at: `${monday}T09:00:00+07:00`, duration: 120, group_size: 5, agreed_price: 1250000,
      booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } },
    }, { now: () => new Date(SEED_NOW) }))
    const error = await asApp(() => updateExperience(experience_id, session as never, { slots: [{ start: '13:00' }] } as never, { now: () => new Date(SEED_NOW) })).then(() => null, (reason: ExperienceError) => reason)
    expect(error).toMatchObject({ statusCode: 409, message: 'Ca 09:00 đang có 1 đoàn, không đổi được' })
    expect((await slotsOf(experience_id)).map(row => row.s)).toEqual(['09:00:00', '13:00:00'])
  })

  // H22: this test sometimes went over vitest's default 5 s. Measured on 13/12 (hab_tmp_h22, machine under load): per run, reseed()
  // took 3.1–11.3 s (TRUNCATE + reload of every seed CSV, no app lock involved), createExperience 0.1–1.9 s and the parallel
  // edit + booking 0.17–1.8 s, every run one fulfilled and one rejected (no hang). The time is the 20 reseeds, not locks waiting
  // on each other, so the limit is per run (15 s each) instead of the 5 s default for the whole loop.
  const RUNS = Number(process.env.HAB_CONCURRENCY_RUNS ?? 20)
  it('edit and booking on the same slot, in parallel on real connections: never a booking at a deleted slot', async () => {
    const session = await owner()
    for (let run = 0; run < RUNS; run += 1) {
      await pg.reseed()
      await admin(`INSERT INTO chat_sessions (chat_session_id,agency_id,provider_id,source,status,started_at,closed_at,closed_by)
        VALUES ('f0f0f0f0-0000-4000-8000-000000000001',$1,$2,'Explore','Closed','2026-09-01T08:00:00+07:00','2026-09-02T08:00:00+07:00','ac233721-7dd3-5466-941b-dc7d5d1b0bfa')`, [AGENCY_ID, PROVIDER_ID])
      const { experience_id } = await asApp(() => createExperience(session as never, input({ slots: [{ start: '09:00' }, { start: '13:00' }] })))
      const clock = () => new Date(SEED_NOW)
      const results = await Promise.allSettled([
        asApp(() => updateExperience(experience_id, session as never, { slots: [{ start: '13:00' }] } as never, { now: clock })),
        asApp(() => createBooking(session as never, {
          experience_id, agency_id: AGENCY_ID, start_at: '2026-10-12T09:00:00+07:00', duration: 120, group_size: 5, agreed_price: 1250000,
          booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } },
        }, { now: clock })),
      ])
      expect(results.every(result => result.status === 'fulfilled'), `run ${run}: both succeeded`).toBe(false)
      const booked = Number((await admin("SELECT count(*)::int AS n FROM bookings WHERE experience_id=$1 AND status IN ('On hold','Booked')", [experience_id])).rows[0].n)
      const slotStays = (await slotsOf(experience_id)).some(row => row.s === '09:00:00')
      if (booked) expect(slotStays, `run ${run}: booking without its slot`).toBe(true)
    }
  }, RUNS * 15_000)

  it('without the write grant (undo): create answers 503 with a clear message and leaves no experience behind; edit answers 503 too', async () => {
    await pg.reseed()
    const session = await owner()
    const before = Number((await admin('SELECT count(*)::int AS n FROM experiences')).rows[0].n)
    await ledger(); await script(UNDO)
    const rows = await checks()
    expect(rows.filter(row => !row.ok).map(row => row.check)).toEqual(expect.arrayContaining(['hab_app can INSERT into experience_slots', 'hab_app can UPDATE experience_slots', 'hab_app can DELETE from experience_slots']))
    expect(rows.find(row => row.check.startsWith('hab_app can still SELECT'))?.ok).toBe(true) // the old application still reads
    const created = await asApp(() => createExperience(session as never, input())).then(() => null, (error: ExperienceError) => error)
    expect(created).toMatchObject({ statusCode: 503 })
    expect(created!.message).toMatch(/chưa cấp quyền/); expect(created!.message).not.toMatch(/42501|permission denied/)
    expect(Number((await admin('SELECT count(*)::int AS n FROM experiences')).rows[0].n)).toBe(before) // the whole unit of work rolled back
    expect(Number((await admin('SELECT count(*)::int AS n FROM experience_slots')).rows[0].n)).toBe(0)
    // an existing experience: reads work (old application), a slot edit is refused clearly, other edits still work
    const seeded = (await admin('SELECT experience_id FROM experiences WHERE provider_id=$1 LIMIT 1', [PROVIDER_ID])).rows[0].experience_id as string
    const edit = await asApp(() => updateExperience(seeded, session as never, { slots: [{ start: '09:00' }] } as never)).then(() => null, (error: ExperienceError) => error)
    expect(edit).toMatchObject({ statusCode: 503 })
    await asApp(() => updateExperience(seeded, session as never, { description: 'Mô tả mới vẫn lưu được khi chưa có quyền ghi ca.' } as never))
    await script(MIGRATION) // leave the scratch database migrated
  })
})
