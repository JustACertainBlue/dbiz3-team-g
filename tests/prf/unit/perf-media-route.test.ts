// Grafana findings 21/12, item 1: GET /api/prf/media/[fileId] had the highest total server time. Caching (ETag, 304, immutable) exists
// since step 2A; what was left is the session lookup (several queries) made for every public image, and an ETag that a proxy made weak.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const sessionReads = vi.hoisted(() => ({ count: 0 }))
vi.mock('@/lib/auth/session', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/auth/session')>()
  return { ...actual, sessionContextFromRequest: (request: Request) => { sessionReads.count++; return actual.sessionContextFromRequest(request) } }
})
const storageReads = vi.hoisted(() => ({ count: 0 }))
vi.mock('@/lib/storage/object-store', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/storage/object-store')>(),
  readObjectStream: vi.fn(async () => { storageReads.count++; return { body: new Blob([new Uint8Array([1, 2, 3])]).stream(), size: 3 } }),
}))

import { GET } from '@/app/api/prf/media/[fileId]/route'
import { demoRepository } from '@/lib/demo/json-repository'
import { demoCookie, guestSession, providerSession, SEED_IDS } from '../helpers/mockSession'

const repo = demoRepository()
const call = (id: string, query = '', headers: Record<string, string> = {}) =>
  GET(new Request(`http://localhost/api/prf/media/${id}${query}`, { headers }), { params: { fileId: id } })
function publicImage() {
  const provider = repo.find('provider_profiles', row => row.provider_id === SEED_IDS.provider1Verified)!
  const link = repo.all('provider_version_media').find(row => row.provider_id === provider.provider_id && row.version_no === provider.published_version_no)!
  return repo.find('stored_files', row => row.file_id === link.file_id)!
}
beforeEach(() => {
  repo.reset(); sessionReads.count = 0; storageReads.count = 0
  for (const file of repo.all('stored_files')) repo.update('stored_files', row => row.file_id === file.file_id, { storage_key: `prf-media/${file.file_id}` })
})

describe('GET /api/prf/media: a public image costs one facts query', () => {
  it('reads no session for a public image', async () => {
    expect((await call(publicImage().file_id, '?w=400', { Cookie: demoCookie(providerSession()) })).status).toBe(200)
    expect(sessionReads.count).toBe(0)
  })
  it('still reads the session for a private one: the owner sees it, a Guest does not', async () => {
    const file = publicImage()
    repo.update('provider_profiles', row => row.provider_id === SEED_IDS.provider1Verified, { verification_status: 'Pending' })
    const owner = await call(file.file_id, '', { Cookie: demoCookie(providerSession()) })
    expect(owner.status).toBe(200)
    expect(owner.headers.get('Cache-Control')).toBe('private, no-store')
    expect((await call(file.file_id, '', { Cookie: demoCookie(guestSession()) })).status).toBe(403)
    expect(sessionReads.count).toBe(2)
  })
  it('answers 304 without a storage read for a weak ETag, a list of ETags and *', async () => {
    const file = publicImage()
    const etag = (await call(file.file_id)).headers.get('ETag')!
    storageReads.count = 0
    for (const value of [etag, `W/${etag}`, `"other", W/${etag}`, '*']) expect((await call(file.file_id, '', { 'If-None-Match': value })).status, value).toBe(304)
    expect(storageReads.count).toBe(0)
    expect((await call(file.file_id, '', { 'If-None-Match': '"other"' })).status).toBe(200)
  })
})
