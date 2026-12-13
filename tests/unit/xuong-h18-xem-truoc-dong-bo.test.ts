/**
 * Xưởng H18 (decision of Khánh Linh, 10/12). Written before the change.
 * A. A workshop page shows only workshop images, an experience page only its own images, never mixed. What a page shows is
 *    exactly what its edit form shows (same files, same order).
 * B. After a successful save the edit form refreshes the router and the PATCH route revalidates the preview and the public
 *    pages of that id; the workshop preview says when a revision waits for UBND.
 */
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ExploreSeed } from '@/lib/explore/catalog'
import { detailView } from '@/lib/explore/v3-detail'
import { defaultCalendarDay, monthCalendar, pendingRevision, providerView } from '@/lib/explore/v3-provider'
import { demoRepository } from '@/lib/demo/json-repository'
import { getExperienceById } from '@/lib/prf/experience-service'
import { loadExploreRuntime, loadProviderCalendarSeed } from '@/lib/explore/seed-repository'

const NOW = new Date('2026-11-18T03:00:00.000Z')
const agency = { kind: 'agency' as const, agencyId: 'ag' }
const file = (id: string, type = 'image/jpeg') => ({ file_id: id, storage_key: `prf-media/${id}`, media_type: type, file_size_bytes: '1000', width_px: '1920', height_px: '1080' })
const idOf = (url: string) => url.split('/').pop()!.split('?')[0]

function seed(opts: { revision?: 'Pending Verification' | 'Revision Required' } = {}): ExploreSeed {
  return {
    villages: [{ village_id: 'v1', name: 'Bát Tràng', district: 'Gia Lâm', city_province: 'Hà Nội', is_active: 'true' }],
    user_accounts: [{ user_id: 'u1', account_status: 'Active', full_name: 'Kiều Anh Thư' }],
    provider_profiles: [{ provider_id: 'p1', user_id: 'u1', village_id: 'v1', verification_status: 'Verified', published_version_no: '1', current_version_no: opts.revision ? '2' : '1' }],
    provider_profile_versions: [
      { provider_id: 'p1', version_no: '1', version_status: 'Verified', business_name: 'Xưởng thử', craft_type: 'Ceramics', contact_information: '{}' },
      ...(opts.revision ? [{ provider_id: 'p1', version_no: '2', version_status: opts.revision, business_name: 'Xưởng mới', craft_type: 'Ceramics', contact_information: '{}' }] : []),
    ],
    experiences: [
      { experience_id: 'e1', provider_id: 'p1', name: 'Có ảnh', category: 'Workshop/Hands-on', duration_minutes: '60', max_participants: '12', price_per_person: '150000', notice_period_hours: '24', archived_at: '' },
      { experience_id: 'e2', provider_id: 'p1', name: 'Không ảnh', category: 'Workshop/Hands-on', duration_minutes: '60', max_participants: '12', price_per_person: '150000', notice_period_hours: '24', archived_at: '' },
    ],
    agency_profiles: [], agency_preference_profiles: [], experience_discount_rules: [], bookings: [], provider_operating_hours: [],
    stored_files: [file('x2'), file('x1'), file('w1'), file('w2'), file('doc', 'application/pdf')],
    profile_media: [
      { profile_media_id: 'm2', experience_id: 'e1', file_id: 'x2', category: 'Space', display_order: '2' },
      { profile_media_id: 'm1', experience_id: 'e1', file_id: 'x1', category: 'Activity', display_order: '1' },
    ],
    provider_version_media: [
      { provider_id: 'p1', version_no: '1', file_id: 'w2', category: 'Space', display_order: '2' },
      { provider_id: 'p1', version_no: '1', file_id: 'w1', category: 'Activity', display_order: '1' },
    ],
  } as unknown as ExploreSeed
}

describe('H18 A1 | experience page: only the experience images', () => {
  it('detailView shows the experience images in display_order and none of the workshop images', () => {
    const view = detailView(seed(), 'e1', agency, { date: '', guests: null }, [], false)!
    expect(view.images.map(image => idOf(image.url))).toEqual(['x1', 'x2'])
  })
  it('an experience without images has an empty gallery (A2) and the body then draws no gallery block', () => {
    const view = detailView(seed(), 'e2', agency, { date: '', guests: null }, [], false)!
    expect(view.images).toEqual([])
    const body = readFileSync('src/app/explore/v3/ExperienceDetailBody.tsx', 'utf8')
    expect(body).toMatch(/view\.images\.length > 0 && <Gallery /)
    expect(body).toContain('v3d-hero--nogal')
  })
})

describe('H18 A3 | workshop page: only the published workshop images', () => {
  it('providerView shows the published version media in display_order and none of the experience images', () => {
    expect(providerView(seed(), 'p1', agency, NOW, false)!.images.map(image => idOf(image.url))).toEqual(['w1', 'w2'])
  })
  it('a workshop without images has an empty gallery, whatever its experiences have', () => {
    const none = seed(); none.provider_version_media = []
    expect(providerView(none, 'p1', agency, NOW, false)!.images).toEqual([])
  })
  it('the workshop preview hides the empty gallery like the public page', () => {
    // H18b: the preview renders ProviderProfileBody, the same body as the public page.
    const page = readFileSync('src/app/explore/v3/ProviderProfileBody.tsx', 'utf8')
    expect(page).toMatch(/view\.images\.length > 0 && <Gallery /)
  })
})

describe('H18 A | the form shows what the page shows', () => {
  beforeEach(() => { demoRepository().reset() })
  it('for every experience of the runtime data, the displayable form images equal the gallery, in the same order', async () => {
    const runtime = await loadExploreRuntime()
    let checked = 0
    for (const experience of runtime.experiences) {
      const view = detailView(runtime, experience.experience_id, agency, { date: '', guests: null }, [], false)
      if (!view) continue
      const form = (await getExperienceById(experience.experience_id)) as { images: Array<{ file_id: string; url: string; broken?: boolean }> }
      expect(view.images.map(image => idOf(image.url)), experience.experience_id).toEqual(form.images.filter(image => !image.broken).map(image => idOf(image.url)))
      checked++
    }
    expect(checked).toBeGreaterThan(0)
  })
})

describe('H18 B | save then preview shows the change at once', () => {
  it('both edit forms refresh the router after a successful save', () => {
    for (const page of ['src/app/provider/[providerId]/experiences/[experienceId]/edit/page.tsx', 'src/app/provider/[providerId]/edit/page.tsx']) {
      expect(readFileSync(page, 'utf8'), page).toMatch(/router\.refresh\(\)/)
    }
  })
  it('the PATCH routes revalidate the preview and the public pages of that id', () => {
    const experience = readFileSync('src/app/api/prf/experience/[experienceId]/route.ts', 'utf8')
    expect(experience).toContain('revalidatePaths(')
    expect(experience).toContain('/explore/experiences/')
    expect(experience).toMatch(/\/provider\/\$\{[^}]+\}\/experiences\//)
    const provider = readFileSync('src/app/api/prf/provider/[providerId]/route.ts', 'utf8')
    expect(provider).toContain('revalidatePaths(')
    expect(provider).toContain('/explore/providers/')
    expect(provider).toMatch(/\/provider\/\$\{[^}]+\}/)
  })
  it('the cache is not switched off globally', () => {
    expect(readFileSync('next.config.mjs', 'utf8')).not.toContain('staleTimes')
  })
})

describe('H18 B2 | revision waiting for UBND', () => {
  it('pendingRevision is true only for a later version in Pending Verification', () => {
    expect(pendingRevision(seed(), 'p1')).toBe(false)
    expect(pendingRevision(seed({ revision: 'Pending Verification' }), 'p1')).toBe(true)
    expect(pendingRevision(seed({ revision: 'Revision Required' }), 'p1')).toBe(false)
  })
  it('the workshop preview shows the banner only then, and the save toast says the change is in the waiting revision', () => {
    // H18b: the page computes pendingRevision and passes it on; ProviderProfileBody draws the banner (preview only).
    const page = readFileSync('src/app/provider/[providerId]/page.tsx', 'utf8')
    const body = readFileSync('src/app/explore/v3/ProviderProfileBody.tsx', 'utf8')
    expect(body).toContain('Có thay đổi đang chờ UBND duyệt – trang công khai vẫn hiện bản cũ.')
    expect(page).toMatch(/pendingRevision\(/)
    expect(readFileSync('src/app/provider/[providerId]/edit/page.tsx', 'utf8')).toContain('Thay đổi nằm trong bản chờ UBND duyệt')
  })
})

describe('H18 C | the workshop preview and the public page read the same calendar', () => {
  beforeEach(() => { demoRepository().reset() })
  it('loadProviderCalendarSeed (preview) and the full runtime seed (public page) give the same month grid and default day for every workshop', async () => {
    const full = await loadExploreRuntime()
    const providers = new Set(full.experiences.map(row => row.provider_id))
    expect(providers.size).toBeGreaterThan(0)
    for (const id of providers) {
      const own = await loadProviderCalendarSeed(id)
      expect(monthCalendar(own, id, '2026-12', NOW), id).toEqual(monthCalendar(full, id, '2026-12', NOW))
      expect(defaultCalendarDay(own, id, '', NOW), id).toBe(defaultCalendarDay(full, id, '', NOW))
    }
  })
  it('the 32 demo ids of h18_images_sets.sql equal SEED_FILE_DEMO_SLUGS', async () => {
    const { SEED_FILE_DEMO_SLUGS } = await import('@/lib/prf/seed-media')
    const sql = readFileSync('supabase/manual/h18_images_sets.sql', 'utf8')
    expect([...sql.matchAll(/\('([0-9a-f-]{36})'\)/g)].map(m => m[1]).sort()).toEqual(Object.keys(SEED_FILE_DEMO_SLUGS).sort())
  })
})
