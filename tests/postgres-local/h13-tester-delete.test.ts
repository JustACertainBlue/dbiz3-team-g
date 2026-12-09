import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { LOCAL_PG_URL, localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'

// H13 (Entry 163): supabase/manual/h13_tester_{survey,backup,delete,restore} and h13_title_{fix,restore} on a LOCAL throw-away PostgreSQL with synthetic rows.
// Tester Agencies: A (company name "[Tester] …") and A3 (company name plain, its USER full name "[T-x] …"); A4 matches only by e-mail and has no data.
// Real Agency A2. Pairs: (A,B) (A,B2) (A3,B) tester; (A2,B) (A2,B2) real. Only the tester rows may disappear; restore must bring back exactly the same rows.
// Run: HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_h13 npm run test:postgres:local -- h13-tester
const AGENCY_NAME = '[Tester] Công ty du lịch'
const FIX1 = 'Synthetic fixture — not a real account'
const SECRET_TEXT = 'H13-SECRET-MESSAGE-TEXT'
const MANUAL = join(process.cwd(), 'supabase', 'manual')
const PSQL_DIR = process.env.HAB_PSQL_DIR ?? '/Applications/Postgres.app/Contents/Versions/17/bin'
const TABLES = ['chat_participants', 'chat_attachments', 'chat_messages', 'chat_sessions', 'booking_status_history', 'bookings', 'quote_requests', 'stored_files'] as const
type Table = (typeof TABLES)[number]
const PK: Record<Table, string> = { chat_participants: 'chat_session_id', chat_attachments: 'attachment_id', chat_messages: 'message_id', chat_sessions: 'chat_session_id', booking_status_history: 'history_id', bookings: 'booking_id', quote_requests: 'quote_request_id', stored_files: 'file_id' }

const pgEnv = () => {
  const url = new URL(LOCAL_PG_URL!)
  return { ...process.env, PATH: `${PSQL_DIR}:${process.env.PATH}`, PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username), PGDATABASE: decodeURIComponent(url.pathname.slice(1)) }
}
const psql = (file: string, vars: Record<string, string> = {}) =>
  spawnSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', ...Object.entries(vars).flatMap(([k, v]) => ['-v', `${k}=${v}`]), '-f', join(MANUAL, file)], { env: pgEnv(), encoding: 'utf8' })
const out = (r: ReturnType<typeof psql>) => `${r.stdout}\n${r.stderr}`

describe.skipIf(!localPgEnabled())('H13 delete tester data (every workshop) + title fix', () => {
  let pg: LocalPg
  let backupDir: string
  let A = '', A2 = '', A3 = '', A4 = '', B = '', B2 = ''
  let tester: Record<Table, string[]>
  let before: Record<Table, any[]>
  let expected: Record<string, number>
  const one = async (sql: string, params: unknown[] = []) => (await pg.db.query(sql, params)).rows[0]
  const dump = async (): Promise<Record<Table, any[]>> => Object.fromEntries(await Promise.all(TABLES.map(async t =>
    [t, (await pg.db.query(`SELECT to_jsonb(t) AS j FROM public.${t} t ORDER BY to_jsonb(t)::text`)).rows.map(r => r.j)]))) as Record<Table, any[]>
  const withoutTester = (all: Record<Table, any[]>) => Object.fromEntries(TABLES.map(t => [t, all[t].filter(row => !tester[t].includes(row[PK[t]]))])) as Record<Table, any[]>
  const users = async () => (await pg.pool.query('SELECT to_jsonb(u) AS j FROM public.user_accounts u ORDER BY user_id')).rows.map(r => r.j)
  const titleOf = async (userId: string) => (await one('SELECT title FROM public.user_accounts WHERE user_id=$1', [userId])).title as string | null
  const userOfAgency = async (agencyId: string) => (await one('SELECT user_id FROM agency_profiles WHERE agency_id=$1', [agencyId])).user_id as string

  async function seedPair(agencyId: string, providerId: string, label: string, day: number) {
    const c = await pg.pool.connect()
    try {
      await c.query('BEGIN'); await c.query('SET CONSTRAINTS ALL DEFERRED')
      const au = (await c.query('SELECT user_id FROM agency_profiles WHERE agency_id=$1', [agencyId])).rows[0].user_id
      const pu = (await c.query('SELECT user_id FROM provider_profiles WHERE provider_id=$1', [providerId])).rows[0].user_id
      const exp = (await c.query('SELECT experience_id FROM experiences WHERE provider_id=$1 LIMIT 1', [providerId])).rows[0].experience_id
      const quote = randomUUID(), chatA = randomUUID(), chatC = randomUUID(), booking = randomUUID()
      const t0 = new Date('2031-03-01T08:00:00Z')
      await c.query(`INSERT INTO quote_requests(quote_request_id,agency_id,experience_id,source,created_at) VALUES($1,$2,$3,'Explore',$4)`, [quote, agencyId, exp, t0])
      await c.query(`INSERT INTO chat_sessions(chat_session_id,agency_id,provider_id,source,experience_id,quote_request_id,booking_id,status,started_at,last_message_at)
        VALUES($1,$2,$3,'Explore',$4,$5,$6,'Active',$7,$7)`, [chatA, agencyId, providerId, exp, quote, booking, t0])
      await c.query(`INSERT INTO chat_sessions(chat_session_id,agency_id,provider_id,source,status,started_at,last_message_at,closed_at,closed_by)
        VALUES($1,$2,$3,'Provider Profile','Closed',$4,$4,$5,$6)`, [chatC, agencyId, providerId, new Date('2031-02-01T08:00:00Z'), new Date('2031-02-02T08:00:00Z'), au])
      const start = new Date(`2031-04-${String(day).padStart(2, '0')}T03:00:00Z`)
      await c.query(`INSERT INTO bookings(booking_id,agency_id,provider_id,experience_id,source_chat_session_id,start_at,duration_minutes,group_size,agreed_price_total,conditions_snapshot,status,created_at,updated_at,hold_expires_at,end_at)
        VALUES($1,$2,$3,$4,$5,$6,60,1,1000,'{"notice_period_hours":24,"cancellation_policy":{"a":1}}','Booked',$7,$7,$7::timestamptz+interval '72 hours',$6::timestamptz+interval '60 minutes')`, [booking, agencyId, providerId, exp, chatA, start, t0])
      await c.query(`INSERT INTO booking_status_history(history_id,booking_id,from_status,to_status,changed_by,changed_at) VALUES($1,$3,NULL,'On hold',$2,$4),($5,$3,'On hold','Booked',$2,$4)`, [randomUUID(), pu, booking, t0, randomUUID()])
      const msgs: string[] = []
      const msg = async (chat: string, kind: string, text: string | null, sender: string | null, extra: { booking?: string; quote?: string } = {}) => {
        const id = randomUUID(); msgs.push(id)
        await c.query(`INSERT INTO chat_messages(message_id,chat_session_id,sender_user_id,text,message_kind,booking_id,quote_request_id,sent_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
          [id, chat, sender, text, kind, extra.booking ?? null, extra.quote ?? null, new Date('2031-02-01T09:00:00Z')])
        return id
      }
      const m1 = await msg(chatA, 'User Text', `${SECRET_TEXT} ${label}`, au, { quote })
      const m2 = await msg(chatA, 'Booking Update', 'Đặt chỗ chờ thanh toán: x', null, { booking })
      const mAtt = await msg(chatA, 'Attachment', null, au)
      await msg(chatC, 'User Text', 'đã đóng', pu)
      const mAtt2 = await msg(chatC, 'Attachment', null, pu)
      const files: string[] = []
      for (const [message, user] of [[mAtt, au], [mAtt2, pu]]) {
        const file = randomUUID(); files.push(file)
        await c.query(`INSERT INTO stored_files(file_id,storage_key,file_name,media_type,file_size_bytes,uploaded_by,created_at) VALUES($1,$2,'x.pdf','application/pdf',10,$3,$4)`, [file, `chat-files/${file}`, user, t0])
        await c.query(`INSERT INTO chat_attachments(attachment_id,message_id,file_id,uploaded_by,created_at) VALUES($1,$2,$3,$4,$5)`, [randomUUID(), message, file, user, t0])
      }
      for (const chat of [chatA, chatC]) for (const user of [au, pu]) await c.query(`INSERT INTO chat_participants(chat_session_id,user_id,last_read_message_id,unread_count) VALUES($1,$2,$3,1)`, [chat, user, chat === chatA ? m1 : null])
      await c.query('COMMIT')
      return { chatA, chatC, booking, quote, files, msgs, m2, au, pu }
    } catch (error) { await c.query('ROLLBACK'); throw error } finally { c.release() }
  }

  beforeAll(async () => {
    pg = openLocalPg(4)
    await pg.reseed()
    await pg.pool.query('TRUNCATE chat_attachments, chat_participants, chat_messages, chat_sessions, booking_status_history, bookings, quote_requests CASCADE')
    const agencies = (await pg.pool.query('SELECT agency_id FROM agency_profiles ORDER BY agency_id LIMIT 4')).rows
    const providers = (await pg.pool.query(`SELECT p.provider_id FROM provider_profiles p WHERE EXISTS (SELECT 1 FROM experiences e WHERE e.provider_id=p.provider_id) ORDER BY p.provider_id LIMIT 2`)).rows
    ;[A, A2, A3, A4] = agencies.map(r => r.agency_id); [B, B2] = providers.map(r => r.provider_id)
    await pg.pool.query('UPDATE agency_profiles SET company_name=$2 WHERE agency_id=$1', [A, AGENCY_NAME])
    await pg.pool.query('UPDATE agency_profiles SET company_name=$2 WHERE agency_id=$1', [A2, 'Công ty du lịch Thật'])
    await pg.pool.query('UPDATE agency_profiles SET company_name=$2 WHERE agency_id=$1', [A3, 'Công ty hai'])
    await pg.pool.query(`UPDATE user_accounts SET full_name='[T-hoang] Người thử nghiệm' WHERE user_id=$1`, [await userOfAgency(A3)])
    await pg.pool.query('UPDATE agency_profiles SET company_name=$2 WHERE agency_id=$1', [A4, 'Công ty bốn'])
    await pg.pool.query(`UPDATE user_accounts SET email='t-bon-agency@example.invalid' WHERE user_id=$1`, [await userOfAgency(A4)])
    const t = await seedPair(A, B, 'tester', 10)
    await seedPair(A, B2, 'testerOther', 11)
    await seedPair(A3, B, 'tester3', 12)
    await seedPair(A2, B, 'real', 13)
    await seedPair(A2, B2, 'realOther', 14)
    await pg.pool.query(`INSERT INTO audit_logs(audit_id,actor_user_id,action,target_type,target_id,occurred_at) VALUES($1,$2,'chat.close','chat_session',$3,now())`, [randomUUID(), t.au, t.chatC])
    before = await dump()
    const ids = async (sql: string) => (await pg.pool.query(sql, [[A, A3]])).rows.map(r => Object.values(r)[0] as string)
    const csQ = 'SELECT chat_session_id FROM chat_sessions WHERE agency_id = ANY($1)'
    tester = {
      chat_sessions: await ids(csQ),
      bookings: await ids('SELECT booking_id FROM bookings WHERE agency_id = ANY($1)'),
      quote_requests: await ids('SELECT quote_request_id FROM quote_requests WHERE agency_id = ANY($1)'),
      chat_participants: [], chat_messages: await ids(`SELECT message_id FROM chat_messages WHERE chat_session_id IN (${csQ})`),
      chat_attachments: await ids(`SELECT attachment_id FROM chat_attachments WHERE message_id IN (SELECT message_id FROM chat_messages WHERE chat_session_id IN (${csQ}))`),
      booking_status_history: await ids('SELECT history_id FROM booking_status_history WHERE booking_id IN (SELECT booking_id FROM bookings WHERE agency_id = ANY($1))'),
      stored_files: (await pg.pool.query(`SELECT file_id FROM chat_attachments WHERE message_id IN (SELECT message_id FROM chat_messages WHERE chat_session_id IN (${csQ}))`, [[A, A3]])).rows.map(r => r.file_id),
    }
    tester.chat_participants = tester.chat_sessions
    expected = { chat_participants: 12, chat_attachments: 6, chat_messages: 15, chat_sessions: 6, booking_status_history: 6, bookings: 3, quote_requests: 3, stored_files: 6 }
    backupDir = mkdtempSync(join(tmpdir(), 'h13-backup-'))
  })
  afterAll(async () => { if (backupDir) rmSync(backupDir, { recursive: true, force: true }); if (pg) await pg.close() })

  it('survey: lists the tester Agencies (name, user name and e-mail rules), not the real one; counts per workshop and per table; read only', async () => {
    const r = psql('h13_tester_survey.sql')
    expect(r.status, out(r)).toBe(0)
    expect(r.stdout).toContain(A); expect(r.stdout).toContain(A3); expect(r.stdout).toContain(A4)
    expect(r.stdout).not.toContain(A2)
    expect(r.stdout).toMatch(/tester_agencies\s*\n-+\n\s*3\b/)
    expect(r.stdout).toContain(B); expect(r.stdout).toContain(B2) // per-workshop section
    for (const [table, n] of Object.entries(expected)) expect(r.stdout).toMatch(new RegExp(`${table}\\s*\\|\\s*${n}\\b`))
    expect(r.stdout).toContain(`chat-files/${tester.stored_files[0]}`)
    expect(await dump()).toEqual(before)
  })

  it('survey: a shared file is reported and is not counted for deletion', async () => {
    await pg.pool.query('UPDATE user_accounts SET avatar_file_id=$1 WHERE user_id=$2', [tester.stored_files[0], await userOfAgency(A2)])
    const r = psql('h13_tester_survey.sql')
    await pg.pool.query('UPDATE user_accounts SET avatar_file_id=NULL WHERE avatar_file_id=$1', [tester.stored_files[0]])
    expect(r.status, out(r)).toBe(0)
    expect(r.stdout).toMatch(/stored_files\s*\|\s*5\b/); expect(r.stdout).toMatch(/shared/i)
  })

  it('delete stops when no Agency matches the tester rule', async () => {
    const saved = (await pg.pool.query('SELECT agency_id, company_name FROM agency_profiles WHERE agency_id = ANY($1)', [[A, A3, A4]])).rows
    const names = (await pg.pool.query('SELECT user_id, full_name, email FROM user_accounts WHERE user_id IN (SELECT user_id FROM agency_profiles WHERE agency_id = ANY($1))', [[A, A3, A4]])).rows
    await pg.pool.query(`UPDATE agency_profiles SET company_name='Công ty thường' WHERE agency_id = ANY($1)`, [[A, A3, A4]])
    await pg.pool.query(`UPDATE user_accounts SET full_name='Người thường', email=user_id::text||'@example.invalid' WHERE user_id = ANY($1)`, [names.map(n => n.user_id)])
    const r = psql('h13_tester_delete.sql', { apply: '1' })
    for (const s of saved) await pg.pool.query('UPDATE agency_profiles SET company_name=$2 WHERE agency_id=$1', [s.agency_id, s.company_name])
    for (const n of names) await pg.pool.query('UPDATE user_accounts SET full_name=$2, email=$3 WHERE user_id=$1', [n.user_id, n.full_name, n.email])
    expect(r.status).not.toBe(0); expect(out(r)).toMatch(/no tester Agency/)
    expect(await dump()).toEqual(before)
  })

  it('backup: refuses a folder inside the repository; otherwise prints only counts and paths', async () => {
    const bad = spawnSync('bash', [join(MANUAL, 'h13_tester_backup.sh'), join(process.cwd(), 'h13-backup-test')], { env: pgEnv(), encoding: 'utf8' })
    expect(bad.status).not.toBe(0); expect(existsSync(join(process.cwd(), 'h13-backup-test'))).toBe(false)
    const r = spawnSync('bash', [join(MANUAL, 'h13_tester_backup.sh'), backupDir], { env: pgEnv(), encoding: 'utf8' })
    expect(r.status, out(r)).toBe(0)
    expect(out(r)).not.toContain(SECRET_TEXT)
    for (const table of TABLES) { expect(out(r)).toContain(`h13_${table}.csv`); expect(readdirSync(backupDir)).toContain(`h13_${table}.csv`) }
    expect(out(r)).toMatch(/chat_messages\D+15\b/)
    expect(readdirSync(backupDir)).toContain('h13_title_backup.csv')
    expect(readFileSync(join(backupDir, 'h13_chat_messages.csv'), 'utf8')).toContain(SECRET_TEXT)
    expect(statSync(join(backupDir, 'h13_chat_messages.csv')).mode & 0o077).toBe(0)
  })

  it('delete without apply=1 reports and rolls back', async () => {
    const r = psql('h13_tester_delete.sql')
    expect(r.status, out(r)).toBe(0)
    expect(r.stdout).toMatch(/ROLLBACK/)
    expect(await dump()).toEqual(before)
  })

  it('delete stops and changes nothing when a NON-tester Agency chat points at a tester booking', async () => {
    const other = (await pg.pool.query('SELECT chat_session_id FROM chat_sessions WHERE agency_id=$1 AND provider_id=$2 AND status=$3', [A2, B, 'Active'])).rows[0].chat_session_id
    const id = randomUUID()
    await pg.pool.query(`INSERT INTO chat_messages(message_id,chat_session_id,sender_user_id,text,message_kind,booking_id,sent_at) VALUES($1,$2,$3,'stray','User Text',$4,now())`, [id, other, await userOfAgency(A2), tester.bookings[0]])
    const snapshot = await dump()
    const r = psql('h13_tester_delete.sql', { apply: '1' })
    await pg.pool.query('ALTER TABLE chat_messages DISABLE TRIGGER chat_message_immutable_trg')
    await pg.pool.query('DELETE FROM chat_messages WHERE message_id=$1', [id])
    await pg.pool.query('ALTER TABLE chat_messages ENABLE TRIGGER chat_message_immutable_trg')
    expect(r.status).not.toBe(0); expect(out(r)).toMatch(/stray/i)
    expect((await dump()).bookings).toEqual(snapshot.bookings)
  })

  it('delete stops when a notification points at a tester booking', async () => {
    await pg.pool.query(`INSERT INTO notifications(notification_id,recipient_user_id,event_type,source_type,source_id,payload,created_at) VALUES($1,$2,'Booking Status Changed','booking',$3,'{}',now())`,
      [randomUUID(), await userOfAgency(A2), tester.bookings[0]])
    const r = psql('h13_tester_delete.sql', { apply: '1' })
    await pg.pool.query('DELETE FROM notifications WHERE source_id=$1', [tester.bookings[0]])
    expect(r.status).not.toBe(0); expect(out(r)).toMatch(/notifications/)
    expect(await dump()).toEqual(before)
  })

  it('delete apply=1 removes every tester Agency row at every workshop (also messages the workshop wrote), nothing else', async () => {
    const r = psql('h13_tester_delete.sql', { apply: '1' })
    expect(r.status, out(r)).toBe(0)
    expect(r.stdout).toMatch(/COMMIT/)
    for (const [table, n] of Object.entries(expected)) expect(r.stdout).toMatch(new RegExp(`${table}\\s*\\|\\s*${n}\\s*\\|\\s*${n}\\b`))
    const after = await dump()
    expect(after).toEqual(withoutTester(before))
    expect(after.chat_sessions.length).toBe(4); expect(after.bookings.length).toBe(2) // the two real pairs
    expect((await one(`SELECT count(*)::int AS n FROM audit_logs WHERE action='chat.close'`)).n).toBe(1)
    expect((await one('SELECT count(*)::int AS n FROM agency_profiles WHERE agency_id = ANY($1)', [[A, A3, A4]])).n).toBe(3)
    expect((await one(`SELECT tgenabled FROM pg_trigger WHERE tgname='chat_message_immutable_trg'`)).tgenabled).toBe('O')
    const again = psql('h13_tester_survey.sql')
    expect(again.stdout).not.toMatch(/(chat_sessions|bookings|chat_messages|quote_requests)\s*\|\s*[1-9]/)
  })

  it('restore puts back exactly the same rows; a second restore fails and changes nothing', async () => {
    const r = psql('h13_tester_restore.sql', { dir: backupDir })
    expect(r.status, out(r)).toBe(0)
    expect(await dump()).toEqual(before)
    const twice = psql('h13_tester_restore.sql', { dir: backupDir })
    expect(twice.status).not.toBe(0)
    expect(await dump()).toEqual(before)
  })

  describe('part B: title with the fixture text', () => {
    let pu = '', au = '', admin = '', real = '', untouched: any[] = [], originalUsers: any[]
    let titleDir: string
    beforeAll(async () => {
      pu = (await one('SELECT user_id FROM provider_profiles WHERE provider_id=$1', [B])).user_id
      au = await userOfAgency(A2)
      admin = (await one(`SELECT user_id FROM user_accounts WHERE role_code='ADMIN' ORDER BY user_id LIMIT 1`)).user_id
      real = await userOfAgency(A3)
      await pg.pool.query('UPDATE user_accounts SET title=$2 WHERE user_id=$1', [pu, FIX1])
      await pg.pool.query('UPDATE user_accounts SET title=$2 WHERE user_id=$1', [au, 'SYNTHETIC FIXTURE'])
      await pg.pool.query('UPDATE user_accounts SET title=$2 WHERE user_id=$1', [admin, 'Demo, not a real account'])
      await pg.pool.query('UPDATE user_accounts SET title=$2 WHERE user_id=$1', [real, 'Đại diện đơn vị'])
      originalUsers = await users()
      untouched = originalUsers.filter(u => ![pu, au, admin].includes(u.user_id))
      titleDir = mkdtempSync(join(tmpdir(), 'h13-title-'))
    })
    afterAll(() => { if (titleDir) rmSync(titleDir, { recursive: true, force: true }) })

    it('survey prints accounts by role and the DISTINCT titles that would change', () => {
      const r = psql('h13_tester_survey.sql')
      expect(r.status, out(r)).toBe(0)
      expect(r.stdout).toMatch(/Local_Provider\s*\|\s*\(none\)\s*\|\s*Chủ xưởng\s*\|\s*1\b/)
      expect(r.stdout).toMatch(/Tour_Agency\s*\|\s*\(none\)\s*\|\s*Đại diện đơn vị\s*\|\s*1\b/)
      expect(r.stdout).toMatch(/ADMIN\s*\|\s*\S+\s*\|\s*Chuyên viên\s*\|\s*1\b/)
      expect(r.stdout).toMatch(/accounts_total\s*\n-+\n\s*3\b/)
      expect(r.stdout).toContain(FIX1); expect(r.stdout).toContain('Demo, not a real account')
    })

    it('backup writes (user_id, title) of exactly the 3 rows; dry run changes nothing', async () => {
      const r = spawnSync('bash', [join(MANUAL, 'h13_tester_backup.sh'), titleDir], { env: pgEnv(), encoding: 'utf8' })
      expect(r.status, out(r)).toBe(0)
      expect(out(r)).toMatch(/title \(part B\)\s+3 rows/)
      const csv = readFileSync(join(titleDir, 'h13_title_backup.csv'), 'utf8')
      expect(csv).toContain(FIX1); expect(csv).toContain(pu); expect(csv).not.toContain(real)
      const dry = psql('h13_title_fix.sql')
      expect(dry.status, out(dry)).toBe(0); expect(dry.stdout).toMatch(/DRY RUN: ROLLBACK/)
      expect(await users()).toEqual(originalUsers)
    })

    it('apply=1 changes only the title of those 3 rows to the role default; every other column and row is identical', async () => {
      const r = psql('h13_title_fix.sql', { apply: '1' })
      expect(r.status, out(r)).toBe(0); expect(r.stdout).toMatch(/COMMIT/)
      expect(await titleOf(pu)).toBe('Chủ xưởng'); expect(await titleOf(au)).toBe('Đại diện đơn vị'); expect(await titleOf(admin)).toBe('Chuyên viên')
      expect(await titleOf(real)).toBe('Đại diện đơn vị')
      const now = await users()
      expect(now.filter(u => ![pu, au, admin].includes(u.user_id))).toEqual(untouched)
      for (const id of [pu, au, admin]) {
        const was = originalUsers.find(u => u.user_id === id), is = now.find(u => u.user_id === id)
        expect({ ...is, title: null }).toEqual({ ...was, title: null })
      }
      const again = psql('h13_title_fix.sql', { apply: '1' })
      expect(again.status, out(again)).toBe(0) // nothing left to change: 0 planned, 0 changed
    })

    it('restore puts the old titles back; a title the user edited since is kept', async () => {
      await pg.pool.query(`UPDATE user_accounts SET title='Giám đốc' WHERE user_id=$1`, [admin])
      const r = psql('h13_title_restore.sql', { dir: titleDir })
      expect(r.status, out(r)).toBe(0)
      expect(r.stdout).toMatch(/restored\s*\|\s*skipped\s*\n-+\+-+\n\s*2\s*\|\s*1\b/)
      expect(await titleOf(pu)).toBe(FIX1); expect(await titleOf(au)).toBe('SYNTHETIC FIXTURE'); expect(await titleOf(admin)).toBe('Giám đốc')
    })
  })
})
