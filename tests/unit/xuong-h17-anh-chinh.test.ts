/**
 * Xưởng H17 part B (decision of Khánh Linh, 09/12). Written before the change.
 * - The large tile of /explore/experiences/[id] and of the preview /provider/[id]/experiences/[eid] is ALWAYS the experience's
 *   main image (profile_media with the lowest display_order), also when it is portrait; the small tiles keep their order.
 *   The detail gallery still adds the workshop images after the experience's own (no data move, no image script).
 * - The large tile of the workshop page (/provider/[id], /explore/providers/[id]) is the workshop form's cover: the first image
 *   of the published version (provider_version_media display_order).
 * - The village page keeps landscape-first (not part of the decision).
 * - "Sửa trải nghiệm": a file that cannot be shown is a clear "Ảnh không tải được" tile with a working ✕, not an empty tile.
 */
import { readFileSync } from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import Gallery from '@/app/explore/v3/Gallery'
import ExperienceImagesField, { type ExperienceImageItem } from '@/app/provider/[providerId]/experiences/ExperienceImagesField'
import type { ExploreSeed } from '@/lib/explore/catalog'
import { detailView } from '@/lib/explore/v3-detail'
import { providerView } from '@/lib/explore/v3-provider'
import { experienceImage } from '@/lib/explore/v3-home'
import { demoRepository } from '@/lib/demo/json-repository'
import { getExperienceById } from '@/lib/prf/experience-service'

const NOW = new Date('2026-11-18T03:00:00.000Z')
const agency = { kind: 'agency' as const, agencyId: 'ag' }
const file = (id: string, width: number, height: number) => ({ file_id: id, storage_key: `prf-media/${id}`, media_type: 'image/jpeg', file_size_bytes: '1000', width_px: String(width), height_px: String(height) })
const idOf = (url: string) => url.split('/').pop()!.split('?')[0]

function seed(): ExploreSeed {
  return {
    villages: [{ village_id: 'v1', name: 'Bát Tràng', district: 'Gia Lâm', city_province: 'Hà Nội', is_active: 'true' }],
    user_accounts: [{ user_id: 'u1', account_status: 'Active', full_name: 'Kiều Anh Thư' }],
    provider_profiles: [{ provider_id: 'p1', user_id: 'u1', village_id: 'v1', verification_status: 'Verified', published_version_no: '2' }],
    provider_profile_versions: [
      { provider_id: 'p1', version_no: '1', version_status: 'Superseded', business_name: 'Xưởng cũ', craft_type: 'Ceramics' },
      { provider_id: 'p1', version_no: '2', version_status: 'Verified', business_name: 'Xưởng thủ công Bát Tràng', craft_type: 'Ceramics', contact_information: '{}' },
    ],
    experiences: [{ experience_id: 'e1', provider_id: 'p1', name: 'Nặn gốm thủ công', category: 'Workshop/Hands-on', duration_minutes: '60', max_participants: '12', price_per_person: '150000', notice_period_hours: '24', archived_at: '' }],
    agency_profiles: [], agency_preference_profiles: [], experience_discount_rules: [], bookings: [],
    provider_operating_hours: [1, 2, 3, 4, 5].map(weekday => ({ operating_hour_id: `h${weekday}`, provider_id: 'p1', weekday: String(weekday), local_start: '08:00:00', local_end: '17:00:00' })),
    stored_files: [
      file('main-portrait', 1280, 1920), file('exp-land', 1920, 1280), file('exp-square', 1500, 1500),
      file('ws-portrait', 1280, 1700), file('ws-land-1', 1920, 1080), file('ws-land-2', 1920, 1080), file('old-version', 1920, 1080),
    ],
    profile_media: [
      { profile_media_id: 'm2', experience_id: 'e1', file_id: 'exp-land', category: 'Space', display_order: '2' },
      { profile_media_id: 'm1', experience_id: 'e1', file_id: 'main-portrait', category: 'Activity', display_order: '1' },
      { profile_media_id: 'm3', experience_id: 'e1', file_id: 'exp-square', category: 'Product', display_order: '3' },
    ],
    provider_version_media: [
      { provider_id: 'p1', version_no: '2', file_id: 'ws-land-2', category: 'Space', display_order: '2' },
      { provider_id: 'p1', version_no: '2', file_id: 'ws-portrait', category: 'Activity', display_order: '0' },
      { provider_id: 'p1', version_no: '2', file_id: 'ws-land-1', category: 'Space', display_order: '1' },
      { provider_id: 'p1', version_no: '1', file_id: 'old-version', category: 'Space', display_order: '0' },
    ],
  } as unknown as ExploreSeed
}
const tiles = (html: string) => (html.match(/<img [^>]*>/g) ?? []).map(tag => idOf(tag.match(/src="([^"]+)"/)![1]))

describe('H17 B | experience detail: the large tile is the main image', () => {
  it('detailView puts the main image first (lowest display_order, portrait), then the other own images, then the workshop images', () => {
    const view = detailView(seed(), 'e1', agency, { date: '', guests: null }, [], false)!
    expect(view.images.map(image => idOf(image.url))).toEqual(['main-portrait', 'exp-land', 'exp-square', 'ws-portrait', 'ws-land-1', 'ws-land-2'])
  })
  it('the rendered gallery of the detail page keeps that order: tile 1 is the portrait main image', () => {
    const view = detailView(seed(), 'e1', agency, { date: '', guests: null }, [], false)!
    const html = renderToStaticMarkup(React.createElement(Gallery, { images: view.images, alt: view.name, maxWidth: 804, keepOrder: true } as never))
    expect(tiles(html)).toEqual(['main-portrait', 'exp-land', 'exp-square', 'ws-portrait', 'ws-land-1'])
  })
  it('ExperienceDetailBody (explore page and the workshop preview) asks the gallery to keep the order', () => {
    const body = readFileSync('src/app/explore/v3/ExperienceDetailBody.tsx', 'utf8')
    expect(body).toMatch(/<Gallery\b[^>]*\bkeepOrder\b/)
  })
  it('the experience card cover is the same main image', () => {
    expect(idOf(experienceImage(seed(), 'e1')!.url)).toBe('main-portrait')
  })
})

describe('H17 B | workshop page: the large tile is the form cover (first image of the published version)', () => {
  it('providerView starts with the published version media in display_order', () => {
    const view = providerView(seed(), 'p1', agency, NOW, false)!
    expect(view.images.slice(0, 3).map(image => idOf(image.url))).toEqual(['ws-portrait', 'ws-land-1', 'ws-land-2'])
    expect(view.images.map(image => idOf(image.url))).not.toContain('old-version')
  })
  it('both workshop pages keep the order', () => {
    for (const page of ['src/app/provider/[providerId]/page.tsx', 'src/app/explore/providers/[id]/page.tsx']) {
      expect(readFileSync(page, 'utf8'), page).toMatch(/<Gallery\b[^>]*\bkeepOrder\b/)
    }
  })
  it('the village page is unchanged (landscape first)', () => {
    expect(readFileSync('src/app/village/[villageId]/page.tsx', 'utf8')).not.toMatch(/keepOrder/)
    const html = renderToStaticMarkup(React.createElement(Gallery, { images: providerView(seed(), 'p1', agency, NOW, false)!.images, alt: 'x' } as never))
    expect(tiles(html)[0]).toBe('ws-land-1')
  })
})

describe('H17 B | "Sửa trải nghiệm": a file that cannot be shown is a visible error tile', () => {
  beforeEach(() => demoRepository().reset())
  const EXPERIENCE = 'c9f9faf7-2987-5ae4-b1ed-95c095fcce69'

  it('getExperienceById flags a profile_media file the public pages cannot show (not an image, or no servable key)', async () => {
    const repo = demoRepository()
    repo.insert('stored_files', { file_id: 'h17-pdf', storage_key: 'documents/h17.pdf', file_name: 'h17.pdf', media_type: 'application/pdf', file_size_bytes: '10', uploaded_by: '', created_at: '2026-12-01T00:00:00Z' })
    repo.insert('stored_files', { file_id: 'h17-nokey', storage_key: 'local-placeholder/h17.jpg', file_name: 'h17.jpg', media_type: 'image/jpeg', file_size_bytes: '10', width_px: '1920', height_px: '1080', uploaded_by: '', created_at: '2026-12-01T00:00:00Z' })
    repo.insert('profile_media', { profile_media_id: 'h17-m1', file_id: 'h17-pdf', experience_id: EXPERIENCE, category: 'Space', display_order: '90', agency_id: '', provider_id: '' })
    repo.insert('profile_media', { profile_media_id: 'h17-m2', file_id: 'h17-nokey', experience_id: EXPERIENCE, category: 'Product', display_order: '91', agency_id: '', provider_id: '' })
    const images = (await getExperienceById(EXPERIENCE) as { images: Array<{ file_id: string; broken?: boolean }> }).images
    expect(images.find(image => image.file_id === 'h17-pdf')?.broken).toBe(true)
    expect(images.find(image => image.file_id === 'h17-nokey')?.broken).toBe(true)
    expect(images.filter(image => !image.file_id.startsWith('h17-')).every(image => !image.broken)).toBe(true)
  })

  const item = (id: string, category: string, extra: Partial<ExperienceImageItem> = {}): ExperienceImageItem =>
    ({ file_id: id, url: `/api/prf/media/${id}`, file_name: `${id}.jpg`, category, media_type: 'image/jpeg', file_size_bytes: 1000, width_px: 1920, height_px: 1080, ...extra })
  const render = (images: ExperienceImageItem[]) => renderToStaticMarkup(React.createElement(ExperienceImagesField, { images, onChange: () => {} }))

  it('a broken image is a tile with "Ảnh không tải được", no <img>, and its ✕ works even when it is the last of its group', () => {
    const html = render([item('ok', 'Activity'), item('bad', 'Space', { broken: true } as never), item('p', 'Product')])
    const tilesHtml = html.split('class="v3x-photo')
    const bad = tilesHtml.find(part => part.includes('Ảnh không tải được'))!
    expect(bad).toBeTruthy()
    expect(bad).not.toContain('<img')
    expect(bad).toMatch(/aria-label="Xoá ảnh"/)
    expect(bad.match(/<button[^>]*aria-label="Xoá ảnh"[^>]*>/)![0]).not.toContain('aria-disabled')
  })
  it('an image with a URL the form cannot preview is also shown as broken, never as an empty tile', () => {
    const html = render([item('ext', 'Activity', { url: 'seed://missing' })])
    expect(html).toContain('Ảnh không tải được')
  })
  it('the tile turns into the error tile when the browser fails to load it (onError)', () => {
    const src = readFileSync('src/app/provider/[providerId]/experiences/ExperienceImagesField.tsx', 'utf8')
    expect(src).toMatch(/onError=/)
  })
})
