import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'
import { withApplicationStore } from '@/lib/db/application-store'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { demoSessionContextFor, sessionContextFor, type SessionContext } from '@/lib/auth/session'
import { authenticateAccount } from '@/lib/auth/product-session'
import { hashPassword } from '@/lib/auth/password'
import { accountAction } from '@/lib/auth/admin-accounts'
import { createManagedAccount, requestPasswordReset, resetPassword } from '@/lib/auth/lifecycle'
import { createBooking } from '@/lib/booking/create-booking'
import { updateBooking } from '@/lib/booking/update-booking'
import { changeBookingStatus } from '@/lib/booking/change-status'
import { confirmBookerInfo } from '@/lib/booking/booker-info'
import { expireDueHolds, EXPIRY_REASON } from '@/lib/booking/expire-holds'
import { SEED_NOW } from '@/lib/booking/clock'
import { openChat } from '@/lib/iac/chat-service'
import { encodeBookingRequest } from '@/lib/booking/request-card'

// Real concurrency on a LOCAL PostgreSQL (two or more pooled connections, true parallel transactions).
// Run: HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_egress_r3 npm run test:postgres:local
// Every scenario repeats HAB_CONCURRENCY_RUNS times (default 20) on a freshly reseeded database.
const RUNS = Number(process.env.HAB_CONCURRENCY_RUNS ?? 20)
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
const jitter = (max: number) => sleep(Math.floor(Math.random() * max))
const now = () => new Date(SEED_NOW)

const AGENCY_ID = '02e568d8-d65e-54b1-a554-b411150d1dcb'
const PROVIDER_ID = '50f2c8fc-3f94-5c6e-b3e3-a1bfb13c5374'
const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69' // max_participants 12
const HOLD = '54d7a276-90a2-5c70-be22-cb59ea95ea14' // On hold, hold_expires_at 2026-10-01 08:00 +07:00, another Provider
const PASSWORD = 'Aa1!concurrent'
const body = (startAt: string, experience = EXPERIENCE, groupSize = 12) => ({
  experience_id: experience, agency_id: AGENCY_ID, start_at: startAt, duration: 60, group_size: groupSize, agreed_price: 2000000,
  booking_conditions: { notice_period: 24, cancellation_policy: { before_hours: 24, refund_percent: 80 } },
})
const settle = async <T>(...work: Array<Promise<T>>) => {
  const results = await Promise.allSettled(work)
  return {
    ok: results.filter((r): r is PromiseFulfilledResult<Awaited<T>> => r.status === 'fulfilled').map(r => r.value),
    failed: results.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map(r => r.reason as { code?: string; message?: string; status?: number }),
  }
}

describe.skipIf(!localPgEnabled())('local PostgreSQL | concurrent writes keep their invariants', () => {
  let pg: LocalPg
  beforeAll(() => { pg = openLocalPg(10) })
  afterAll(async () => { if (pg) await pg.close() })
  const run = <T>(work: () => Promise<T>) => withApplicationStore(pg.store, work)
  const one = async (sql: string, params: unknown[] = []) => (await pg.db.query(sql, params)).rows[0]
  const count = async (sql: string, params: unknown[] = []) => Number((await one(`SELECT count(*)::int AS n FROM (${sql}) q`, params)).n)
  const liveSessions = (userId: string) => count('SELECT 1 FROM sessions WHERE user_id=$1 AND revoked_at IS NULL AND expires_at>now()', [userId])
  const providerSession = () => run(() => sessionContextFor(DEMO_IDENTITIES.provider))
  // Same as tests/setup/booking-pair-chat.ts: the seed has no chat between the demo Agency and Provider, and a Provider may
  // book only for an Agency that has chatted with it (UI v3 decision #1). One Closed chat, never the pair's Active one.
  const fresh = async () => {
    await pg.reseed()
    await pg.db.query(`INSERT INTO chat_sessions (chat_session_id,agency_id,provider_id,source,status,started_at,closed_at,closed_by)
      VALUES ('f0f0f0f0-0000-4000-8000-000000000001',$1,$2,'Explore','Closed','2026-09-01T08:00:00+07:00','2026-09-02T08:00:00+07:00','ac233721-7dd3-5466-941b-dc7d5d1b0bfa')`, [AGENCY_ID, PROVIDER_ID])
  }

  it('B1/B2: two bookings on the same time of one Provider at full capacity: exactly one succeeds, the other gets SLOT_UNAVAILABLE', async () => {
    const otherExperience = await (async () => (await fresh(), (await one('SELECT experience_id FROM experiences WHERE provider_id=$1 AND experience_id<>$2 AND archived_at IS NULL LIMIT 1', [PROVIDER_ID, EXPERIENCE]))?.experience_id as string | undefined))()
    for (let i = 0; i < RUNS; i++) {
      await fresh()
      const provider = await providerSession()
      const second = i % 2 && otherExperience ? otherExperience : EXPERIENCE // alternate: same Experience / another Experience of the Provider
      const start = '2026-10-12T09:00:00+07:00'
      const pause = i % 3 ? () => jitter(8) : undefined
      const { ok, failed } = await run(() => settle(
        createBooking(provider, body(start), { now, afterConflictCheck: pause }),
        createBooking(provider, body(start, second, second === EXPERIENCE ? 12 : 1), { now, afterConflictCheck: pause }),
      ))
      expect(ok, `run ${i}`).toHaveLength(1)
      expect(failed[0]?.code, `run ${i}: ${failed[0]?.message}`).toBe('SLOT_UNAVAILABLE')
      expect(await count("SELECT 1 FROM bookings WHERE provider_id=$1 AND start_at='2026-10-12T09:00:00+07:00' AND status IN ('On hold','Booked')", [PROVIDER_ID])).toBe(1)
      expect(await count("SELECT 1 FROM booking_status_history h JOIN bookings b USING (booking_id) WHERE b.provider_id=$1 AND b.start_at='2026-10-12T09:00:00+07:00'", [PROVIDER_ID])).toBe(1)
    }
  }, 300000)

  it('B1: bookings of two different time slots of one Provider both succeed (the lock does not over-serialize)', async () => {
    for (let i = 0; i < Math.min(RUNS, 10); i++) {
      await fresh()
      const provider = await providerSession()
      const { ok, failed } = await run(() => settle(
        createBooking(provider, body('2026-10-12T09:00:00+07:00', EXPERIENCE, 4), { now }),
        createBooking(provider, body('2026-10-12T13:00:00+07:00', EXPERIENCE, 4), { now }),
      ))
      expect(failed.map(e => e.message), `run ${i}`).toEqual([])
      expect(ok).toHaveLength(2)
    }
  }, 300000)

  // H19 (build-log Entry 168, deviation row 54, reverses the "no chat message" of row 44): the first payment report and the hold
  // expiry each write ONE 'Booking Update' card in the pair's Active chat (a new Active chat, source 'Booking', when the pair has none).
  const pairChats = (agencyId: string, providerId: string) =>
    pg.db.query('SELECT chat_session_id, source, status FROM chat_sessions WHERE agency_id=$1 AND provider_id=$2 ORDER BY chat_session_id', [agencyId, providerId]).then(r => r.rows)
  const eventCards = async (bookingId: string) => (await pg.db.query(
    "SELECT chat_session_id, sender_user_id, text FROM chat_messages WHERE booking_id=$1 AND message_kind='Booking Update' ORDER BY sent_at, message_id", [bookingId],
  )).rows.map(row => ({ chat: row.chat_session_id as string, sender: row.sender_user_id as string | null, event: JSON.parse(row.text).event as string }))

  it('H6b + H19: two simultaneous "báo đã thanh toán" presses keep On hold, keep the first press time and write exactly one "paid" card', async () => {
    for (let i = 0; i < RUNS; i++) {
      await fresh()
      await pg.db.query('UPDATE bookings SET agency_id=$1 WHERE booking_id=$2', [AGENCY_ID, HOLD]) // the demo Agency owns this hold
      const providerId = (await one('SELECT provider_id FROM bookings WHERE booking_id=$1', [HOLD])).provider_id as string
      const agency = await run(() => sessionContextFor(DEMO_IDENTITIES.agency))
      const info = { contact_name: 'Lý Gia Hân', contact_phone: '0932 000 002', note: '' }
      const messagesBefore = await count("SELECT 1 FROM chat_messages WHERE booking_id=$1", [HOLD])
      const chatsBefore = await pairChats(AGENCY_ID, providerId)
      const activeBefore = chatsBefore.filter(chat => chat.status === 'Active')
      const pressA = '2026-09-29T09:00:00+07:00', pressB = '2026-09-29T09:00:07+07:00'
      const at = (iso: string) => ({ now: () => new Date(iso) })
      const { failed } = await run(async () => {
        const work = [confirmBookerInfo(agency, HOLD, info, at(pressA)), confirmBookerInfo(agency, HOLD, { ...info, contact_phone: '0911 111 111' }, at(pressB))]
        if (i % 2) await jitter(4)
        return settle(...work)
      })
      expect(failed.map(e => e.message), `run ${i}`).toEqual([])
      const row = await one('SELECT status, paid_reported_at, contact_phone FROM bookings WHERE booking_id=$1', [HOLD])
      expect(row.status).toBe('On hold')
      // The press that committed first set paid_reported_at; the one that committed last left its phone number.
      const firstPress = row.contact_phone === '0911 111 111' ? pressA : pressB
      expect(new Date(row.paid_reported_at).getTime(), `run ${i}`).toBe(Date.parse(firstPress))
      expect(await count("SELECT 1 FROM chat_messages WHERE booking_id=$1", [HOLD]), `run ${i}`).toBe(messagesBefore + 1)
      const cards = await eventCards(HOLD)
      expect(cards.map(card => card.event), `run ${i}`).toEqual(['paid'])
      expect(cards[0].sender).toBe(DEMO_IDENTITIES.agency.userId)
      const active = (await pairChats(AGENCY_ID, providerId)).filter(chat => chat.status === 'Active')
      expect(active, `run ${i}`).toHaveLength(1)
      expect(cards[0].chat).toBe(active[0].chat_session_id)
      if (activeBefore.length) expect(active[0].chat_session_id).toBe(activeBefore[0].chat_session_id)
      else expect(active[0].source).toBe('Booking')
    }
  }, 300000)

  it('B3/B4 + H19: a hold that expires while it is being confirmed ends Cancelled exactly once, never Booked, with exactly one "expired" card', async () => {
    for (let i = 0; i < RUNS; i++) {
      await fresh()
      const owner = await one('SELECT p.user_id, p.provider_id, b.agency_id FROM bookings b JOIN provider_profiles p USING (provider_id) WHERE b.booking_id=$1', [HOLD])
      const provider = await run(() => sessionContextFor({ authenticated: true, role: 'LocalProvider', userId: owner.user_id, agencyId: null, providerId: owner.provider_id, villageId: null, adminType: null } as never))
      const at = new Date('2026-10-01T09:00:00+07:00') // an hour after hold_expires_at
      const messagesBefore = await count("SELECT 1 FROM chat_messages WHERE booking_id=$1 AND message_kind='Booking Update'", [HOLD])
      const chatsBefore = await pairChats(owner.agency_id, owner.provider_id)
      expect(chatsBefore.filter(chat => chat.status === 'Active'), 'seed: the pair of this hold already has an Active chat').toHaveLength(1)
      const { failed } = await run(async () => {
        const work: Array<Promise<unknown>> = [
          changeBookingStatus(provider, HOLD, { target_status: 'Booked' }, { now: () => at }),
          expireDueHolds(at), expireDueHolds(at),
        ]
        if (i % 2) await jitter(4)
        return settle(...work)
      })
      expect(failed.length, `run ${i}: the confirmation must be refused`).toBeGreaterThanOrEqual(1)
      expect(failed.some(error => error.code === 'BOOKING_TERMINAL' || error.code === 'INVALID_TRANSITION')).toBe(true)
      expect((await one('SELECT status FROM bookings WHERE booking_id=$1', [HOLD])).status).toBe('Cancelled')
      expect(await count("SELECT 1 FROM booking_status_history WHERE booking_id=$1 AND to_status='Cancelled' AND reason=$2", [HOLD, EXPIRY_REASON])).toBe(1)
      expect(await count("SELECT 1 FROM booking_status_history WHERE booking_id=$1 AND to_status='Booked'", [HOLD])).toBe(0)
      expect(await count("SELECT 1 FROM chat_messages WHERE booking_id=$1 AND message_kind='Booking Update'", [HOLD]), `run ${i}`).toBe(messagesBefore + 1)
      const cards = await eventCards(HOLD)
      expect(cards.map(card => card.event), `run ${i}`).toEqual(['expired']) // no 'booked' card
      expect(cards[0].sender ?? '').toBe('') // System message: no sender
      expect(await pairChats(owner.agency_id, owner.provider_id), `run ${i}: no new chat`).toEqual(chatsBefore)
      expect(cards[0].chat).toBe(chatsBefore.find(chat => chat.status === 'Active')!.chat_session_id)
    }
  }, 300000)

  // H19, not covered before C1: two booking events of one pair that has no Active chat (only a Closed one), with or without an
  // openChat of the same pair at the same time: still one Active chat, both "created" cards in it.
  it('H19 4a: two bookings (and an openChat) at once for a pair with no Active chat open exactly one Active chat', async () => {
    for (let i = 0; i < RUNS; i++) {
      await fresh()
      const provider = await providerSession()
      const agency = await run(() => sessionContextFor(DEMO_IDENTITIES.agency)) as SessionContext
      expect(await count("SELECT 1 FROM chat_sessions WHERE agency_id=$1 AND provider_id=$2 AND status='Active'", [AGENCY_ID, PROVIDER_ID])).toBe(0)
      const pause = i % 2 ? () => jitter(8) : undefined
      const withOpen = i % 4 < 2
      const { ok, failed } = await run(() => settle<unknown>(
        createBooking(provider, body('2026-10-12T09:00:00+07:00', EXPERIENCE, 4), { now, afterConflictCheck: pause }),
        createBooking(provider, body('2026-10-12T13:00:00+07:00', EXPERIENCE, 4), { now, afterConflictCheck: pause }),
        ...(withOpen ? [openChat(agency, { source: 'Explore', experienceId: EXPERIENCE }, { afterPairCheck: pause })] : []),
      ))
      expect(failed.map(e => e.message), `run ${i}`).toEqual([])
      expect(ok).toHaveLength(withOpen ? 3 : 2)
      const active = (await pairChats(AGENCY_ID, PROVIDER_ID)).filter(chat => chat.status === 'Active')
      expect(active, `run ${i}`).toHaveLength(1)
      if (!withOpen) expect(active[0].source).toBe('Booking')
      const bookingIds = (ok.filter(value => (value as { booking_id?: string }).booking_id) as Array<{ booking_id: string }>).map(value => value.booking_id)
      expect(bookingIds).toHaveLength(2)
      for (const bookingId of bookingIds) {
        const cards = await eventCards(bookingId)
        expect(cards.map(card => card.event), `run ${i}`).toEqual(['created'])
        expect(cards[0].chat).toBe(active[0].chat_session_id)
      }
    }
  }, 300000)

  // H19 C, not covered before C1: one request card, two creates at once on DIFFERENT times (so the slot check cannot hide it):
  // exactly one Booking from the request (bookings_source_request_uq is the last guard), the other REQUEST_USED.
  it('H19 4b: two bookings from one request card at once: exactly one succeeds, the other gets REQUEST_USED', async () => {
    const chatId = 'f0f0f0f0-0000-4000-8000-000000000002', requestId = 'f0f0f0f0-0000-4000-8000-0000000000aa'
    for (let i = 0; i < RUNS; i++) {
      await fresh()
      const agencyUserId = (await one('SELECT user_id FROM agency_profiles WHERE agency_id=$1', [AGENCY_ID])).user_id
      await pg.db.query(`INSERT INTO chat_sessions (chat_session_id,agency_id,provider_id,source,status,started_at) VALUES ($1,$2,$3,'Explore','Active','2026-09-03T08:00:00+07:00')`, [chatId, AGENCY_ID, PROVIDER_ID])
      const card = encodeBookingRequest({ experience_id: EXPERIENCE, experience_name: 'Trải nghiệm', date: '2026-10-12', slot_start: '09:00', slot_end: '10:00', group_size: 4, note: '' })
      await pg.db.query(`INSERT INTO chat_messages (message_id,chat_session_id,sender_user_id,text,message_kind,experience_id,sent_at) VALUES ($1,$2,$3,$4,'Quote Request',$5,'2026-09-03T01:00:00.000Z')`, [requestId, chatId, agencyUserId, card, EXPERIENCE])
      const provider = await providerSession()
      const pause = i % 2 ? () => jitter(8) : undefined
      const { ok, failed } = await run(() => settle(
        createBooking(provider, { ...body('2026-10-12T09:00:00+07:00', EXPERIENCE, 4), request_message_id: requestId }, { now, afterConflictCheck: pause }),
        createBooking(provider, { ...body('2026-10-12T13:00:00+07:00', EXPERIENCE, 4), request_message_id: requestId }, { now, afterConflictCheck: pause }),
      ))
      expect(ok, `run ${i}`).toHaveLength(1)
      expect(failed[0]?.code, `run ${i}: ${failed[0]?.message}`).toBe('REQUEST_USED')
      expect(await count('SELECT 1 FROM bookings WHERE source_request_message_id=$1', [requestId])).toBe(1)
      expect(await count("SELECT 1 FROM chat_sessions WHERE agency_id=$1 AND provider_id=$2 AND status='Active'", [AGENCY_ID, PROVIDER_ID])).toBe(1)
      expect((await eventCards(ok[0].booking_id)).map(c => [c.event, c.chat])).toEqual([['created', chatId]])
    }
  }, 300000)

  describe('B14/B15: locking an account and logging in', () => {
    const agency = DEMO_IDENTITIES.agency
    const prepare = async () => {
      await fresh()
      const email = (await one('SELECT email FROM user_accounts WHERE user_id=$1', [agency.userId])).email as string
      await pg.db.query('UPDATE user_accounts SET password_hash=$1 WHERE user_id=$2', [await hashPassword(PASSWORD), agency.userId])
      return { email, hdt: await run(() => demoSessionContextFor('hdt')) }
    }

    it('racing a lock against a login leaves no live session on the disabled account', async () => {
      for (let i = 0; i < RUNS; i++) {
        const { email, hdt } = await prepare()
        const login = run(() => authenticateAccount(email, PASSWORD))
        await sleep(40 + Math.floor(Math.random() * 120)) // lands around the password check / session insert
        const disable = run(() => accountAction(hdt, agency.userId!, 'disable', 'race'))
        const [loggedIn] = await Promise.all([login, disable])
        expect(['Disabled']).toContain((await one('SELECT account_status FROM user_accounts WHERE user_id=$1', [agency.userId])).account_status)
        expect(await liveSessions(agency.userId!), `run ${i}: login ${loggedIn.ok}`).toBe(0)
      }
    }, 300000)

    it('a lock in flight (account row FOR UPDATE) makes the login refuse and insert nothing', async () => {
      for (let i = 0; i < RUNS; i++) {
        const { email } = await prepare()
        let signal!: () => void
        const held = new Promise<void>(resolve => { signal = resolve })
        const locking = pg.db.transaction(async tx => {
          await tx.query('SELECT 1 FROM user_accounts WHERE user_id=$1 FOR UPDATE', [agency.userId])
          signal(); await sleep(350) // the login's password check (bcrypt) finishes while the row is locked
          await tx.query("UPDATE user_accounts SET account_status='Disabled' WHERE user_id=$1", [agency.userId])
        })
        await held
        const started = Date.now()
        const login = await run(() => authenticateAccount(email, PASSWORD))
        await locking
        expect(login.ok, `run ${i}`).toBe(false)
        expect(Date.now() - started).toBeGreaterThanOrEqual(200) // it waited for the lock instead of inserting
        expect(await liveSessions(agency.userId!)).toBe(0)
      }
    }, 300000)

    it('a login in flight (account row FOR SHARE, session not yet inserted) is seen by the lock, which revokes it', async () => {
      for (let i = 0; i < RUNS; i++) {
        const { hdt } = await prepare()
        let signal!: () => void
        const held = new Promise<void>(resolve => { signal = resolve })
        const loggingIn = pg.db.transaction(async tx => {
          await tx.query('SELECT 1 FROM user_accounts WHERE user_id=$1 FOR SHARE', [agency.userId])
          signal(); await sleep(250)
          await tx.query(`INSERT INTO sessions (session_id,user_id,role_context,token_hash,expires_at,revoked_at,created_at) VALUES ($1,$2,'Tour_Agency',$3,now()+interval '1 hour',NULL,now())`, [randomUUID(), agency.userId, randomUUID()])
        })
        await held
        const started = Date.now()
        await run(() => accountAction(hdt, agency.userId!, 'disable', 'after login'))
        await loggingIn
        expect(Date.now() - started, `run ${i}: the lock waited for the login`).toBeGreaterThanOrEqual(150)
        expect(await liveSessions(agency.userId!), `run ${i}`).toBe(0)
      }
    }, 300000)
  })

  describe('B10/B11/B9: account creation', () => {
    const delivery = () => undefined
    const ubnd = (email: string, village: string) => ({ name: 'UBND Thử', email, phone: '0912345678', village_name: village })

    it('two UBND accounts for the same NEW village (even spelled in different case): one succeeds, one village, one assignment', async () => {
      for (let i = 0; i < RUNS; i++) {
        await fresh()
        const hdt = await run(() => demoSessionContextFor('hdt'))
        const name = `Làng Thử Nghiệm ${i}-${randomUUID().slice(0, 6)}`
        const { ok, failed } = await run(() => settle(
          createManagedAccount(hdt, 'ubnd', ubnd(`a${i}@example.invalid`, name), delivery),
          createManagedAccount(hdt, 'ubnd', ubnd(`b${i}@example.invalid`, name.toLocaleUpperCase('vi')), delivery),
        ))
        expect(ok, `run ${i}: ${failed.map(f => f.message)}`).toHaveLength(1)
        expect(failed[0].message).toMatch(/already has an assigned UBND|Village/)
        expect(await count('SELECT 1 FROM villages WHERE lower(name)=lower($1)', [name])).toBe(1)
        expect(await count('SELECT 1 FROM ubnd_village_assignments a JOIN villages v USING (village_id) WHERE lower(v.name)=lower($1)', [name])).toBe(1)
      }
    }, 300000)

    it('two UBND accounts for an EXISTING village that has no UBND yet: exactly one assignment', async () => {
      for (let i = 0; i < RUNS; i++) {
        await fresh()
        const village = await one('SELECT v.village_id, v.name FROM villages v JOIN ubnd_village_assignments a USING (village_id) LIMIT 1')
        await pg.db.query('DELETE FROM ubnd_village_assignments WHERE village_id=$1', [village.village_id])
        const hdt = await run(() => demoSessionContextFor('hdt'))
        const { ok } = await run(() => settle(
          createManagedAccount(hdt, 'ubnd', ubnd(`c${i}@example.invalid`, village.name), delivery),
          createManagedAccount(hdt, 'ubnd', ubnd(`d${i}@example.invalid`, village.name), delivery),
        ))
        expect(ok, `run ${i}`).toHaveLength(1)
        expect(await count('SELECT 1 FROM ubnd_village_assignments WHERE village_id=$1', [village.village_id])).toBe(1)
      }
    }, 300000)

    it('two accounts with the same e-mail (different case): exactly one succeeds and the other reports "Email already exists"', async () => {
      for (let i = 0; i < RUNS; i++) {
        await fresh()
        const hdt = await run(() => demoSessionContextFor('hdt'))
        const email = `same${i}@example.invalid`
        const { ok, failed } = await run(() => settle(
          createManagedAccount(hdt, 'ubnd', ubnd(email, `Làng Một ${i}-${randomUUID().slice(0, 6)}`), delivery),
          createManagedAccount(hdt, 'ubnd', ubnd(email.toUpperCase(), `Làng Hai ${i}-${randomUUID().slice(0, 6)}`), delivery),
        ))
        expect(ok, `run ${i}`).toHaveLength(1)
        expect(failed[0].message).toBe('Email already exists')
        expect(await count('SELECT 1 FROM user_accounts WHERE lower(email)=lower($1)', [email])).toBe(1)
      }
    }, 300000)
  })

  it('B13: a password-reset token used twice at the same time works exactly once', async () => {
    for (let i = 0; i < RUNS; i++) {
      await fresh()
      const email = (await one('SELECT email FROM user_accounts WHERE user_id=$1', [DEMO_IDENTITIES.agency.userId])).email as string
      let token = ''
      await run(() => requestPasswordReset(email, message => { token = message.token }))
      expect(token).not.toBe('')
      const { ok, failed } = await run(() => settle(resetPassword(token, PASSWORD, PASSWORD), resetPassword(token, `${PASSWORD}x`, `${PASSWORD}x`)))
      expect(ok, `run ${i}`).toHaveLength(1)
      expect(failed[0].message).toBe('Invalid or expired recovery link')
      expect(await count("SELECT 1 FROM audit_logs WHERE target_id=$1 AND action='PASSWORD_RESET_COMPLETED'", [DEMO_IDENTITIES.agency.userId])).toBe(1)
    }
  }, 300000)

  it('B12: the reset-request rate limit (3 per 15 minutes) holds under parallel requests', async () => {
    await fresh()
    const email = (await one('SELECT email FROM user_accounts WHERE user_id=$1', [DEMO_IDENTITIES.agency.userId])).email as string
    const { ok, failed } = await run(() => settle(...Array.from({ length: 6 }, () => requestPasswordReset(email, () => undefined))))
    expect(ok).toHaveLength(3)
    expect(failed).toHaveLength(3)
  }, 60000)

  it('B5: two opens of one pair with no Active Chat create exactly one Active Chat', async () => {
    for (let i = 0; i < RUNS; i++) {
      await fresh()
      await pg.db.query(`UPDATE chat_sessions SET status='Closed', closed_at=now(), closed_by=(SELECT user_id FROM agency_profiles WHERE agency_id=$1) WHERE agency_id=$1 AND provider_id=$2 AND status='Active'`, [AGENCY_ID, PROVIDER_ID])
      const agency = await run(() => sessionContextFor(DEMO_IDENTITIES.agency)) as SessionContext
      const pause = () => jitter(10)
      const { ok, failed } = await run(() => settle(
        openChat(agency, { source: 'Explore', experienceId: EXPERIENCE }, { afterPairCheck: pause }),
        openChat(agency, { source: 'Explore', experienceId: EXPERIENCE }, { afterPairCheck: pause }),
      ))
      expect(failed.map(e => e.message), `run ${i}`).toEqual([])
      expect(ok[0].chat_session_id).toBe(ok[1].chat_session_id)
      expect(await count("SELECT 1 FROM chat_sessions WHERE agency_id=$1 AND provider_id=$2 AND status='Active'", [AGENCY_ID, PROVIDER_ID])).toBe(1)
    }
  }, 300000)

  // Rewrite of tests/unit/bkg-race-pause.test.ts (T007, AC-BKG-RACE) on two real database connections: an async pause
  // between the conflict check and the write; without the lock both writers pass the check during the pause.
  describe('T007 on PostgreSQL: race with an async pause', () => {
    const pause = () => sleep(30)
    it('createBooking: two creates on one interval commit exactly one', async () => {
      for (let i = 0; i < RUNS; i++) {
        await fresh()
        const provider = await providerSession()
        const bookings = await count('SELECT 1 FROM bookings'), history = await count('SELECT 1 FROM booking_status_history')
        const { ok, failed } = await run(() => settle(
          createBooking(provider, body('2026-10-12T09:00:00+07:00', EXPERIENCE, 10), { now, afterConflictCheck: pause }),
          createBooking(provider, body('2026-10-12T09:00:00+07:00', EXPERIENCE, 10), { now, afterConflictCheck: pause }),
        ))
        expect(ok, `run ${i}`).toHaveLength(1)
        expect(failed[0]).toMatchObject({ code: 'SLOT_UNAVAILABLE' })
        expect(await count('SELECT 1 FROM bookings')).toBe(bookings + 1)
        expect(await count('SELECT 1 FROM booking_status_history')).toBe(history + 1)
      }
    }, 300000)

    it('updateBooking: two moves into one free interval apply exactly one', async () => {
      for (let i = 0; i < RUNS; i++) {
        await fresh()
        const provider = await providerSession()
        const first = await run(() => createBooking(provider, body('2026-10-12T09:00:00+07:00', EXPERIENCE, 10), { now }))
        const second = await run(() => createBooking(provider, body('2026-10-12T11:00:00+07:00', EXPERIENCE, 10), { now }))
        const { ok, failed } = await run(() => settle(
          updateBooking(provider, first.booking_id, { start_at: '2026-10-12T14:00:00+07:00' }, { now, afterConflictCheck: pause }),
          updateBooking(provider, second.booking_id, { start_at: '2026-10-12T14:00:00+07:00' }, { now, afterConflictCheck: pause }),
        ))
        expect(ok, `run ${i}`).toHaveLength(1)
        expect(failed[0]).toMatchObject({ code: 'SLOT_UNAVAILABLE' })
        expect(await count("SELECT 1 FROM bookings WHERE provider_id=$1 AND start_at='2026-10-12T14:00:00+07:00'", [PROVIDER_ID])).toBe(1)
      }
    }, 300000)
  })
})
