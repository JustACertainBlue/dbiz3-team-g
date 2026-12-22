// Grafana findings 21/12, item 4: /api/prf/experience/[experienceId] answered 500 for input the client got wrong. Bad input is a 400
// with a message, a row that is gone is a 404, and a real server failure stays a 500 (with a JSON body, never the raw error).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { withApplicationStore, demoRepository as store, type ApplicationStore } from '@/lib/db/application-store'
import { demoRepository } from '@/lib/demo/json-repository'
import { GET, PATCH } from '@/app/api/prf/experience/[experienceId]/route'
import { demoCookie, providerSession } from '../helpers/mockSession'

const owned = () => demoRepository().all('experiences').find(row => row.provider_id === providerSession().providerId)!
const request = (method: string, id: string, body?: string) => new Request(`http://localhost/api/prf/experience/${id}`, { method, headers: { cookie: demoCookie(providerSession()), 'Content-Type': 'application/json' }, body })
const patch = async (body: string) => { const id = owned().experience_id; const response = await PATCH(request('PATCH', id, body), { params: { experienceId: id } }); return { status: response.status, body: await response.json() } }
beforeEach(() => { demoRepository().reset(); vi.spyOn(console, 'error').mockImplementation(() => {}) })

describe('PATCH: input the database would refuse is a 400', () => {
  it.each([['not JSON', '{'], ['no body', ''], ['null', 'null'], ['a list', '[]'], ['text', '"x"']])('%s', async (_name, body) => {
    const before = { ...owned() }
    const result = await patch(body)
    expect(result.status).toBe(400)
    expect(result.body.error).toEqual(expect.any(String))
    expect(owned()).toEqual(before)
  })
  it.each([
    { price_per_person: 0 }, { price_per_person: -1 }, { price_per_person: 1e17 }, { price_per_person: null }, { price_per_person: 'abc' },
    { duration_minutes: 0 }, { duration_minutes: 1.5 }, { duration_minutes: 3e9 }, { max_participants: 0 }, { max_participants: null },
    { notice_period_hours: -1 }, { notice_period_hours: null }, { name: 'x'.repeat(256) }, { name: null }, { description: 5 }, { experience_location_address: null }, { images: {} },
  ])('%j', async input => {
    const before = { ...owned() }
    const result = await patch(JSON.stringify(input))
    expect(result.status).toBe(400)
    expect(result.body.error).toEqual(expect.any(String))
    expect(owned()).toEqual(before)
  })
  it('valid values are still saved, notice 0 included', async () => {
    expect((await patch(JSON.stringify({ price_per_person: 250000, notice_period_hours: 0, max_participants: 12 }))).status).toBe(200)
    expect(owned()).toMatchObject({ price_per_person: '250000', notice_period_hours: '0', max_participants: '12' })
  })
})

describe('GET', () => {
  const failing = (fail: (table: string, call: number) => boolean, result: () => never[]) => {
    const inner = store(); let calls = 0
    return new Proxy(inner, { get(target, key) {
      if (key === 'where') return async (table: string, criteria: never) => fail(table, table === 'experiences' ? ++calls : 0) ? result() : target.where(table, criteria)
      const value = Reflect.get(target, key); return typeof value === 'function' ? value.bind(target) : value
    } }) as ApplicationStore
  }
  it('404 when the row disappears between the ownership check and the read', async () => {
    const id = owned().experience_id
    const response = await withApplicationStore(failing((table, call) => table === 'experiences' && call === 2, () => []), () => GET(request('GET', id), { params: { experienceId: id } }))
    expect(response.status).toBe(404)
  })
  it('a real failure stays a 500, with a JSON body that does not show the raw error', async () => {
    const id = owned().experience_id
    const response = await withApplicationStore(failing(table => table === 'profile_media', () => { throw new Error('connection to db.internal lost') }), () => GET(request('GET', id), { params: { experienceId: id } }))
    expect(response.status).toBe(500)
    expect(await response.text()).not.toContain('db.internal')
  })
})
