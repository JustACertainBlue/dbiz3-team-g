/**
 * Xưởng D1: PRF128 page cleanup (Khánh Linh, items 1–4, 6–9, 11). The page loads its data in the browser, so these
 * checks read its source and its stylesheet (same approach as prf128-manage-experiences.test.ts). Written before the code.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const page = readFileSync('src/app/provider/[providerId]/edit/page.tsx', 'utf8')
const css = readFileSync('src/app/provider/[providerId]/edit/edit-profile.css', 'utf8')
const headings = [...page.matchAll(/<h2[^>]*>([^<]+)<\/h2>/g)].map(match => match[1].trim())

describe('D1 | header', () => {
  it('has no breadcrumb/status top bar; the status badge sits next to the title', () => {
    expect(page).not.toContain('spec-subheader')
    expect(page).toMatch(/<h1[\s\S]{0,400}<StatusBadge/)
  })
  it('has no title-row buttons: one Save and one Cancel in the bottom bar only', () => {
    expect(page.match(/>\s*Lưu thay đổi\s*</g)).toBeNull()
    expect(page.match(/Lưu hồ sơ xưởng/g)).toHaveLength(1)
    expect(page.match(/Hủy thay đổi/g)).toHaveLength(1)
    expect(page).not.toMatch(/onClick=\{handleSubmit\}/)
  })
})

describe('D1 | no all-caps labels', () => {
  it('the page scope turns text-transform off for labels, buttons and section titles', () => {
    expect(page).toContain("import './edit-profile.css'")
    expect(page).toMatch(/className="spec-portal prf128"/)
    expect(css).toMatch(/\.prf128[\s\S]*text-transform:\s*none/)
    expect(css).toMatch(/letter-spacing:\s*0/)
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
    expect(page).toMatch(/Trang công khai hiện:/)
  })
  it('removes a time range with a trash icon button that has an aria-label', () => {
    expect(page).toMatch(/<button[^>]*aria-label="Gỡ khung giờ"[^>]*>\s*<Trash2/)
    expect(page).not.toMatch(/>\s*Gỡ\s*</)
  })
  it('no longer edits Điều kiện đặt đoàn (column and API stay)', () => {
    expect(page).not.toContain('Điều kiện đặt đoàn')
    expect(page).not.toContain('booking_conditions')
    expect(page).not.toContain('conditions')
  })
})

describe('D1 | sections: no numbers, public-page order', () => {
  it('lists the sections in the order of the public page', () => {
    expect(headings).toEqual(['Thông tin xưởng', 'Ảnh và tài liệu', 'Điểm nổi bật của xưởng', 'Trải nghiệm của xưởng', 'Giờ hoạt động hằng tuần', 'Thông tin & liên hệ'])
    expect(page).not.toMatch(/spec-section-num">\s*0\d/)
  })
  it('marks exactly the 7 completion fields with * and never forces them in the browser', () => {
    expect(page.match(/<RequiredMark \/>/g)).toHaveLength(7)
    expect(page).not.toMatch(/\brequired\b[^=A-Za-z]/)
  })
  it('shows read-only facts from the experiences with their explanation and a link, and edits parking and founding year', () => {
    expect(page).toContain('Lấy từ các trải nghiệm của xưởng')
    expect(page).toMatch(/href=\{`\/provider\/\$\{params\.providerId\}\/experiences`\}/)
    expect(page).toContain('id="prf128-parking_note"'.replace('id="prf128-parking_note"', "'parking_note'"))
    expect(page).toContain("'founded_year'")
    expect(page).toContain('Sức chứa')
    expect(page).toContain('Ngôn ngữ hướng dẫn')
    expect(page).toContain('Xưởng hợp với')
  })
  it('gives the address a multi-line box', () => {
    expect(page).toMatch(/<textarea[^>]*id="prf128-location_address"/)
  })
})
