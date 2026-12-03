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
  formData: { name: 'Nặn gốm', category: 'Sightseeing', duration_minutes: 60, price_per_person: 150000, max_participants: 12, notice_period_hours: 24, experience_location_address: 'Bát Tràng', cancellation_rules_text: '', description: 'Mô tả đủ dài.' },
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

describe('A2 / A4 term blocks', () => {
  const markup = body()
  it('no <legend>/<fieldset> (the legend was squeezed into a narrow column on the edit screen)', () => {
    // "Rất hợp cho đoàn" keeps its own fieldset (plain, no grid); only the term blocks are checked here.
    const terms = markup.match(/<section class="pv3-terms">[\s\S]*?<\/section>/g) ?? []
    expect(terms).toHaveLength(2)
    for (const section of terms) expect(section).not.toMatch(/<legend|<fieldset/)
  })
  it('the three titles are still there, as headings of groups', () => {
    for (const title of ['Chiết khấu đoàn (tùy chọn)', 'Giá đặc biệt (tùy chọn)', 'Chính sách hủy']) expect(markup).toContain(title)
    expect(markup).toMatch(/role="group"[^>]*aria-labelledby/)
  })
  it('remove buttons are icon buttons with an accessible name, not the word "Gỡ"', () => {
    expect(markup).not.toMatch(/>Gỡ</)
    expect(markup).toMatch(/<button[^>]*aria-label="Xoá mức chiết khấu đoàn"[^>]*><svg/)
    expect(markup).toMatch(/<button[^>]*aria-label="Xoá quy tắc hủy"[^>]*><svg/)
  })
  it('add buttons carry an icon in front of their text', () => {
    expect(markup).toMatch(/<button[^>]*><svg[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/svg>Thêm mức giá<\/button>/)
    expect(markup).toMatch(/<button[^>]*><svg[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/svg>Thêm quy tắc hủy<\/button>/)
  })
})

describe('A3 images', () => {
  it('categories are in Vietnamese (display only; the stored values stay Activity / Space / Product)', () => {
    expect(EXPERIENCE_IMAGE_CATEGORIES.map(c => c.value)).toEqual(['Activity', 'Space', 'Product'])
    expect(EXPERIENCE_IMAGE_CATEGORIES.map(c => c.label)).toEqual(['Ảnh hoạt động', 'Không gian xưởng', 'Sản phẩm'])
    const markup = images([])
    for (const english of ['Activity/Experience', 'Space/Location', 'Product/Result']) expect(markup).not.toContain(english)
    for (const label of ['Ảnh hoạt động', 'Không gian xưởng', 'Sản phẩm']) expect(markup).toContain(label)
  })
  it('the browser file box is replaced by an upload button with an icon; the input stays (visually hidden) for keyboard and forms', () => {
    const markup = images([])
    expect(markup).toMatch(/<label[^>]*class="[^"]*pv3-upload[^"]*"[^>]*><svg[\s\S]*?<\/svg>Tải ảnh lên/)
    expect(markup).toMatch(/<input[^>]*type="file"[^>]*class="pv3-upload__input"/)
    expect(markup).not.toMatch(/<input[^>]*type="file"[^>]*class="prf-input"/)
    expect(markup).toContain('Kéo thả ảnh vào đây')
  })
  it('each image shows thumbnail, name, size and a trash icon button named for that image', () => {
    const markup = images([image('Activity', 'a1.jpg'), image('Activity', 'a2.jpg'), image('Space', 's1.jpg')])
    expect(markup).toContain('a1.jpg')
    expect(markup).toContain('2.4 MB')
    expect(markup).toMatch(/<img[^>]*src="\/api\/prf\/media\/a1.jpg"/)
    expect(markup).toMatch(/<button[^>]*aria-label="Xoá ảnh a1.jpg"[^>]*><svg/)
    expect(markup).not.toMatch(/>Xóa</)
  })
  it('the last image of a category: the button is aria-disabled (not disabled, so the reason can be shown) and says why', () => {
    const markup = images([image('Space', 's1.jpg')])
    expect(markup).toMatch(/<button[^>]*aria-label="Xoá ảnh s1.jpg"[^>]*aria-disabled="true"/)
    expect(markup).toContain('title="Không xoá được: mỗi nhóm ảnh cần ít nhất một ảnh."')
    expect(markup).not.toMatch(/<button[^>]*aria-label="Xoá ảnh s1.jpg"[^>]*\sdisabled=""/)
  })
})

describe('A5 highlights', () => {
  const markup = body()
  it('title and description inputs have different placeholders; the label of a box stays "Ô n · Tiêu đề" (mockup 32)', () => {
    expect(markup).toContain('placeholder="Tiêu đề ngắn, vd Tự đan mây tre"')
    expect(markup).toContain('placeholder="Một dòng mô tả, vd Có người hướng dẫn từng bước"')
    expect(markup).toContain('Ô 1 · Tiêu đề')
    expect(markup).toContain('aria-label="Ô 1 · Mô tả"')
  })
})

describe('A6 category cards', () => {
  const markup = body()
  const radios = markup.match(/<input[^>]*type="radio"[^>]*name="category"[^>]*>/g) ?? []
  it('five radio cards with the five stored values; the current one is checked', () => {
    expect(radios.map(r => r.match(/value="([^"]+)"/)![1])).toEqual(['Workshop/Hands-on', 'Sightseeing', 'Culinary/Tasting', 'Cultural Show', 'Combo'])
    expect(radios.filter(r => /checked/.test(r))).toHaveLength(1)
    expect(radios.find(r => /checked/.test(r))).toContain('value="Sightseeing"')
  })
  it('Vietnamese names; no <select> for the category', () => {
    for (const name of ['Tự tay làm', 'Xem biểu diễn', 'Combo Trọn gói Trải nghiệm']) expect(markup).toContain(name)
    expect(markup).not.toMatch(/<select[^>]*id="experience-field-2"/)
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
