/**
 * Xưởng E1 (screen 32, add and edit Experience): look and wording of the form. Written before the change.
 * A1 footer does not cover the form · A2 term blocks have no <legend> · A3 image labels in Vietnamese, upload button, thumbnails,
 * trash icon with a reason when it cannot be used · A4 icon buttons · A5 highlight placeholders · A6 category radio cards (5 DB values)
 * · A8 no "Nhờ AI mô tả" button or state on the Experience pages.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

;(globalThis as { React?: typeof React }).React = React
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), useParams: () => ({ providerId: 'p1' }) }))

import ExperienceFormBody from '@/app/provider/[providerId]/experiences/ExperienceFormBody'
import ExperienceImagesField from '@/app/provider/[providerId]/experiences/ExperienceImagesField'
import { emptyContentForm } from '@/lib/prf/experience-content-form'
import { EXPERIENCE_IMAGE_CATEGORIES } from '@/lib/prf/experience-images'

const base = 'src/app/provider/[providerId]/experiences'
const css = readFileSync('src/app/provider/v3/provider-v3.css', 'utf8')
const noop = () => {}
const body = (extra: Record<string, unknown> = {}) => renderToStaticMarkup(React.createElement(ExperienceFormBody, {
  formData: { name: 'Nặn gốm', categories: ['Sightseeing'], category_other: null, duration_minutes: 60, price_per_person: 150000, max_participants: 12, notice_period_hours: 24, experience_location_address: 'Bát Tràng', cancellation_rules_text: '', description: 'Mô tả đủ dài.' },
  setFormData: noop, hasActiveBookings: false, images: [], setImages: noop, setUploading: noop, content: emptyContentForm(), setContent: noop, slots: [],
  policy: { rules: [{ threshold_hours: 24, fee_percentage: 10 }] }, group: [{ pax_threshold: 7, discount_percentage: 7 }], special: [], onPolicy: noop, onGroup: noop, onSpecial: noop,
  craftLine: 'Gốm sứ · Làng Bát Tràng', ...extra,
} as never))
const image = (category: string, name: string) => ({ file_id: `f-${name}`, url: `/api/prf/media/${name}`, file_name: name, category, media_type: 'image/jpeg', file_size_bytes: 2_500_000, width_px: 1920, height_px: 1080 })
const images = (items: ReturnType<typeof image>[]) => renderToStaticMarkup(React.createElement(ExperienceImagesField, { images: items, onChange: noop }))

describe('A1 sticky footer', () => {
  const rule = css.match(/\.provider-workspace \.pv3-form \.prf-sticky-footer \{([^}]*)\}/)?.[1] ?? ''
  it('has a solid background and a top border, so the form scrolling under it stays readable', () => {
    expect(rule).not.toMatch(/transparent/)
    expect(rule).toMatch(/background:\s*var\(--c-/)
    expect(rule).toMatch(/border-top:\s*1px solid/)
  })
  it('the inner bar keeps a vertical padding', () => {
    expect(css).toMatch(/\.pv3-form \.prf-sticky-footer-content \{[^}]*padding:\s*14px 0/)
  })
})

describe('A2 / A4 term blocks (H3: sentences of design 07/12; the intent stays: no legend, named icon buttons)', () => {
  const markup = body()
  it('no <legend>/<fieldset> (the legend was squeezed into a narrow column on the edit screen)', () => {
    expect(markup).not.toMatch(/<legend|<fieldset/)
  })
  it('the titles are there, as headings of groups', () => {
    for (const title of ['Giảm giá theo đoàn', 'Huỷ và hoàn tiền']) expect(markup).toContain(title)
    expect(markup).toMatch(/role="group"[^>]*aria-labelledby/)
  })
  it('remove buttons are icon buttons with an accessible name, not the word "Gỡ"', () => {
    expect(markup).not.toMatch(/>Gỡ</)
    expect(markup).toMatch(/<button[^>]*aria-label="Xoá mức giảm"[^>]*><svg/)
    expect(markup).toMatch(/<button[^>]*aria-label="Xoá quy tắc"[^>]*><svg/)
  })
  it('add buttons carry an icon in front of their text', () => {
    expect(markup).toMatch(/<button[^>]*><svg[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/svg>Thêm mức giảm<\/button>/)
    expect(markup).toMatch(/<button[^>]*><svg[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/svg>Thêm quy tắc<\/button>/)
  })
})

describe('A3 images (H3: one grid, design 07/12)', () => {
  it('categories are in Vietnamese (display only; the stored values stay Activity / Space / Product)', () => {
    expect(EXPERIENCE_IMAGE_CATEGORIES.map(c => c.value)).toEqual(['Activity', 'Space', 'Product'])
    expect(EXPERIENCE_IMAGE_CATEGORIES.map(c => c.label)).toEqual(['Ảnh hoạt động', 'Không gian xưởng', 'Sản phẩm'])
    const markup = images([image('Activity', 'a1.jpg')])
    for (const english of ['Activity/Experience', 'Space/Location', 'Product/Result']) expect(markup).not.toContain(english)
    for (const label of ['Hoạt động', 'Không gian', 'Sản phẩm']) expect(markup).toContain(`>${label}</option>`)
  })
  it('the browser file box is replaced by a "Thêm ảnh" button with an icon; the input stays (visually hidden)', () => {
    const markup = images([])
    expect(markup).toMatch(/<button[^>]*><svg[\s\S]*?<\/svg>Thêm ảnh<\/button>/)
    expect(markup).toMatch(/<input[^>]*type="file"[^>]*class="v3h3-photo-file"|<input[^>]*class="v3h3-photo-file"[^>]*type="file"/)
    expect(markup).not.toMatch(/<input[^>]*type="file"[^>]*class="prf-input"/)
    expect(markup).toContain('kéo thả ảnh vào đây')
  })
  it('each image is a tile: thumbnail and a ✕ icon button named "Xoá ảnh" (name and size are not shown any more)', () => {
    const markup = images([image('Activity', 'a1.jpg'), image('Activity', 'a2.jpg'), image('Space', 's1.jpg')])
    expect(markup).toMatch(/<img[^>]*src="\/api\/prf\/media\/a1.jpg"/)
    expect(markup).toMatch(/<button[^>]*aria-label="Xoá ảnh"[^>]*><svg/)
    expect(markup).not.toMatch(/>Xóa</)
  })
  // EX-01 (test chéo 20/12): the last image of a category can be removed too; the check line and the save guard ask for a new one.
  it('the last image of a category: the ✕ is not disabled', () => {
    const markup = images([image('Space', 's1.jpg')])
    expect(markup).toMatch(/<button[^>]*aria-label="Xoá ảnh"/)
    expect(markup).not.toContain('aria-disabled="true"')
    expect(markup).not.toMatch(/<button[^>]*aria-label="Xoá ảnh"[^>]*\sdisabled=""/)
  })
})

describe('A5 highlights (H3 part 2: H2\'s HighlightsField of design 07/12 replaces the eight boxes)', () => {
  const markup = body()
  it('view mode with a pencil; the edit boxes are labelled "Tiêu đề" and "Mô tả ngắn" (80 / 160) by the shared component', () => {
    expect(markup).toContain('aria-label="Sửa điểm nổi bật"')
    expect(markup).not.toContain('Ô 1 · Tiêu đề')
    const component = readFileSync('src/app/ui-v3/HighlightsField.tsx', 'utf8')
    expect(component).toContain('aria-label="Tiêu đề"'); expect(component).toContain('aria-label="Mô tả ngắn"')
  })
})

describe('A6 category chips (H4: chips of design 07/12, several choices + "Khác", five stored values)', () => {
  const markup = body()
  it('five type chips and the "Khác" chip; the chosen one is pressed', () => {
    const area = markup.slice(markup.indexOf('Loại hoạt động'), markup.indexOf('Địa điểm tổ chức'))
    expect(area.match(/<button[^>]*class="v3x-chip"/g)).toHaveLength(6)
    expect(area.match(/aria-pressed="true"/g)).toHaveLength(1)
    expect(area).toMatch(/aria-pressed="true"[^>]*>(?:<svg[\s\S]*?<\/svg>)?Tham quan xưởng, lò nung/)
  })
  it('Vietnamese names; no <select> and no radio for the category', () => {
    for (const name of ['Tự tay làm', 'Xem biểu diễn', 'Trọn gói']) expect(markup).toContain(name)
    expect(markup).not.toMatch(/<select[^>]*id="experience-field-2"/)
    expect(markup).not.toContain('type="radio"')
  })
})

describe('A8 no AI description button on the Experience pages', () => {
  it('the form body does not render it, and does not ask for AI props', () => {
    expect(body()).not.toContain('Nhờ AI mô tả')
    const source = readFileSync(`${base}/ExperienceFormBody.tsx`, 'utf8')
    expect(source).not.toMatch(/onAiRefine|aiDraft|aiRefining|onApplyDraft|onDismissDraft/)
  })
  for (const file of [`${base}/new/page.tsx`, `${base}/[experienceId]/edit/page.tsx`]) {
    it(`${file} does not call /api/prf/ai/description`, () => {
      const source = readFileSync(file, 'utf8')
      expect(source).not.toContain('/api/prf/ai/description')
      expect(source).not.toMatch(/aiRefining|aiDraft|handleAiRefine/)
    })
  }
})
