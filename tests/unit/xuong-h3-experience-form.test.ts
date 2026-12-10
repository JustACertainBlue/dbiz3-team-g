/**
 * Xưởng H3 (screen 32, add and edit Experience) on the design of 07/12 (02-sua-trai-nghiem.html). Written before the change.
 * Wording is the wording of the design; the old wording is gone (table old → new in docs/build/build-log.md, Entry H3).
 * Not here: "Điểm nổi bật" and the unit boxes (xuong-h3b-highlights-units.test.ts) and the multi-select "Loại hoạt động" + "Khác" (H4).
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

;(globalThis as { React?: typeof React }).React = React
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), useParams: () => ({ providerId: 'p1' }) }))

import ExperienceFormBody from '@/app/provider/[providerId]/experiences/ExperienceFormBody'
import { emptyContentForm } from '@/lib/prf/experience-content-form'
import { policyRefund, policyWithRefund } from '@/lib/prf/experience-terms'

const base = 'src/app/provider/[providerId]/experiences'
const source = (file: string) => readFileSync(`${base}/${file}`, 'utf8')
const noop = () => {}
const image = (category: string, name: string) => ({ file_id: `f-${name}`, url: `/api/prf/media/${name}`, file_name: name, category, media_type: 'image/jpeg', file_size_bytes: 2_500_000, width_px: 1920, height_px: 1080 })
const slot = (start: string, extra: Record<string, unknown> = {}) => ({ label: '', start, end: '', weekdays: [1], ...extra })
const content = (extra: Record<string, unknown> = {}) => ({ ...emptyContentForm(), ...extra })
const body = (extra: Record<string, unknown> = {}) => renderToStaticMarkup(React.createElement(ExperienceFormBody, {
  formData: { name: 'Đan mây tre', categories: ['Workshop/Hands-on'], category_other: null, duration_minutes: 90, price_per_person: 200000, max_participants: 14, notice_period_hours: 24, experience_location_address: 'Phú Vinh, Chương Mỹ', cancellation_rules_text: '', description: '' },
  setFormData: noop, hasActiveBookings: false, images: [image('Activity', 'a.jpg'), image('Space', 's.jpg'), image('Product', 'p.jpg')], setImages: noop, setUploading: noop,
  content: content(), setContent: noop, slots: [slot('08:30'), slot('12:00')], slotMode: 'edit',
  policy: { rules: [{ threshold_hours: 24, fee_percentage: 20 }] }, group: [{ pax_threshold: 7, discount_percentage: 7 }], special: [], onPolicy: noop, onGroup: noop, onSpecial: noop,
  craftLine: 'Mây tre · Làng Phú Vinh', ...extra,
} as never))

const OLD_TEXT = [
  'Nghề và làng nghề', 'Lấy theo hồ sơ xưởng', 'Ngắn gọn, bắt đầu bằng', 'Ảnh trải nghiệm', 'Ảnh đầu tiên hiện lớn nhất', 'Về trải nghiệm này',
  'Hộp “Hoàn hảo cho', 'Các dòng trong hộp', 'Rất hợp cho đoàn', 'Giá &amp; ca trải nghiệm', 'Thêm mức giá', 'Chiết khấu đoàn', '(tùy chọn)',
  'Bao gồm &amp; tiện ích', 'Mỗi dòng là một mục', 'Hiện dòng “Mỗi khách một sản phẩm', 'Sản phẩm mang về</label>', 'Chọn giờ bắt đầu; giờ kết thúc',
  'Chính sách của xưởng', 'Thời gian tối thiểu công ty', 'Hệ thống áp dụng chung', 'Phí hủy', 'Chính sách hủy', 'Thêm quy tắc hủy', 'Một câu công ty lữ hành đọc',
  'Tải ảnh lên', 'Kéo thả ảnh vào đây hoặc bấm', 'Hình thức thanh toán',
]

describe('wording: the text of the design, the old explanations are gone', () => {
  const html = body()
  for (const old of OLD_TEXT) it(`no "${old}"`, () => expect(html).not.toContain(old))
  it('the block titles of the design, in order', () => {
    const titles = ['Thông tin chung', '>Ảnh<', 'Giới thiệu', 'Giá và ca', 'Bao gồm', 'Chính sách']
    const at = titles.map(title => html.indexOf(title))
    expect(at.every(index => index >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })
  it('placeholders carry the hints', () => {
    expect(body({ formData: { name: '', categories: ['Workshop/Hands-on'], category_other: null, duration_minutes: 90, price_per_person: 1, max_participants: 1, notice_period_hours: 24, experience_location_address: '', cancellation_rules_text: '', description: '' } }))
      .toContain('placeholder="Bắt đầu bằng việc khách sẽ làm, VD Tự đan giỏ mây"')
    expect(html).toContain('placeholder="Đoàn sẽ làm gì, theo thứ tự nào, mang về gì"')
    expect(html).toContain('placeholder="VD: Đoàn gia đình có trẻ từ 8 tuổi"')
  })
  it('the craft/village field is not in the form (it is read-only and the design has no such box)', () => {
    expect(html).not.toContain('experience-craft')
    expect(html).not.toContain('Làng Phú Vinh')
  })
})

describe('Loại hoạt động: chips with one or more choices + "Khác" (H4)', () => {
  const html = body()
  const area = (markup: string) => markup.slice(markup.indexOf('Loại hoạt động'), markup.indexOf('Địa điểm tổ chức'))
  const chips = [...html.matchAll(/<button[^>]*class="v3x-chip[^"]*"[^>]*>/g)].map(match => match[0])
  it('the five stored values and "Khác", with the names of the design', () => {
    for (const label of ['Tự tay làm', 'Tham quan xưởng, lò nung', 'Ẩm thực, trà', 'Xem biểu diễn', 'Trọn gói', 'Khác']) expect(area(html)).toContain(label)
    expect(area(html)).not.toContain('type="radio"')
  })
  it('the chosen types are on, the others off; "Khác" is off when there is no text', () => {
    expect(area(html).match(/aria-pressed="true"/g)).toHaveLength(1)
    expect(area(html).match(/aria-pressed="false"/g)).toHaveLength(5)
    expect(area(html)).not.toContain('Nhập loại hoạt động khác')
  })
  it('two types on at once', () => {
    const two = body({ formData: { name: 'x', categories: ['Workshop/Hands-on', 'Sightseeing'], category_other: null, duration_minutes: 90, price_per_person: 1, max_participants: 1, notice_period_hours: 0, experience_location_address: 'x', cancellation_rules_text: '', description: 'y' } })
    expect(area(two).match(/aria-pressed="true"/g)).toHaveLength(2)
  })
  it('"Khác" on shows the text box with the label and placeholder of the design, holding the typed text', () => {
    const other = body({ formData: { name: 'x', categories: ['Combo'], category_other: 'Kể chuyện nghề bên bếp lửa', duration_minutes: 90, price_per_person: 1, max_participants: 1, notice_period_hours: 0, experience_location_address: 'x', cancellation_rules_text: '', description: 'y' } })
    expect(area(other).match(/aria-pressed="true"/g)).toHaveLength(2)
    expect(area(other)).toMatch(/<input[^>]*aria-label="Loại hoạt động khác"[^>]*placeholder="Nhập loại hoạt động khác"[^>]*maxLength="60"|<input[^>]*placeholder="Nhập loại hoạt động khác"[^>]*maxLength="60"[^>]*aria-label="Loại hoạt động khác"/)
    expect(area(other)).toContain('value="Kể chuyện nghề bên bếp lửa"')
  })
  it('"Khác" chosen but still empty: the box is shown and empty', () => {
    const empty = body({ formData: { name: 'x', categories: ['Combo'], category_other: '', duration_minutes: 90, price_per_person: 1, max_participants: 1, notice_period_hours: 0, experience_location_address: 'x', cancellation_rules_text: '', description: 'y' } })
    expect(area(empty)).toContain('Nhập loại hoạt động khác')
  })
  it('there are chip buttons (also used by "Rất hợp cho")', () => expect(chips.length).toBeGreaterThan(5))
  it('the label has a red star and the hint "Chọn một hoặc nhiều"', () => {
    expect(html).toContain('Loại hoạt động <span class="v3x-req">*</span>')
    expect(area(html)).toContain('Chọn một hoặc nhiều')
  })
})

describe('Ảnh: one grid', () => {
  const html = body()
  const area = html.slice(html.indexOf('>Ảnh<'), html.indexOf('Giới thiệu'))
  it('"Thêm ảnh" sits in the title row, a plain "+" button of the shared AddButton', () => {
    expect(area).toMatch(/^>Ảnh<\/h2><div class="v3x-heading__action"><button[^>]*class="v3x-add"[\s\S]*?Thêm ảnh<\/button>/)
    expect(area).not.toContain('Tải ảnh lên')
  })
  it('check line per group, in green when the group has a photo', () => {
    expect(area).toContain('✓ Hoạt động 1')
    expect(area).toContain('✓ Không gian 1')
    expect(area).toContain('✓ Sản phẩm 1')
    expect(area).toContain('(Mỗi nhóm cần ít nhất 1 ảnh)')
  })
  it('a group without a photo is red and has no tick', () => {
    const missing = body({ images: [image('Activity', 'a.jpg')] })
    expect(missing).toMatch(/v3x-check--miss[^>]*>Không gian 0</)
    expect(missing).toMatch(/v3x-check--miss[^>]*>Sản phẩm 0</)
    expect(missing).not.toContain('✓ Không gian')
  })
  it('three tiles with a small select for the group, a white ✕ named "Xoá ảnh", "Ảnh chính" on the first only', () => {
    expect(area.match(/aria-label="Nhóm ảnh"/g)).toHaveLength(3)
    expect(area.match(/v3c-select--sm/g)).toHaveLength(3)
    expect(area.match(/aria-label="Xoá ảnh"/g)).toHaveLength(3)
    expect(area.match(/v3x-remove--image/g)).toHaveLength(3)
    expect(area.match(/Ảnh chính/g)).toHaveLength(1)
    expect(area).toContain('<option value="Activity" selected="">Hoạt động</option>')
    expect(area).toContain('>Không gian</option>')
    expect(area).not.toContain('trash')
  })
  it('the only photo of a group: ✕ is aria-disabled with the reason', () => {
    expect(area).toContain('aria-disabled="true"')
    expect(area).toContain('Không xoá được: mỗi nhóm ảnh cần ít nhất một ảnh.')
  })
  it('a spare photo of a group can be removed (✕ not aria-disabled)', () => {
    const spare = body({ images: [image('Activity', 'a.jpg'), image('Activity', 'a2.jpg'), image('Space', 's.jpg'), image('Product', 'p.jpg')] })
    const tiles = spare.slice(spare.indexOf('>Ảnh<'), spare.indexOf('Giới thiệu')).split('v3x-photo"').slice(1)
    expect(tiles).toHaveLength(4)
    expect(tiles[0]).not.toContain('aria-disabled')
    expect(tiles[1]).not.toContain('aria-disabled')
    expect(tiles[2]).toContain('aria-disabled="true"')
  })
  it('the file rules live in one line under the grid', () => {
    expect(area).toContain('JPEG, PNG, WEBP; tối thiểu 1280×720, tối đa 10 MB. Bấm + hoặc kéo thả ảnh vào đây; kéo để đổi thứ tự.')
  })
  it('the file input accepts several images and stays in the page for the add button', () => {
    expect(area).toMatch(/<input[^>]*type="file"[^>]*multiple/)
  })
})

describe('Giới thiệu', () => {
  it('the description has a counter n/1000 (counted, not enforced: spec-EXP has no limit)', () => {
    expect(body()).toContain('0/1000')
    expect(body({ formData: { name: 'x', categories: ['Combo'], category_other: null, duration_minutes: 90, price_per_person: 1, max_participants: 1, notice_period_hours: 0, experience_location_address: 'x', cancellation_rules_text: '', description: 'Đan giỏ' } })).toContain('7/1000')
    expect(body()).not.toMatch(/<textarea[^>]*maxLength/i)
  })
  it('"Rất hợp cho" chips toggle, no checkbox', () => {
    const html = body({ content: content({ suitable_for: ['Đoàn gia đình'] }) })
    const area = html.slice(html.indexOf('Rất hợp cho'), html.indexOf('Phù hợp nhất với'))
    expect(area).not.toContain('type="checkbox"')
    expect(area).toContain('aria-pressed="true"')
    expect(area).toContain('aria-pressed="false"')
    expect(area.match(/aria-pressed="true"/g)).toHaveLength(1)
  })
  it('"Phù hợp nhất với" is the input of group_note', () => {
    expect(body({ content: content({ group_note: 'Đoàn nhỏ' }) })).toMatch(/Phù hợp nhất với[\s\S]*value="Đoàn nhỏ"/)
    expect(source('ExperienceContentFields.tsx')).toContain("group_note: e.target.value")
  })
})

describe('Giá và ca', () => {
  const html = body({ special: [{ pax_threshold: 20, discount_percentage: 12 }] })
  it('three fields with the labels of the design', () => {
    for (const label of ['Giá mỗi khách', 'Thời lượng mỗi ca', 'Tối đa mỗi ca']) expect(html).toContain(label)
    expect(html).not.toContain('(₫)')
    expect(html).not.toContain('(phút)')
  })
  it('"Giảm giá theo đoàn" is a sentence with "+ Thêm mức giảm" on the right of the title and a ✕', () => {
    expect(html).toMatch(/Giảm giá theo đoàn[\s\S]*?v3x-add[^>]*>[\s\S]*?Thêm mức giảm/)
    expect(html).toMatch(/Từ <input[^>]*aria-label="Từ số khách"[^>]*value="7"[^>]*\/> khách, giảm <input[^>]*aria-label="Phần trăm giảm"[^>]*value="7"[^>]*\/> %/)
    expect(html).toContain('aria-label="Xoá mức giảm"')
  })
  it('special rates of the same shape, only when there are some', () => {
    expect(html).toContain('Giá đặc biệt')
    expect(html).toContain('aria-label="Xoá mức giá đặc biệt"')
    expect(body()).not.toContain('Giá đặc biệt')
  })
  it('"Các ca trong ngày" has "+ Thêm ca" in the title row; a slot = start input + name + range + ✕', () => {
    expect(html).toMatch(/Các ca trong ngày[\s\S]*?v3x-add[^>]*>[\s\S]*?Thêm ca/)
    expect(html.match(/aria-label="Giờ bắt đầu"/g)).toHaveLength(2)
    expect(html).toContain('<b>Ca sáng</b>')
    expect(html).toContain('08:30 – 10:00')
    expect(html).toContain('<b>Ca trưa</b>')
    expect(html.match(/aria-label="Xoá ca"/g)).toHaveLength(2)
    expect(html).not.toContain('Chọn giờ bắt đầu; giờ kết thúc')
  })
  it('a slot with bookings is locked: the input is disabled and the ✕ says why', () => {
    const locked = body({ slots: [slot('09:00', { locked_bookings: 2 })] })
    expect(locked).toMatch(/<input[^>]*aria-label="Giờ bắt đầu"[^>]*disabled/)
    expect(locked).toContain('title="Ca 09:00 đang có 2 đoàn, không đổi được"')
    expect(locked).toContain('aria-disabled="true"')
  })
  it('H17: active bookings no longer disable price, duration and max guests', () => {
    const html = body({ hasActiveBookings: true })
    for (const id of ['experience-field-4', 'experience-field-3', 'experience-field-5']) expect(html.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`))?.[0], id).not.toMatch(/disabled/)
  })
})

describe('Bao gồm: tags', () => {
  const inc = content({ included: 'Vật liệu\nNgười hướng dẫn', per_guest: 'Sợi mây', guide_languages: 'Tiếng Việt', luu_y: 'Chỉ đón vào thứ Tư', take_home: true })
  const html = body({ content: inc })
  const area = html.slice(html.indexOf('>Bao gồm<'), html.indexOf('>Chính sách<'))
  it('each group is a row: label + tags + "Gõ rồi Enter"', () => {
    for (const label of ['Đã gồm trong giá', 'Mỗi khách có', 'Ngôn ngữ hướng dẫn', 'Lưu ý cho đoàn', 'Trong buổi trải nghiệm', 'Chụp ảnh, quay phim', 'An toàn']) expect(area).toContain(label)
    expect(area.match(/placeholder="Gõ rồi Enter"/g)).toHaveLength(7)
    expect(area).not.toContain('<textarea')
  })
  it('tags carry the saved items and a ✕ on each', () => {
    for (const text of ['Vật liệu', 'Người hướng dẫn', 'Sợi mây', 'Tiếng Việt', 'Chỉ đón vào thứ Tư']) expect(area).toContain(text)
    expect(area.match(/class="v3x-tag"/g)).toHaveLength(5)
    expect(area.match(/aria-label="Bỏ mục/g)).toHaveLength(5)
  })
  it('the take-home line is a checkbox with the text of the design', () => {
    expect(area).toMatch(/<input[^>]*type="checkbox"[^>]*checked[^>]*\/>\s*Mỗi khách mang về một sản phẩm tự làm/)
  })
})

describe('Chính sách', () => {
  const html = body()
  const area = html.slice(html.indexOf('>Chính sách<'))
  it('"Đặt trước ít nhất [ ] giờ" in one line', () => {
    expect(area).toMatch(/Đặt trước ít nhất <input[^>]*aria-label="Số giờ đặt trước"[^>]*value="24"[^>]*\/> giờ/)
  })
  it('"Huỷ và hoàn tiền": a sentence per rule, hoàn = 100 − phí, "+ Thêm quy tắc" in the title row', () => {
    expect(area).toMatch(/Huỷ và hoàn tiền[\s\S]*?v3x-add[^>]*>[\s\S]*?Thêm quy tắc/)
    expect(area).toMatch(/Báo trước <input[^>]*aria-label="Báo trước, giờ"[^>]*value="24"[^>]*\/> giờ, hoàn <input[^>]*aria-label="Phần trăm hoàn"[^>]*value="80"[^>]*\/> %/)
    expect(area).toContain('aria-label="Xoá quy tắc"')
  })
  it('"Trẻ em" and one single-line note with a placeholder', () => {
    expect(area).toContain('Trẻ em')
    expect(area).toMatch(/<input[^>]*aria-label="Ghi chú"[^>]*placeholder="[^"]+"/)
    expect(area).not.toContain('<textarea')
  })
  it('72 hours and "Trực tiếp cho xưởng" are information lines, not locked inputs', () => {
    expect(area).toMatch(/v3x-fact[^>]*>[\s\S]*?Giữ chỗ chờ thanh toán[\s\S]*?72 giờ/)
    expect(area).toMatch(/v3x-fact[^>]*>[\s\S]*?Thanh toán[\s\S]*?Trực tiếp cho xưởng/)
    expect(area).not.toContain('prf-input-locked')
    expect(area).not.toContain('readOnly')
    expect(area).not.toContain('readonly')
  })
})

describe('refund ↔ fee (spec-PRF FR-006 stores fee_percentage; the public page shows refund = 100 − fee)', () => {
  it('shows the refund of a rule', () => {
    expect(policyRefund({ threshold_hours: 24, fee_percentage: 20 })).toBe(80)
    expect(policyRefund({ threshold_hours: 24, fee_percentage: 0 })).toBe(100)
    expect(policyRefund({ threshold_hours: 24, fee_percentage: 100 })).toBe(0)
  })
  it('saves the fee as 100 − refund and keeps the other keys of the policy', () => {
    const next = policyWithRefund({ rules: [{ threshold_hours: 24, fee_percentage: 20 }, { threshold_hours: 48, fee_percentage: 0 }], notes: 'x' }, 0, 65)
    expect(next.rules).toEqual([{ threshold_hours: 24, fee_percentage: 35 }, { threshold_hours: 48, fee_percentage: 0 }])
    expect(next.notes).toBe('x')
  })
  it('clamps to 0–100 and keeps 2 decimals', () => {
    expect(policyWithRefund({ rules: [{ threshold_hours: 1, fee_percentage: 0 }] }, 0, 130).rules[0].fee_percentage).toBe(0)
    expect(policyWithRefund({ rules: [{ threshold_hours: 1, fee_percentage: 0 }] }, 0, -5).rules[0].fee_percentage).toBe(100)
    expect(policyWithRefund({ rules: [{ threshold_hours: 1, fee_percentage: 0 }] }, 0, 33.33).rules[0].fee_percentage).toBe(66.67)
  })
  it('the old {before_hours, refund_percent} row of the seed is shown in the same sentence and written back to the same keys', () => {
    const html = body({ policy: { rules: [], before_hours: 24, refund_percent: 80 } })
    expect(html).toMatch(/Báo trước <input[^>]*value="24"[^>]*\/> giờ, hoàn <input[^>]*value="80"[^>]*\/> %/)
    expect(source('ExperienceTermsField.tsx')).toContain('refund_percent')
  })
})

describe('shared controls, no private copies', () => {
  const files = ['ExperienceFormBody.tsx', 'ExperienceContentFields.tsx', 'ExperienceTermsField.tsx', 'ExperienceSlotsField.tsx', 'ExperienceImagesField.tsx']
  for (const file of files) {
    it(`${file}: no trash icon, no own add / remove button`, () => {
      const text = source(file)
      expect(text).not.toContain('TrashIcon')
      expect(text).not.toContain('pv3-addbtn')
      expect(text).not.toContain('pv3-iconbtn')
      expect(text).not.toMatch(/const (RemoveButton|AddButton) =/)
    })
  }
  it('uses the H1 components', () => {
    expect(source('ExperienceTermsField.tsx')).toContain("@/app/ui-v3/AddButton")
    expect(source('ExperienceTermsField.tsx')).toContain("@/app/ui-v3/RemoveButton")
    expect(source('ExperienceSlotsField.tsx')).toContain("@/app/ui-v3/AddButton")
    expect(source('ExperienceSlotsField.tsx')).toContain("@/app/ui-v3/RemoveButton")
    expect(source('ExperienceImagesField.tsx')).toContain("@/app/ui-v3/SectionHeading")
    expect(source('ExperienceImagesField.tsx')).toContain("@/app/ui-v3/Select")
    expect(source('ExperienceImagesField.tsx')).toContain("@/app/ui-v3/AddButton")
  })
})

describe('the two pages', () => {
  const edit = source('[experienceId]/edit/page.tsx')
  const add = source('new/page.tsx')
  it('edit: "‹ <name>" link above the title, no breadcrumb, no subtitle, no "Xem trang chi tiết"', () => {
    expect(edit).toMatch(/Trải nghiệm “\$\{formData\.name\}”|Trải nghiệm “/)
    expect(edit).not.toContain('Breadcrumb')
    expect(edit).not.toContain('Các phần được đặt đúng thứ tự')
    expect(edit).not.toContain('Xem trang chi tiết')
  })
  it('add: "‹ Trải nghiệm của xưởng" above "Thêm trải nghiệm"', () => {
    expect(add).toContain('Trải nghiệm của xưởng')
    expect(add).not.toContain('Breadcrumb')
    expect(add).not.toContain('Các phần được đặt đúng thứ tự')
  })
  it('bottom bar: "Huỷ" and the main button, no sentence on the left', () => {
    for (const text of [edit, add]) {
      expect(text).not.toContain('Mọi thay đổi có hiệu lực ngay')
      expect(text).not.toContain('Trải nghiệm sẽ có hiệu lực tức thì')
      expect(text).not.toContain('Huỷ thay đổi')
      expect(text).toContain('>Huỷ<')
    }
    expect(edit).toContain('Lưu thay đổi')
    expect(add).toContain('Tạo trải nghiệm')
  })
  it('the role banner stays in one line; the lock banner is gone (H17)', () => {
    expect(edit).not.toContain('KHÓA TRƯỜNG DỮ LIỆU')
    expect(edit).not.toContain('YÊU CẦU TÀI KHOẢN LOCAL PROVIDER')
    expect(edit).not.toContain('hasActiveBookings')
    expect(edit).toContain('/login?next=')
    expect(add).not.toContain('YÊU CẦU TÀI KHOẢN LOCAL PROVIDER')
    expect(add).toContain('/login?next=')
  })
  it('saving reports through the H1 toast: "Đã lưu thay đổi", errors "Chưa lưu được thay đổi" + the reason + "Thử lại"', () => {
    for (const text of [edit, add]) {
      expect(text).toContain("@/app/ui-v3/Toast")
      expect(text).toContain('Đã lưu thay đổi')
      expect(text).toContain('Chưa lưu được thay đổi')
      expect(text).toContain('onRetry')
      expect(text).not.toContain('Trải nghiệm đã được cập nhật thành công')
      expect(text).not.toMatch(/background: feedback\.type|border: '1px solid #ef4444'/)
    }
    expect(edit).toContain('Công ty lữ hành thấy ngay.')
  })
  it('both pages stop a save when a photo group is empty, with the reason in the toast', () => {
    expect(edit).toContain('missingCategories')
    expect(add).toContain('missingCategories')
  })
  it('the server reason is shown as it is (data.error)', () => {
    expect(edit).toContain('data.error')
    expect(add).toContain('data.error')
  })
})
