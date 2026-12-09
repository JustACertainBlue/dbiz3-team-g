/**
 * Xưởng D1: PRF128 page cleanup (Khánh Linh, items 1–4, 6–9, 11). The page loads its data in the browser, so these
 * checks read its source and its stylesheet (same approach as prf128-manage-experiences.test.ts). Written before the code.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const page = readFileSync('src/app/provider/[providerId]/edit/page.tsx', 'utf8')
const css = readFileSync('src/app/provider/[providerId]/edit/edit-profile.css', 'utf8')
const headings = [...page.matchAll(/<SectionHeading[^>]*>([^<]+)</g)].map(match => match[1].trim()) // H2: block titles are the shared SectionHeading

describe('D1 | header', () => {
  it('has no breadcrumb/status top bar; the status badge sits next to the title', () => {
    expect(page).not.toContain('spec-subheader')
    expect(page).toMatch(/<h1[\s\S]{0,400}<StatusBadge/)
  })
  it('has no title-row buttons: one Save and one Cancel in the bottom bar only', () => {
    expect(page.match(/>\s*Lưu thay đổi\s*</g)).toBeNull()
    expect(page.match(/Lưu hồ sơ/g)).toHaveLength(1) // H2: "Lưu hồ sơ xưởng" → "Lưu hồ sơ" (design 07/12)
    expect(page.match(/Huỷ/g)).toHaveLength(1) // H2: "Hủy thay đổi" → "Huỷ"
    expect(page).not.toMatch(/onClick=\{handleSubmit\}/)
  })
})

describe('D1 | no all-caps labels', () => {
  it('the page scope turns text-transform off for labels, buttons and section titles', () => {
    // H2: the page no longer uses the .spec-* classes that carry the uppercase style, so nothing has to be switched off.
    expect(page).toContain("import './edit-profile.css'")
    expect(page).toMatch(/className="prf128/)
    expect(page).not.toMatch(/spec-(form-label|btn-white|btn-black|section-num|form-section)/)
    expect(css).not.toMatch(/text-transform:\s*uppercase/)
  })
  it('has no hard-coded capitals in labels', () => {
    expect(page).not.toMatch(/textTransform:\s*'uppercase'/)
    // PDF / JPEG / PNG / WEBP / UBND are file types and an institution, not shouted labels.
    const text = page.replace(/\b(PDF|JPEG|JPG|PNG|WEBP|UBND)\b/g, '')
    expect(text).not.toMatch(/>[^<{]*\b[A-ZĐÀÁẢÃẠĂÂÊÔƠƯ]{3,}\b[^<{]*</)
  })
})

describe('D1 | AI refine is gone from this page only', () => {
  it('has no AI button, draft panel, state or call', () => {
    for (const word of ['TRAU', 'Trau chuốt', 'handleAIRefine', 'aiDraft', 'refining', '/api/prf/ai']) expect(page).not.toContain(word)
  })
  it('keeps the service, route and tests for the experience pages', () => {
    expect(() => readFileSync('src/lib/prf/ai-service.ts', 'utf8')).not.toThrow()
    expect(() => readFileSync('src/app/api/prf/ai/description/route.ts', 'utf8')).not.toThrow()
  })
})

describe('D1 | shared v3 select, trash icon, no booking conditions', () => {
  it('uses the #321 Select for craft, photo group and weekday; no native <select>', () => {
    expect(page).toContain("from '@/app/ui-v3/Select'")
    expect(page).not.toMatch(/<select\b/)
    expect(page).toMatch(/PROVIDER_CRAFT_OPTIONS/)
    expect(page).toMatch(/Trang công khai:/) // H2: "Trang công khai hiện:" → "Trang công khai:"
  })
  it('has no trash icon and no "Gỡ" text button; a day is closed with a switch (H2: was a trash icon on each range)', () => {
    expect(page).not.toContain('Trash2')
    expect(page).not.toMatch(/>\s*Gỡ\s*</)
    expect(page).toMatch(/<Switch[\s\S]{0,200}label=\{`Mở cửa/)
  })
  it('no longer edits Điều kiện đặt đoàn (column and API stay)', () => {
    expect(page).not.toContain('Điều kiện đặt đoàn')
    expect(page).not.toContain('booking_conditions')
    expect(page).not.toContain('conditions')
  })
})

describe('D1 | sections: no numbers, public-page order', () => {
  it('lists the sections in the order of the public page', () => {
    // H2: 'Ảnh và tài liệu' → 'Ảnh xưởng'; 'Trải nghiệm của xưởng' → 'Trải nghiệm trên trang xưởng'; 'Giờ hoạt động hằng tuần' → 'Giờ nhận đoàn';
    // 'Điểm nổi bật của xưởng' is the title of the shared HighlightsField (second block).
    expect(headings).toEqual(['Thông tin xưởng', 'Ảnh xưởng', 'Trải nghiệm trên trang xưởng', 'Giờ nhận đoàn', 'Thông tin & liên hệ'])
    expect(page).toContain('title="Điểm nổi bật của xưởng"')
    expect(page).not.toMatch(/spec-section-num">\s*0\d/)
  })
  it('marks exactly the 7 completion fields with * and never forces them in the browser', () => {
    expect(page.match(/<RequiredMark \/>/g)).toHaveLength(7)
    expect(page).not.toMatch(/\brequired\b[^=A-Za-z]/)
  })
  it('shows read-only facts from the experiences, and edits "Thông tin thêm" (H11, replaces the Đỗ xe box) and founding year', () => {
    // H2: the explanation "Lấy từ các trải nghiệm của xưởng" and the link "Quản lý trải nghiệm" are not in the design and are gone.
    expect(page).toContain('<ExtraInfoField')
    expect(page).not.toContain('parking_note')
    expect(page).toContain("'founded_year'")
    expect(page).toContain('Sức chứa')
    expect(page).toContain('Ngôn ngữ hướng dẫn')
    expect(page).toContain('Xưởng hợp với')
  })
  it('the address is a one-line field (design 07/12; was a two-line box)', () => {
    expect(page).not.toMatch(/<textarea[^>]*id="prf128-location_address"/)
    expect(page).toContain("'location_address'")
  })
})
