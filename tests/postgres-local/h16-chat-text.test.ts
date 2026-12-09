import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { LOCAL_PG_URL, localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'

// H16 (Entry 165): supabase/manual/h16_chat_text_{survey,backup,fix,restore} on a LOCAL throw-away PostgreSQL with synthetic rows.
// The sample text of the two exact forms is rewritten, real messages are not touched, row counts / ids / senders / times stay, restore puts the old text back.
// Run: HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_h16 npm run test:postgres:local -- h16-chat-text
const MANUAL = join(process.cwd(), 'supabase', 'manual')
const PSQL_DIR = process.env.HAB_PSQL_DIR ?? '/Applications/Postgres.app/Contents/Versions/17/bin'
const SAMPLE = /demo|giả lập|yêu cầu mẫu|giao dịch thật|Xưởng [0-9]+/i
const REAL_TEXT = 'Chào xưởng, cho mình hỏi giá đoàn 12 người ạ.'
const REAL_REPLY = 'Xưởng nhận nhé, bạn gửi giờ giúp mình.'
const BOOKING_TEXT = (status: string) => `[DEMO] Booking ${status}; dữ liệu giả lập.`
const FORM_C = (amount: string) => `Booking Đã huỷ: [DEMO] Làm nón lá 2 · Xưởng 5, 2026-10-12 09:00–11:00, 4 pax, ${amount} VND`
const FORM_B = (name: string, n: number) => `[DEMO] Nhờ tư vấn [DEMO] ${name} 1 · Xưởng 9, đoàn ${n} khách. Yêu cầu mẫu, không phải giao dịch thật.`

const pgEnv = () => {
  const url = new URL(LOCAL_PG_URL!)
  return { ...process.env, PATH: `${PSQL_DIR}:${process.env.PATH}`, PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username), PGDATABASE: decodeURIComponent(url.pathname.slice(1)), ...(url.password ? { PGPASSWORD: decodeURIComponent(url.password) } : {}) }
}
const psql = (file: string, vars: Record<string, string> = {}) =>
  spawnSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', ...Object.entries(vars).flatMap(([k, v]) => ['-v', `${k}=${v}`]), '-f', join(MANUAL, file)], { env: pgEnv(), encoding: 'utf8', cwd: process.cwd() })
const out = (r: ReturnType<typeof psql>) => `${r.stdout}\n${r.stderr}`

describe.skipIf(!localPgEnabled())('H16 rewrite the sample chat text', () => {
  let pg: LocalPg
  let backupDir: string
  let exp = '', exp2 = '', expName = '', exp2Name = '', booking = '', chat = '', au = '', pu = ''
  const ids: Record<string, string> = {}
  const one = async (sql: string, params: unknown[] = []) => (await pg.pool.query(sql, params)).rows[0]
  const dump = async () => ({
    messages: (await pg.pool.query('SELECT to_jsonb(t) AS j FROM public.chat_messages t ORDER BY message_id')).rows.map(r => r.j),
    history: (await pg.pool.query('SELECT to_jsonb(t) AS j FROM public.booking_status_history t ORDER BY history_id')).rows.map(r => r.j),
  })
  const text = async (id: string) => (await one('SELECT text FROM public.chat_messages WHERE message_id=$1', [id])).text as string
  const insertMessage = async (key: string, kind: string, body: string | null, sender: string | null, extra: { exp?: string | null; booking?: string | null } = {}, minute = 0) => {
    ids[key] = randomUUID()
    await pg.pool.query(`INSERT INTO chat_messages(message_id,chat_session_id,sender_user_id,text,message_kind,experience_id,booking_id,sent_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
      [ids[key], chat, sender, body, kind, extra.exp ?? null, extra.booking ?? null, new Date(Date.UTC(2031, 1, 1, 9, minute))])
  }

  beforeAll(async () => {
    pg = openLocalPg(4)
    await pg.reseed()
    await pg.pool.query('TRUNCATE chat_attachments, chat_participants, chat_messages, chat_sessions, booking_status_history, bookings, quote_requests CASCADE')
    const agency = (await one('SELECT agency_id, user_id FROM agency_profiles ORDER BY agency_id LIMIT 1'))
    const exps = (await pg.pool.query('SELECT experience_id, name, provider_id FROM experiences ORDER BY experience_id LIMIT 2')).rows
    const provider = (await one('SELECT provider_id, user_id FROM provider_profiles WHERE provider_id=$1', [exps[0].provider_id]))
    au = agency.user_id; pu = provider.user_id
    ;[exp, exp2] = exps.map(r => r.experience_id); [expName, exp2Name] = exps.map(r => r.name)
    chat = randomUUID(); booking = randomUUID()
    const c = await pg.pool.connect()
    try {
      await c.query('BEGIN'); await c.query('SET CONSTRAINTS ALL DEFERRED')
      const t0 = new Date('2031-02-01T08:00:00Z')
      await c.query(`INSERT INTO chat_sessions(chat_session_id,agency_id,provider_id,source,experience_id,booking_id,status,started_at,last_message_at) VALUES($1,$2,$3,'Explore',$4,$5,'Active',$6,$6)`, [chat, agency.agency_id, provider.provider_id, exp, booking, t0])
      await c.query(`INSERT INTO bookings(booking_id,agency_id,provider_id,experience_id,source_chat_session_id,start_at,duration_minutes,group_size,agreed_price_total,conditions_snapshot,status,created_at,updated_at,hold_expires_at,end_at)
        VALUES($1,$2,$3,$4,$5,'2031-04-25T03:00:00Z',60,1,1000,'{"notice_period_hours":24,"cancellation_policy":{"a":1}}','Booked',$6,$6,$6::timestamptz+interval '72 hours','2031-04-25T04:00:00Z')`, [booking, agency.agency_id, provider.provider_id, exp, chat, t0])
      await c.query(`INSERT INTO booking_status_history(history_id,booking_id,from_status,to_status,changed_by,changed_at,reason) VALUES
        ($1,$5,NULL,'On hold',$2,$3,'[DEMO] Giữ chỗ giả lập'),($4,$5,'On hold','Booked',$2,$3,'[DEMO] Xác nhận mẫu')`, [randomUUID(), pu, t0, randomUUID(), booking])
      await c.query(`INSERT INTO booking_status_history(history_id,booking_id,from_status,to_status,changed_by,changed_at,reason) VALUES($1,$2,'Booked','Cancelled',$3,$4,'Khách đổi lịch')`, [randomUUID(), booking, au, t0])
      await c.query(`INSERT INTO booking_status_history(history_id,booking_id,from_status,to_status,changed_by,changed_at,reason) VALUES
        ($1,$3,'Booked','Completed',$4,$5,'hab-demo-3-4-v1: simulated completed'),($2,$3,'On hold','Cancelled',$4,$5,'[DEMO] Đoàn đổi kế hoạch; tình huống hủy giả lập')`, [randomUUID(), randomUUID(), booking, au, t0])
      await c.query('COMMIT')
    } catch (error) { await c.query('ROLLBACK'); throw error } finally { c.release() }
    let minute = 0
    for (const status of ['On hold', 'Booked', 'Completed', 'Cancelled']) await insertMessage(`a-${status}`, 'Booking Update', BOOKING_TEXT(status), null, { booking }, minute++)
    await insertMessage('b-date-1', 'Quote Request', FORM_B(expName, 10), au, { exp, booking }, minute++)
    await insertMessage('b-date-2', 'User Text', FORM_B(expName, 6), au, { exp, booking }, minute++)
    await insertMessage('b-nodate-1', 'Quote Request', FORM_B(exp2Name, 8), au, { exp: exp2 }, minute++)
    await insertMessage('b-nodate-2', 'User Text', FORM_B(exp2Name, 15), au, { exp: exp2 }, minute++)
    await insertMessage('b-nodate-3', 'User Text', FORM_B(exp2Name, 20), au, { exp: exp2 }, minute++)
    await insertMessage('b-nodate-4', 'Quote Request', FORM_B(exp2Name, 4), au, { exp: exp2 }, minute++)
    // no experience anywhere on the message: the chat context supplies one; for the fallback case a second chat without context follows below
    await insertMessage('c-3groups', 'Booking Update', FORM_C('1,200,000'), null, { booking }, minute++)
    await insertMessage('c-2groups', 'Booking Update', FORM_C('450,000'), null, { booking }, minute++)
    await insertMessage('real-agency', 'User Text', REAL_TEXT, au, {}, minute++)
    await insertMessage('real-provider', 'User Text', REAL_REPLY, pu, {}, minute++)
    await insertMessage('attachment', 'Attachment', null, au, {}, minute++)
  })

  afterAll(async () => { if (backupDir) rmSync(backupDir, { recursive: true, force: true }); await pg?.close() })

  it('survey is read-only, counts the exact forms and prints before/after examples', async () => {
    const before = await dump()
    const r = psql('h16_chat_text_survey.sql')
    expect(r.status, out(r)).toBe(0)
    expect(r.stdout).toMatch(/form_a[^\n]*\n[-+\s]*\n\s*4\s*\|\s*6\s*\|\s*2\s*\|\s*0\s*\|/)
    expect(r.stdout).toContain('Đặt chỗ chuyển sang Chờ thanh toán.')
    expect(r.stdout).toContain('Đặt chỗ được giữ chờ thanh toán.')
    expect(await dump()).toEqual(before)
  })

  it('the survey prints a stray row and the fix stops on it, changing nothing', async () => {
    await insertMessage('stray', 'User Text', 'Yêu cầu mẫu từ nơi khác', au, {}, 30)
    const before = await dump()
    expect(out(psql('h16_chat_text_survey.sql'))).toMatch(/Yêu cầu mẫu từ nơi khác/)
    const r = psql('h16_chat_text_fix.sql', { apply: '1' })
    expect(r.status).not.toBe(0)
    expect(out(r)).toMatch(/match neither exact form/)
    expect(await dump()).toEqual(before)
    await pg.pool.query('ALTER TABLE chat_messages DISABLE TRIGGER chat_message_immutable_trg')
    await pg.pool.query('DELETE FROM chat_messages WHERE message_id=$1', [ids.stray])
    await pg.pool.query('ALTER TABLE chat_messages ENABLE TRIGGER chat_message_immutable_trg')
  })

  it('stops when a form-b message was not sent by a Tour_Agency user', async () => {
    await insertMessage('b-provider', 'User Text', FORM_B(expName, 3), pu, { exp }, 31)
    const before = await dump()
    const r = psql('h16_chat_text_fix.sql', { apply: '1' })
    expect(r.status).not.toBe(0)
    expect(out(r)).toMatch(/not sent by a Tour_Agency/)
    expect(await dump()).toEqual(before)
    await pg.pool.query('ALTER TABLE chat_messages DISABLE TRIGGER chat_message_immutable_trg')
    await pg.pool.query('DELETE FROM chat_messages WHERE message_id=$1', [ids['b-provider']])
    await pg.pool.query('ALTER TABLE chat_messages ENABLE TRIGGER chat_message_immutable_trg')
  })

  it('dry run (default) really updates, checks, then rolls back: nothing changes', async () => {
    const before = await dump()
    const r = psql('h16_chat_text_fix.sql', { expect_msgs: '12', expect_reasons: '4' })
    expect(r.status, out(r)).toBe(0)
    expect(r.stdout).toMatch(/chat_messages\s*\|\s*12\s*\|\s*12/)
    expect(r.stdout).toContain('DRY RUN: ROLLBACK')
    expect(await dump()).toEqual(before)
  })

  it('refuses when the expected count differs', async () => {
    const r = psql('h16_chat_text_fix.sql', { expect_msgs: '283' })
    expect(r.status).not.toBe(0)
    expect(out(r)).toMatch(/12 message\(s\) to change, expected 283/)
  })

  it('apply: sample text rewritten, real messages untouched, ids / senders / times / counts unchanged, trigger back on; restore returns the old text', async () => {
    const before = await dump()
    backupDir = mkdtempSync(join(tmpdir(), 'h16-backup-'))
    rmSync(backupDir, { recursive: true })
    const bk = spawnSync('bash', [join(MANUAL, 'h16_chat_text_backup.sh'), backupDir], { env: pgEnv(), encoding: 'utf8' })
    expect(bk.status, out(bk as never)).toBe(0)
    expect(bk.stdout).toMatch(/chat_messages\s+12 rows/)
    expect(bk.stdout).toMatch(/booking_status_history\s+4 rows/)
    expect(statSync(backupDir).mode & 0o077).toBe(0)
    expect(readdirSync(backupDir).sort()).toEqual(['h16_booking_status_history.csv', 'h16_chat_messages.csv'])

    const r = psql('h16_chat_text_fix.sql', { apply: '1', expect_msgs: '12', expect_reasons: '4' })
    expect(r.status, out(r)).toBe(0)
    expect(r.stdout).toContain('apply=1: COMMIT')
    const after = await dump()

    expect(after.messages).toHaveLength(before.messages.length)
    expect(after.history).toHaveLength(before.history.length)
    const strip = (row: any) => { const { text, reason, ...rest } = row; return rest }
    expect(after.messages.map(strip)).toEqual(before.messages.map(strip))
    expect(after.history.map(strip)).toEqual(before.history.map(strip))

    // real messages, the attachment and the real reason are byte-identical
    for (const key of ['real-agency', 'real-provider', 'attachment']) expect(await text(ids[key])).toBe(key === 'real-agency' ? REAL_TEXT : key === 'real-provider' ? REAL_REPLY : null)
    expect(after.history.map(row => row.reason)).toContain('Khách đổi lịch')

    // form a
    expect(await text(ids['a-On hold'])).toBe('Đặt chỗ chuyển sang Chờ thanh toán.')
    expect(await text(ids['a-Booked'])).toBe('Đặt chỗ chuyển sang Đã thanh toán.')
    expect(await text(ids['a-Completed'])).toBe('Đặt chỗ chuyển sang Hoàn thành.')
    expect(await text(ids['a-Cancelled'])).toBe('Đặt chỗ chuyển sang Đã huỷ.')
    // form c: a cancelled booking line (2 or 3 thousands groups in the amount)
    expect(await text(ids['c-3groups'])).toBe('Đặt chỗ chuyển sang Đã huỷ.')
    expect(await text(ids['c-2groups'])).toBe('Đặt chỗ chuyển sang Đã huỷ.')
    // form b: real experience name, group size from the text, date only when the booking is known, no sample words
    const withDate = [await text(ids['b-date-1']), await text(ids['b-date-2'])]
    expect(withDate[0]).toContain(`"${expName}"`); expect(withDate[0]).toContain('10')
    expect(withDate[1]).toContain('6')
    // templates 0, 2 and 4 carry the date, 1 and 3 have no date slot; the pick is a function of message_id
    for (const key of ['b-date-1', 'b-date-2']) {
      const pick = (await one('SELECT ((hashtextextended($1::text, 0) % 5) + 5) % 5 AS pick', [ids[key]])).pick as number
      if (pick % 2 === 0) expect(await text(ids[key])).toContain('25/04')
    }
    const noDate = await Promise.all(['b-nodate-1', 'b-nodate-2', 'b-nodate-3', 'b-nodate-4'].map(key => text(ids[key])))
    for (const t of noDate) { expect(t).toContain(`"${exp2Name}"`); expect(t).not.toMatch(/\d{2}\/\d{2}/) }
    expect(noDate[0]).toContain('8'); expect(noDate[1]).toContain('15'); expect(noDate[2]).toContain('20'); expect(noDate[3]).toContain('4')
    for (const row of after.messages) {
      expect(row.text ?? '').not.toMatch(SAMPLE)
      expect(row.text ?? '').not.toMatch(/đoàn bên mình \d/) // the template reads "đoàn bên mình có N khách"
    }
    const reasons = (await pg.pool.query('SELECT to_status, reason FROM booking_status_history ORDER BY history_id')).rows
    for (const row of reasons) expect(row.reason).not.toMatch(SAMPLE)
    expect(reasons.map(x => x.reason)).toContain('Khách đổi lịch')
    expect(reasons.map(x => x.reason)).toContain('Xưởng xác nhận đã nhận thanh toán.')
    expect(reasons.map(x => x.reason)).toContain('Đoàn đã hoàn thành trải nghiệm.')
    expect(reasons.map(x => x.reason)).toContain('Công ty lữ hành đổi kế hoạch.')
    expect(reasons.map(x => x.reason)).toContain('Đặt chỗ được giữ chờ thanh toán.')
    // the immutability trigger is enabled again
    expect((await one(`SELECT tgenabled FROM pg_trigger WHERE tgrelid='public.chat_messages'::regclass AND tgname='chat_message_immutable_trg'`)).tgenabled).toBe('O')
    await expect(pg.pool.query(`UPDATE chat_messages SET text='x' WHERE message_id=$1`, [ids['real-agency']])).rejects.toThrow(/immutable/)

    // second run changes nothing
    const again = psql('h16_chat_text_fix.sql', { apply: '1' })
    expect(again.status, out(again)).toBe(0)
    expect(await dump()).toEqual(after)

    // restore returns exactly the old rows
    const back = psql('h16_chat_text_restore.sql', { dir: backupDir })
    expect(back.status, out(back)).toBe(0)
    expect(await dump()).toEqual(before)
    // and a second restore refuses (rows no longer hold the new text)
    const second = psql('h16_chat_text_restore.sql', { dir: backupDir })
    expect(second.status).not.toBe(0)
    expect(existsSync(backupDir)).toBe(true)
  })

  it('same message_id always gets the same sentence (deterministic), five templates in use over many ids', async () => {
    const r = await pg.pool.query(`SELECT ((hashtextextended(g::text, 0) % 5) + 5) % 5 AS pick FROM (SELECT gen_random_uuid() g FROM generate_series(1, 200)) s`)
    expect(new Set(r.rows.map(x => x.pick)).size).toBe(5)
    expect(readFileSync(join(MANUAL, 'h16_chat_text_sets.sql'), 'utf8')).toContain('hashtextextended(m.message_id::text, 0)')
    const sets = readFileSync(join(MANUAL, 'h16_chat_text_sets.sql'), 'utf8')
    expect(sets.match(/đoàn bên mình có %s khách/g)).toHaveLength(2) // both variants (with and without a date)
    expect(sets).not.toMatch(/đoàn bên mình %s/)
  })
})
