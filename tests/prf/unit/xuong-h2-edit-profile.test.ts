/**
 * Xưởng H2: PRF128 "Sửa hồ sơ xưởng" rebuilt to the design of 07/12/2026 (01-sua-ho-so-xuong.html). Written before the code (red first).
 * The page loads its data in the browser, so layout and wording are checked on its source, the logic on pure helpers,
 * the shared components by rendering them, and the one server change (experience_switches) through the service.
 */
import { readFileSync } from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import { demoRepository } from '@/lib/demo/json-repository'
import { withApplicationStore } from '@/lib/db/application-store'
import { getProviderProfile } from '@/lib/prf/provider-service'
import { computeWorkshopHighlights, workshopHours } from '@/lib/prf/workshop-highlights'
import { buildProviderPatch, countChanges, dayRow, operatingHoursToRows, profileToForm, setDayOpen, setDayTime } from '@/lib/prf/provider-edit-form'
import { padHighlights, startEditing } from '@/app/ui-v3/highlights-logic'
import HighlightsField from '@/app/ui-v3/HighlightsField'
import Switch from '@/app/ui-v3/Switch'
import IconButton from '@/app/ui-v3/IconButton'
import { countingStore } from '../../helpers/counting-store'
import { providerSession, SEED_IDS } from '../helpers/mockSession'

const read = (path: string) => readFileSync(path, 'utf8')
const page = read('src/app/provider/[providerId]/edit/page.tsx')
const css = read('src/app/provider/[providerId]/edit/edit-profile.css')
const controls = read('src/app/ui-v3/xuong-controls.css')
const ID = SEED_IDS.provider1Verified
const owner = providerSession(ID, SEED_IDS.provider1VerifiedUserId)

describe('H2 | one source for the four computed highlights', () => {
  it('builds the same four items the public page shows', () => {
    const hours = workshopHours([{ weekday: '3', local_start: '08:00:00', local_end: '17:00:00' }])
    expect(hours).toEqual({ range: 'Thứ 4', time: '08:00 – 17:00', closed: ['Thứ 2', 'Thứ 3', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'] })
    expect(computeWorkshopHighlights({ founded: 1965, maxParticipants: 14, languages: ['Tiếng Việt'], hours, year: 2026 })).toEqual([
      { title: 'Xưởng mở từ năm 1965', sub: '61 năm làm nghề' },
      { title: 'Nhận đoàn tới 14 khách/ca', sub: 'Đoàn đông hơn chia thành nhiều ca' },
      { title: 'Hướng dẫn tiếng Việt', sub: 'Ngôn ngữ hướng dẫn' },
      { title: 'Nhận đoàn Thứ 4', sub: '08:00 – 17:00' },
    ])
  })
  it('skips what is missing', () => {
    expect(computeWorkshopHighlights({ founded: 0, maxParticipants: 0, languages: [], hours: null, year: 2026 })).toEqual([])
  })
  it('is imported by the public page and by the profile service, not copied', () => {
    expect(read('src/lib/explore/v3-provider.ts')).toContain("from '@/lib/prf/workshop-highlights'")
    expect(read('src/lib/explore/v3-provider.ts')).not.toContain('Đoàn đông hơn chia thành nhiều ca')
    expect(read('src/lib/prf/provider-service.ts')).toContain("from './workshop-highlights'")
  })
})

describe('H2 | HighlightsField (shared with the experience form)', () => {
  const items = [
    { title: 'Xưởng mở từ năm 1965', sub: '61 năm làm nghề' }, { title: 'Nhận đoàn tới 14 khách/ca', sub: 'Đoàn đông hơn chia thành nhiều ca' },
    { title: 'Hướng dẫn tiếng Việt', sub: 'Ngôn ngữ hướng dẫn' }, { title: 'Nhận đoàn Thứ 4', sub: '08:00 – 17:00' },
  ]
  it('always has exactly four items', () => {
    expect(padHighlights([])).toHaveLength(4)
    expect(padHighlights(items.slice(0, 2))).toEqual([...items.slice(0, 2), { title: '', sub: '' }, { title: '', sub: '' }])
    expect(padHighlights([...items, { title: 'x', sub: 'y' }])).toHaveLength(4)
  })
  it('the first edit of an empty column fills the four computed values; a filled column is kept', () => {
    expect(startEditing(padHighlights([]), items)).toEqual(items)
    const own = padHighlights([{ title: 'Của tôi', sub: '' }])
    expect(startEditing(own, items)).toEqual(own)
  })
  it('view mode: four cells, a pencil icon button and no input', () => {
    const html = renderToStaticMarkup(React.createElement(HighlightsField, { title: 'Điểm nổi bật của xưởng', items, onChange: () => {} }))
    expect(html).toContain('aria-label="Sửa điểm nổi bật"')
    expect(html.match(/class="v3x-hl__cell"/g)).toHaveLength(4)
    expect(html).toContain('Xưởng mở từ năm 1965')
    expect(html).toContain('61 năm làm nghề')
    expect(html).not.toContain('<input')
  })
  it('shows the computed values while the column is empty, as the public page does', () => {
    const html = renderToStaticMarkup(React.createElement(HighlightsField, { title: 'Điểm nổi bật của xưởng', items: padHighlights([]), prefill: items, onChange: () => {} }))
    expect(html).toContain('Nhận đoàn tới 14 khách/ca')
  })
  it('edit mode limits are 80 and 160, set by props with those defaults', () => {
    const source = read('src/app/ui-v3/HighlightsField.tsx')
    expect(source).toMatch(/titleMax = 80/)
    expect(source).toMatch(/subMax = 160/)
    expect(source).toContain('maxLength={titleMax}')
    expect(source).toContain('maxLength={subMax}')
    expect(source).toContain('aria-label="Tiêu đề"')
    expect(source).toContain('aria-label="Mô tả ngắn"')
    expect(source).toContain('"Xong"')
  })
  it('is not tied to the profile form', () => {
    const source = read('src/app/ui-v3/HighlightsField.tsx')
    expect(source).not.toMatch(/provider-edit-form|prf\//)
  })
})

describe('H2 | shared controls', () => {
  it('Switch is a labelled on/off button', () => {
    const on = renderToStaticMarkup(React.createElement(Switch, { checked: true, label: 'Mở cửa Thứ Tư', onChange: () => {} }))
    expect(on).toContain('role="switch"')
    expect(on).toContain('aria-checked="true"')
    expect(on).toContain('aria-label="Mở cửa Thứ Tư"')
    expect(renderToStaticMarkup(React.createElement(Switch, { checked: false, label: 'x', onChange: () => {} }))).toContain('aria-checked="false"')
    expect(() => renderToStaticMarkup(React.createElement(Switch, { checked: false, label: ' ', onChange: () => {} }))).toThrow()
    expect(controls).toMatch(/\.v3x-switch\b/)
  })
  it('IconButton has the "done" tick used by the highlights editor', () => {
    expect(renderToStaticMarkup(React.createElement(IconButton, { icon: 'done', label: 'Xong' }))).toContain('aria-label="Xong"')
  })
})

describe('H2 | hours: one range per weekday, other ranges kept', () => {
  const rows = [
    { weekday: 3, local_start: '08:00', local_end: '12:00' },
    { weekday: 3, local_start: '13:00', local_end: '17:00' },
    { weekday: 5, local_start: '09:00', local_end: '11:00' },
  ]
  it('shows the first range of a day', () => {
    expect(dayRow(rows, 3)).toEqual({ weekday: 3, local_start: '08:00', local_end: '12:00' })
    expect(dayRow(rows, 1)).toBeUndefined()
  })
  it('editing the shown range keeps the other ranges of that day', () => {
    expect(setDayTime(rows, 3, 'local_end', '12:30')).toEqual([
      { weekday: 3, local_start: '08:00', local_end: '12:30' },
      { weekday: 3, local_start: '13:00', local_end: '17:00' },
      { weekday: 5, local_start: '09:00', local_end: '11:00' },
    ])
  })
  it('opening a closed day adds 08:00–17:00 in weekday order; closing a day removes its ranges', () => {
    expect(setDayOpen(rows, 4, true).map(row => row.weekday)).toEqual([3, 3, 4, 5])
    expect(dayRow(setDayOpen(rows, 4, true), 4)).toEqual({ weekday: 4, local_start: '08:00', local_end: '17:00' })
    expect(setDayOpen(rows, 3, false)).toEqual([rows[2]])
    expect(setDayOpen(rows, 3, true)).toEqual(rows)
  })
  it('the save patch still carries every range', () => {
    const initial = { ...profileToForm({}, { 3: [{ local_start: '08:00:00', local_end: '12:00:00' }, { local_start: '13:00:00', local_end: '17:00:00' }] }) }
    expect(initial.operating_hours).toHaveLength(2)
    const changed = { ...initial, operating_hours: setDayTime(initial.operating_hours, 3, 'local_end', '12:30') }
    expect(buildProviderPatch(initial, changed).operating_hours).toEqual([
      { weekday: 3, local_start: '08:00', local_end: '12:30', is_closed: false },
      { weekday: 3, local_start: '13:00', local_end: '17:00', is_closed: false },
    ])
    expect(operatingHoursToRows(undefined)).toEqual([])
  })
})

describe('H2 | "Có N thay đổi chưa lưu"', () => {
  const initial = profileToForm({ provider_name: 'A', contact: { phone_number: '1' } }, undefined)
  it('counts changed fields, photos, certificate and switches', () => {
    expect(countChanges(initial, initial, {})).toBe(0)
    expect(countChanges(initial, { ...initial, business_name: 'B', extra_info: [{ label: 'Wifi', value: 'Có' }] }, {})).toBe(2)
    expect(countChanges(initial, initial, { media: true, certificate: true, visibility: true })).toBe(3)
  })
})

describe('H2 | experience_switches carry duration, capacity and the first image (read only)', () => {
  beforeEach(() => demoRepository().reset())
  const experiences = () => demoRepository().all('experiences').filter(row => row.provider_id === ID && !row.archived_at)
  const withoutMedia = (experienceId: string) => demoRepository().remove('profile_media', row => row.experience_id === experienceId)

  it('adds duration_minutes, max_participants and image_url', async () => {
    const [first] = experiences()
    withoutMedia(first.experience_id)
    const profile = await getProviderProfile(ID, owner) as Record<string, any>
    const item = profile.experience_switches.find((row: any) => row.experience_id === first.experience_id)
    expect(item.duration_minutes).toBe(Number(first.duration_minutes))
    expect(item.max_participants).toBe(Number(first.max_participants))
    expect(item.image_url).toBeNull()
  })
  it('image_url is the media with the lowest display_order, read with one keyed query for all experiences', async () => {
    const [first] = experiences()
    withoutMedia(first.experience_id)
    demoRepository().insert('profile_media', { profile_media_id: 'pm-b', file_id: '22222222-2222-4222-8222-222222222222', agency_id: '', provider_id: '', experience_id: first.experience_id, category: 'Space', display_order: '1' })
    demoRepository().insert('profile_media', { profile_media_id: 'pm-a', file_id: '11111111-1111-4111-8111-111111111111', agency_id: '', provider_id: '', experience_id: first.experience_id, category: 'Activity', display_order: '0' })
    const { store, meter } = countingStore()
    const profile = await withApplicationStore(store, () => getProviderProfile(ID, owner)) as Record<string, any>
    expect(profile.experience_switches.find((row: any) => row.experience_id === first.experience_id).image_url).toBe('/api/prf/media/11111111-1111-4111-8111-111111111111')
    expect(meter.scans.profile_media ?? 0).toBe(0)
    expect(meter.byTable.profile_media ?? 0).toBe(2)
  })
  it('gives the owner the four computed highlights for the first edit', async () => {
    const profile = await getProviderProfile(ID, owner) as Record<string, any>
    expect(Array.isArray(profile.computed_highlights)).toBe(true)
    expect(profile.computed_highlights.length).toBeLessThanOrEqual(4)
  })
})

describe('H2 | page, wording of the design 07/12', () => {
  const headings = [...page.matchAll(/<SectionHeading[^>]*>([^<]+)</g)].map(match => match[1].trim())
  it('header: link back, title, status badge, one note', () => {
    expect(page).toMatch(/<Link href=\{`\/provider\/\$\{params\.providerId\}`\}[^>]*>[\s\S]{0,200}Hồ sơ xưởng/)
    expect(page).toMatch(/<h1[^>]*>\s*Sửa hồ sơ xưởng\s*<\/h1>/)
    expect(page).toMatch(/<h1[\s\S]{0,300}<StatusBadge/)
    expect(page).not.toContain('Chỉnh sửa hồ sơ xưởng')
    expect(page).not.toContain('là trường trọng yếu')
    expect(page).not.toContain('cần có đủ để hồ sơ được gửi thẩm định')
  })
  it('blocks in the order of the design', () => {
    expect(headings).toEqual(['Thông tin xưởng', 'Ảnh xưởng', 'Trải nghiệm trên trang xưởng', 'Giờ nhận đoàn', 'Thông tin & liên hệ'])
    expect(page).toContain('title="Điểm nổi bật của xưởng"')
  })
  it('labels as drawn', () => {
    for (const text of ['Tên xưởng', 'Nhóm nghề', 'Số đăng ký kinh doanh', 'Nghệ nhân', 'Giới thiệu xưởng', 'Trang công khai:', 'Nhiều người thì cách nhau bằng dấu phẩy',
      'Ảnh bìa', 'Thêm ảnh', 'Giấy đăng ký kinh doanh', 'chỉ UBND xem', 'Chưa có file gốc', 'Xưởng hợp với', 'Tự tổng hợp', 'Hiện', 'Nghỉ',
      'Địa chỉ', 'Điện thoại', 'Email', 'Năm thành lập', 'VD 1965', 'Đỗ xe', 'Từ các trải nghiệm', 'Nhập tên nghề, VD Đan mây tre', 'Sức chứa', 'Ngôn ngữ hướng dẫn', 'Huỷ', 'Lưu hồ sơ']) {
      expect(page, text).toContain(text)
    }
  })
  it('the two sentences that are in the design stay; the other explanations are gone', () => {
    expect(page).toContain('JPEG, PNG hoặc WEBP, tối thiểu 1280×720. Bấm + hoặc kéo thả ảnh vào đây; kéo để đổi thứ tự, ảnh đầu là ảnh bìa.')
    expect(page).toContain('Hiện trên trang xưởng, gộp từ mục “Rất hợp cho” của các trải nghiệm đang hiện. Muốn đổi thì bấm icon sửa ở trải nghiệm phía trên.')
    for (const gone of ['Phân cách bằng dấu phẩy.', 'Tối đa bốn ô', 'Lấy từ các trải nghiệm của xưởng', 'File mới chỉ được gắn vào hồ sơ', 'Chỉ ẩn trên trang xưởng', 'Bốn chữ số, ví dụ 1965',
      'Hiện ở mục "Thông tin & liên hệ"', 'Quản lý trải nghiệm', 'Hủy thay đổi', 'Lưu hồ sơ xưởng', 'Gỡ khỏi hồ sơ', 'Chưa có trải nghiệm nào ghi đối tượng', 'Giờ hoạt động hằng tuần', 'Ảnh và tài liệu']) {
      expect(page, gone).not.toContain(gone)
    }
  })
  it('uses the shared components, no own button, no trash icon, no native file input shown', () => {
    for (const name of ['AddButton', 'RemoveButton', 'IconButton', 'SectionHeading', 'Switch', 'HighlightsField', 'Select']) expect(page, name).toContain(name)
    expect(page).toContain("from '@/app/ui-v3/Select'")
    expect(page).toMatch(/<Select[^>]*size="sm"/)
    expect(page).toContain('useToast')
    expect(page).not.toContain('Trash2')
    expect(page).not.toMatch(/<select\b/)
    expect(page).not.toMatch(/role="status"/)
    expect(page).not.toMatch(/>\s*Gỡ\s*</)
  })
  it('toast after save: success and error with the server reason and a retry', () => {
    expect(page).toContain("'Đã lưu thay đổi'")
    expect(page).toContain("'Chưa lưu được thay đổi'")
    expect(page).toMatch(/onRetry/)
    expect(page).toMatch(/data\.error/)
  })
  it('the sticky bar shows the change count only when there is one', () => {
    expect(page).toMatch(/Có \{changes\} thay đổi chưa lưu/)
    expect(page).toMatch(/changes > 0 &&/)
  })
  it('keeps the 7 required marks and the existing write path', () => {
    expect(page.match(/<RequiredMark \/>/g)).toHaveLength(7)
    expect(page).toContain('method: \'PATCH\'')
    expect(page).toContain('buildProviderPatch')
    expect(page).toContain('buildVisibilityPatch')
  })
  it('with no experience the block has "+ Thêm trải nghiệm" on the right of its title, to the new-experience form, and no explanation', () => {
    expect(page).toMatch(/const addExperience = experiences\.length === 0\s*\?\s*<AddButton[\s\S]{0,160}>Thêm trải nghiệm<\/AddButton>/)
    expect(page).toContain('/experiences/new')
    expect(page).toMatch(/<SectionHeading action=\{addExperience\}>Trải nghiệm trên trang xưởng<\/SectionHeading>/)
    expect(page).not.toContain('Xưởng chưa có trải nghiệm')
  })
  it('with experiences the heading has no action and each row is unchanged', () => {
    expect(page).toMatch(/experiences\.length === 0\s*\?[\s\S]{0,200}:\s*undefined/)
  })
  it('photos: first is the cover, order is saved, drop and drag are handled', () => {
    expect(page).toContain('onDrop')
    expect(page).toContain('draggable')
    expect(page).toMatch(/index === 0 &&[\s\S]{0,120}Ảnh bìa/)
  })
})

describe('H2 | styles as drawn', () => {
  it('page 880 px, white cards, 44 px inputs; the #FAF9F6 page background is the shared .provider-workspace (H7), not painted here', () => {
    expect(css).toMatch(/max-width:\s*880px/)
    expect(css).not.toMatch(/margin-top:\s*-/)
    expect(css).not.toMatch(/\.prf128\s*\{[^}]*background/)
    expect(read('src/app/provider/provider-ui.css')).toMatch(/\.provider-workspace\{[^}]*background:#FAF9F6/i)
    expect(css).toMatch(/height:\s*44px/)
    expect(css).toMatch(/border-radius:\s*14px/)
    expect(css).toMatch(/calendar-picker-indicator/)
  })
})
