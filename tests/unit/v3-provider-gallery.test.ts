/**
 * Screen 24 (/explore/providers/[id]), gallery (H18, 2026-12-10, replaces the request of 2026-11-21): only the images of the
 * published workshop version; with none the whole gallery block is hidden.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { ExploreSeed } from '@/lib/explore/catalog'
import { providerView } from '@/lib/explore/v3-provider'

const NOW = new Date('2026-11-18T03:00:00.000Z')
const exp = (id: string, provider = 'p1', archived = '') => ({ experience_id: id, provider_id: provider, name: `Trải nghiệm ${id}`, category: 'Workshop/Hands-on', duration_minutes: '60', max_participants: '10', price_per_person: '100000', notice_period_hours: '24', archived_at: archived })
// photo = [file id, width, height]
type Photo = [string, number, number]
function seed(experiences: Record<string, Photo[]>, providerPhotos: Photo[] = [], archived: string[] = []): ExploreSeed {
  const files: Record<string, string>[] = [], media: Record<string, string>[] = [], versionMedia: Record<string, string>[] = []
  const add = (photo: Photo) => { if (!files.some(f => f.file_id === photo[0])) files.push({ file_id: photo[0], storage_key: `prf-media/${photo[0]}`, media_type: 'image/jpeg', file_size_bytes: '1000', width_px: String(photo[1]), height_px: String(photo[2]) }) }
  for (const [id, photos] of Object.entries(experiences)) photos.forEach((photo, order) => { add(photo); media.push({ profile_media_id: `${id}-${order}`, file_id: photo[0], experience_id: id, display_order: String(order) }) })
  providerPhotos.forEach((photo, order) => { add(photo); versionMedia.push({ provider_id: 'p1', version_no: '1', file_id: photo[0], display_order: String(order) }) })
  return {
    villages: [{ village_id: 'v1', name: 'Bát Tràng', district: 'Gia Lâm', city_province: 'Hà Nội', is_active: 'true' }],
    user_accounts: [{ user_id: 'u1', account_status: 'Active', full_name: 'Kiều Anh Thư' }],
    provider_profiles: [{ provider_id: 'p1', user_id: 'u1', village_id: 'v1', verification_status: 'Verified', published_version_no: '1' }],
    provider_profile_versions: [{ provider_id: 'p1', version_no: '1', version_status: 'Verified', business_name: 'Xưởng thử', craft_type: 'Ceramics', location_address: 'Bát Tràng' }],
    experiences: Object.keys(experiences).map(id => exp(id, 'p1', archived.includes(id) ? '2026-01-01' : '')),
    agency_profiles: [], agency_preference_profiles: [], experience_discount_rules: [], bookings: [], provider_operating_hours: [],
    profile_media: media, stored_files: files, provider_version_media: versionMedia,
  } as unknown as ExploreSeed
}
const land = (id: string): Photo => [id, 1600, 900], port = (id: string): Photo => [id, 900, 1600]
const urls = (view: { images: { url: string }[] }) => view.images.map(image => image.url.split('?')[0].split('/').pop())
const guest = { kind: 'guest' as const }

describe('providerView images (screen 24 gallery)', () => {
  // H18 (10/12) replaces the request of 21/11: the gallery is only the images of the published workshop version (the edit form's
  // images, same order). The experiences' images are never added, and a workshop without images has no gallery block.
  it('without provider images the gallery is empty, whatever its experiences have', () => {
    const view = providerView(seed({ e1: [land('a1'), land('a2')], e2: [land('b1')], e3: [land('c1')] }), 'p1', guest, NOW, false)!
    expect(urls(view)).toEqual([])
  })
  it('with provider_version_media images: only those, in display_order, none of the experiences\' images', () => {
    const view = providerView(seed({ e1: [land('a1'), land('a2')] }, [land('w1'), land('w2')]), 'p1', guest, NOW, false)!
    expect(urls(view)).toEqual(['w1', 'w2'])
  })
  it('shows each shared image once', () => {
    const view = providerView(seed({}, [land('same'), land('same'), land('c1')]), 'p1', guest, NOW, false)!
    expect(urls(view)).toEqual(['same', 'c1'])
  })
  it('no image anywhere: images is empty', () => {
    expect(providerView(seed({ e1: [], e2: [] }), 'p1', guest, NOW, false)!.images).toEqual([])
  })
})

describe('screen 24 page: no empty gallery block', () => {
  // H18b: /explore/providers/[id] renders ProviderProfileBody.
  const page = readFileSync('src/app/explore/v3/ProviderProfileBody.tsx', 'utf8')
  const css = readFileSync('src/app/explore/v3/explore-v3.css', 'utf8')
  it('renders the Gallery only when there are images and lets the side column take the row otherwise', () => {
    expect(page).toMatch(/view\.images\.length > 0 && <Gallery /)
    expect(page).toContain('v3d-hero--nogal')
    expect(css).toMatch(/\.v3d-hero--nogal \.v3d-side \{[^}]*max-width: none/)
  })
})
