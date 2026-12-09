import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { LOCAL_PG_URL, localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'

// H10 (Entry 156): supabase/manual/h10_tester_{survey,backup,delete,restore} on a LOCAL throw-away PostgreSQL with synthetic rows.
// Three Agency-Provider pairs: the tester pair (A,B), (A,B2) = same company other workshop, (A2,B) = other company same workshop.
// Only the tester pair may disappear; restore must bring back exactly the same rows.
// Run: HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_h10 npm run test:postgres:local -- h10-tester
const AGENCY_NAME = '[Tester] Công ty du lịch'
const PROVIDER_NAME = 'Xưởng mây tre Vĩnh Lạc'
const SECRET_TEXT = 'H10-SECRET-MESSAGE-TEXT'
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

describe.skipIf(!localPgEnabled())('H10 delete tester data', () => {
  let pg: LocalPg
  let backupDir: string
  let A = '', A2 = '', B = '', B2 = ''
  let tester: Record<Table, string[]>
  let before: Record<Table, any[]>
  let expected: Record<string, number>
  const one = async (sql: string, params: unknown[] = []) => (await pg.db.query(sql, params)).rows[0]
  const dump = async (): Promise<Record<Table, any[]>> => Object.fromEntries(await Promise.all(TABLES.map(async t =>
    [t, (await pg.db.query(`SELECT to_jsonb(t) AS j FROM public.${t} t ORDER BY to_jsonb(t)::text`)).rows.map(r => r.j)]))) as Record<Table, any[]>
  const withoutTester = (all: Record<Table, any[]>) => Object.fromEntries(TABLES.map(t => [t, all[t].filter(row => !tester[t].includes(row[PK[t]]))])) as Record<Table, any[]>

  async function seedPair(agencyId: string, providerId: string, label: string) {
    const c = await pg.pool.connect()
    try {
      await c.query('BEGIN'); await c.query('SET CONSTRAINTS ALL DEFERRED')
      const au = (await c.query('SELECT user_id FROM agency_profiles WHERE agency_id=$1', [agencyId])).rows[0].user_id
      const pu = (await c.query('SELECT user_id FROM provider_profiles WHERE provider_id=$1', [providerId])).rows[0].user_id
      const exp = (await c.query('SELECT experience_id FROM experiences WHERE provider_id=$1 LIMIT 1', [providerId])).rows[0].experience_id
      const day = label === 'tester' ? 10 : label === 'sameAgency' ? 12 : 14
      const quote = randomUUID(), chatA = randomUUID(), chatC = randomUUID(), booking = randomUUID()
      const t0 = new Date('2031-03-01T08:00:00Z')
      await c.query(`INSERT INTO quote_requests(quote_request_id,agency_id,experience_id,source,created_at) VALUES($1,$2,$3,'Explore',$4)`, [quote, agencyId, exp, t0])
      await c.query(`INSERT INTO chat_sessions(chat_session_id,agency_id,provider_id,source,experience_id,quote_request_id,booking_id,status,started_at,last_message_at)
        VALUES($1,$2,$3,'Explore',$4,$5,$6,'Active',$7,$7)`, [chatA, agencyId, providerId, exp, quote, booking, t0])
      await c.query(`INSERT INTO chat_sessions(chat_session_id,agency_id,provider_id,source,status,started_at,last_message_at,closed_at,closed_by)
        VALUES($1,$2,$3,'Provider Profile','Closed',$4,$4,$5,$6)`, [chatC, agencyId, providerId, new Date('2031-02-01T08:00:00Z'), new Date('2031-02-02T08:00:00Z'), au])
      const start = new Date(`2031-04-${day}T03:00:00Z`)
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
    const agencies = (await pg.pool.query('SELECT agency_id FROM agency_profiles ORDER BY agency_id LIMIT 2')).rows
    const providers = (await pg.pool.query(`SELECT p.provider_id FROM provider_profiles p WHERE EXISTS (SELECT 1 FROM experiences e WHERE e.provider_id=p.provider_id) ORDER BY p.provider_id LIMIT 2`)).rows
    ;[A, A2] = agencies.map(r => r.agency_id); [B, B2] = providers.map(r => r.provider_id)
    await pg.pool.query('UPDATE agency_profiles SET company_name=$2 WHERE agency_id=$1', [A, AGENCY_NAME])
    await pg.pool.query('UPDATE provider_profile_versions SET business_name=$2 WHERE provider_id=$1', [B, PROVIDER_NAME])
    const t = await seedPair(A, B, 'tester')
    await seedPair(A, B2, 'sameAgency')
    await seedPair(A2, B, 'sameWorkshop')
    await pg.pool.query(`INSERT INTO audit_logs(audit_id,actor_user_id,action,target_type,target_id,occurred_at) VALUES($1,$2,'chat.close','chat_session',$3,now())`, [randomUUID(), t.au, t.chatC])
    before = await dump()
    const ids = async (sql: string) => (await pg.pool.query(sql, [A, B])).rows.map(r => Object.values(r)[0] as string)
    tester = {
      chat_sessions: await ids('SELECT chat_session_id FROM chat_sessions WHERE agency_id=$1 AND provider_id=$2'),
      bookings: await ids('SELECT booking_id FROM bookings WHERE agency_id=$1 AND provider_id=$2'),
      quote_requests: await ids('SELECT q.quote_request_id FROM quote_requests q JOIN experiences e USING(experience_id) WHERE q.agency_id=$1 AND e.provider_id=$2'),
      chat_participants: [], chat_messages: [], chat_attachments: [], booking_status_history: [], stored_files: t.files,
    }
    tester.chat_participants = tester.chat_sessions
    tester.chat_messages = await ids('SELECT message_id FROM chat_messages WHERE chat_session_id IN (SELECT chat_session_id FROM chat_sessions WHERE agency_id=$1 AND provider_id=$2)')
    tester.chat_attachments = await ids('SELECT attachment_id FROM chat_attachments WHERE message_id IN (SELECT message_id FROM chat_messages WHERE chat_session_id IN (SELECT chat_session_id FROM chat_sessions WHERE agency_id=$1 AND provider_id=$2))')
    tester.booking_status_history = await ids('SELECT history_id FROM booking_status_history WHERE booking_id IN (SELECT booking_id FROM bookings WHERE agency_id=$1 AND provider_id=$2)')
    expected = { chat_participants: 4, chat_attachments: 2, chat_messages: 5, chat_sessions: 2, booking_status_history: 2, bookings: 1, quote_requests: 1, stored_files: 2 }
    backupDir = mkdtempSync(join(tmpdir(), 'h10-backup-'))
  })
  afterAll(async () => { if (backupDir) rmSync(backupDir, { recursive: true, force: true }); if (pg) await pg.close() })

  it('survey: read only, prints ids, e-mails, bookings and the count of every table', async () => {
    const r = psql('h10_tester_survey.sql')
    expect(r.status, out(r)).toBe(0)
    for (const [table, n] of Object.entries(expected)) expect(r.stdout).toMatch(new RegExp(`${table}\\s*\\|\\s*${n}\\b`))
    expect(r.stdout).toContain(A); expect(r.stdout).toContain(B)
    expect(r.stdout).toMatch(/@/) // agency user e-mail
    expect(r.stdout).toContain(tester.bookings[0]); expect(r.stdout).toContain('2031-04-10')
    expect(r.stdout).toContain(`chat-files/${tester.stored_files[0]}`)
    expect(await dump()).toEqual(before)
  })

  it('survey: 0 or more than 1 match stops and lists similar names', async () => {
    const zero = psql('h10_tester_survey.sql', { agency_name: 'Không có công ty này' })
    expect(zero.status).not.toBe(0)
    expect(out(zero)).toMatch(/matches 0 rows/); expect(out(zero)).toContain(AGENCY_NAME)
    const original = (await one('SELECT company_name FROM agency_profiles WHERE agency_id=$1', [A2])).company_name
    await pg.pool.query('UPDATE agency_profiles SET company_name=$2 WHERE agency_id=$1', [A2, AGENCY_NAME])
    const two = psql('h10_tester_survey.sql')
    await pg.pool.query('UPDATE agency_profiles SET company_name=$2 WHERE agency_id=$1', [A2, original])
    expect(two.status).not.toBe(0); expect(out(two)).toMatch(/matches 2 rows/)
  })

  it('survey: a shared file is reported and is not counted for deletion', async () => {
    await pg.pool.query('UPDATE user_accounts SET avatar_file_id=$1 WHERE user_id=(SELECT user_id FROM agency_profiles WHERE agency_id=$2)', [tester.stored_files[0], A2])
    const r = psql('h10_tester_survey.sql')
    await pg.pool.query('UPDATE user_accounts SET avatar_file_id=NULL WHERE avatar_file_id=$1', [tester.stored_files[0]])
    expect(r.status, out(r)).toBe(0)
    expect(r.stdout).toMatch(/stored_files\s*\|\s*1\b/); expect(r.stdout).toMatch(/shared/i)
  })

  it('backup: refuses a folder inside the repository; otherwise prints only counts and paths', async () => {
    const bad = spawnSync('bash', [join(MANUAL, 'h10_tester_backup.sh'), join(process.cwd(), 'h10-backup-test')], { env: pgEnv(), encoding: 'utf8' })
    expect(bad.status).not.toBe(0); expect(existsSync(join(process.cwd(), 'h10-backup-test'))).toBe(false)
    const r = spawnSync('bash', [join(MANUAL, 'h10_tester_backup.sh'), backupDir], { env: pgEnv(), encoding: 'utf8' })
    expect(r.status, out(r)).toBe(0)
    expect(out(r)).not.toContain(SECRET_TEXT)
    for (const table of TABLES) { expect(out(r)).toContain(`h10_${table}.csv`); expect(readdirSync(backupDir)).toContain(`h10_${table}.csv`) }
    expect(out(r)).toMatch(/chat_messages\D+5\b/)
    expect(readFileSync(join(backupDir, 'h10_chat_messages.csv'), 'utf8')).toContain(SECRET_TEXT)
    expect(statSync(join(backupDir, 'h10_chat_messages.csv')).mode & 0o077).toBe(0)
  })

  it('delete without apply=1 reports and rolls back', async () => {
    const r = psql('h10_tester_delete.sql')
    expect(r.status, out(r)).toBe(0)
    expect(r.stdout).toMatch(/ROLLBACK/)
    expect(await dump()).toEqual(before)
  })

  it('delete stops and changes nothing when another chat points at the tester booking', async () => {
    const other = (await pg.pool.query('SELECT chat_session_id FROM chat_sessions WHERE agency_id=$1 AND provider_id=$2 AND status=$3', [A, B2, 'Active'])).rows[0].chat_session_id
    const id = randomUUID()
    await pg.pool.query(`INSERT INTO chat_messages(message_id,chat_session_id,sender_user_id,text,message_kind,booking_id,sent_at) VALUES($1,$2,(SELECT user_id FROM agency_profiles WHERE agency_id=$3),'stray','User Text',$4,now())`, [id, other, A, tester.bookings[0]])
    const snapshot = await dump()
    const r = psql('h10_tester_delete.sql', { apply: '1' })
    await pg.pool.query('ALTER TABLE chat_messages DISABLE TRIGGER chat_message_immutable_trg')
    await pg.pool.query('DELETE FROM chat_messages WHERE message_id=$1', [id])
    await pg.pool.query('ALTER TABLE chat_messages ENABLE TRIGGER chat_message_immutable_trg')
    expect(r.status).not.toBe(0); expect(out(r)).toMatch(/stray/i)
    expect((await dump()).bookings).toEqual(snapshot.bookings)
  })

  it('delete apply=1 removes only the tester pair, keeps audit_logs and accounts, leaves the trigger enabled', async () => {
    const r = psql('h10_tester_delete.sql', { apply: '1' })
    expect(r.status, out(r)).toBe(0)
    expect(r.stdout).toMatch(/COMMIT/)
    for (const [table, n] of Object.entries(expected)) expect(r.stdout).toMatch(new RegExp(`${table}\\s*\\|\\s*${n}\\s*\\|\\s*${n}\\b`))
    expect(await dump()).toEqual(withoutTester(before))
    expect((await one(`SELECT count(*)::int AS n FROM audit_logs WHERE action='chat.close'`)).n).toBe(1)
    expect((await one('SELECT count(*)::int AS n FROM agency_profiles WHERE agency_id=$1', [A])).n).toBe(1)
    expect((await one(`SELECT tgenabled FROM pg_trigger WHERE tgname='chat_message_immutable_trg'`)).tgenabled).toBe('O')
    const again = psql('h10_tester_survey.sql')
    expect(again.stdout).not.toMatch(/(chat_sessions|bookings|chat_messages)\s*\|\s*[1-9]/)
  })

  it('restore puts back exactly the same rows; a second restore fails and changes nothing', async () => {
    const r = psql('h10_tester_restore.sql', { dir: backupDir })
    expect(r.status, out(r)).toBe(0)
    expect(await dump()).toEqual(before)
    const twice = psql('h10_tester_restore.sql', { dir: backupDir })
    expect(twice.status).not.toBe(0)
    expect(await dump()).toEqual(before)
  })
})
