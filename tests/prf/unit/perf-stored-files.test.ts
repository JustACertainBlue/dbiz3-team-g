// Grafana findings 21/12, item 1: stored_files was read whole, once per image, by the workshop profile. It is read by file id now.
import { describe, expect, it } from 'vitest'
import { withApplicationStore, demoRepository as store, type ApplicationStore } from '@/lib/db/application-store'
import { demoRepository } from '@/lib/demo/json-repository'
import { GET } from '@/app/api/prf/provider/[providerId]/route'
import { demoCookie, providerSession } from '../helpers/mockSession'

describe('GET /api/prf/provider/[providerId]', () => {
  it('returns the images and the certificate without reading the whole stored_files table', async () => {
    demoRepository().reset()
    const whole: string[] = [], inner = store(), id = providerSession().providerId!
    const counting = new Proxy(inner, { get(target, key) {
      const value = Reflect.get(target, key)
      if (typeof value !== 'function') return value
      return (...args: unknown[]) => { if (['all', 'find', 'project'].includes(String(key))) whole.push(String(args[0])); return value.apply(target, args) }
    } }) as ApplicationStore
    const response = await withApplicationStore(counting, () => GET(new Request(`http://localhost/api/prf/provider/${id}`, { headers: { cookie: demoCookie(providerSession()) } }), { params: { providerId: id } }))
    const body = await response.json()
    expect(response.status).toBe(200)
    expect(body.public_images.length).toBeGreaterThan(0)
    expect(body.public_images).toHaveLength(body.profile_images.length)
    expect(whole).not.toContain('stored_files')
  })
})
