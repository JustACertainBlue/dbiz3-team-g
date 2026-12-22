// An application whose OTP was never entered must not keep the email or the Tax ID (jade, 22/12): the applicant may leave the
// OTP screen, or press "Sửa email đăng ký", and register again. The first application that is verified takes both.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { resendRegistrationOtp, submitRegistration, verifyRegistration } from '@/lib/auth/registration-service'
import { demoRepository } from '@/lib/demo/json-repository'
import { withApplicationStore } from '@/lib/db/application-store'
import { localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'

const base = { full_name: 'Agency Restart', email: 'restart@mail.example.net', password: 'Secure123!', confirm_password: 'Secure123!', company_name: 'Restart Agency', company_type: 'Travel Agency', tax_id: '9999999966', location: { street: 'Street', ward: 'Ward', district: 'District', city_province: 'Hanoi' }, contact_information: { contact_person_name: 'Agency', phone_number: '0912345678' }, team_size: 2, tour_types: ['Cultural/Heritage'], registration_documents: [{}] }
const pgOn = localPgEnabled()
let pg: LocalPg | undefined
afterAll(async () => { vi.useRealTimers(); await pg?.close() })
const run = <T>(work: () => Promise<T>): Promise<T> => pg ? withApplicationStore(pg.store, work) : work()
const file = () => { const id = crypto.randomUUID(); return [{ file_id: id, storage_key: `registration-documents/${id}`, file_name: 'a.pdf', media_type: 'application/pdf', file_size_bytes: '50', width_px: '', height_px: '', uploaded_by: '', created_at: new Date().toISOString() }] }
async function submit(change: Partial<typeof base> = {}) {
  let code = ''
  const { registration_request_id: id } = await run(() => submitRegistration({ ...base, ...change }, file(), message => { code = message.otp }))
  return { id, code }
}
const verify = (it: { id: string; code: string }) => run(() => verifyRegistration(it.id, it.code))

describe.each(pgOn ? ['fixtures', 'PostgreSQL'] : ['fixtures'])('register again before the OTP was entered (%s)', kind => {
  beforeEach(async () => {
    vi.useRealTimers()
    if (kind === 'PostgreSQL') { pg ??= openLocalPg(8); await pg.reseed() } else { pg = undefined; demoRepository().reset() }
  }, 60000)

  it('the same email and Tax ID can be sent again, and the new code opens the account', async () => {
    await submit()
    expect(await verify(await submit())).toMatchObject({ otp_verified: true, account_status: 'Pending Approval' })
  }, 30000)
  it('"Sửa email đăng ký": another email with the same Tax ID', async () => {
    await submit({ email: 'typo@mail.example.net' })
    expect(await verify(await submit())).toMatchObject({ otp_verified: true })
  }, 30000)
  it('only one of two open applications becomes an account', async () => {
    const [first, second] = [await submit({ email: 'other@mail.example.net' }), await submit()]
    await verify(second)
    await expect(verify(first)).rejects.toThrow('Tax ID already registered')
  }, 30000)
  it('two open applications with one Tax ID verified at the same moment give one account', async () => {
    const [first, second] = [await submit({ email: 'other@mail.example.net' }), await submit()]
    const results = await Promise.allSettled([verify(first), verify(second)])
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
  }, 30000)
  it('a verified application still keeps its email and its Tax ID', async () => {
    await verify(await submit())
    await expect(submit({ tax_id: '9999999955' })).rejects.toThrow('Email already exists')
    await expect(submit({ email: 'other@mail.example.net' })).rejects.toThrow(/^Tax ID already registered$/)
    await expect(submit()).rejects.toThrow('Email already exists; Tax ID already registered')
  }, 30000)
  it('one email gets at most four codes in 15 minutes, over all its applications (spec-AUT FR-023)', async () => {
    const { id } = await submit()
    await submit(); await submit()
    await run(() => resendRegistrationOtp(id, () => {}))
    await expect(submit()).rejects.toMatchObject({ status: 429 })
    await expect(run(() => resendRegistrationOtp(id, () => {}))).rejects.toMatchObject({ status: 429 })
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 15 * 60_000 + 1000 })
    expect((await submit()).id).toBeTruthy()
  }, 30000)
})
