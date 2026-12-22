'use client'
// Screens 32 (EXP069 add, EXP070 edit) on the design of 07/12/2026 (02-sua-trai-nghiem.html): Thông tin chung · Ảnh · Điểm nổi bật ·
// Giới thiệu · Giá và ca · Bao gồm · Chính sách. Shared by the add and the edit page; the page keeps state, save and rules.
// Not shown (no column to store them): "Câu hỏi thường gặp", "Người hướng dẫn", child ages. "Loại hoạt động" (H4): chips of the five
// stored values, one or more at once, plus a "Khác" chip that opens a text box (`category_other`; null = the chip is off).
import React from 'react'
import SectionHeading from '@/app/ui-v3/SectionHeading'
import { ExperienceCancellationField, ExperienceDiscountsField } from './ExperienceTermsField'
import ExperienceChip from './ExperienceChip'
import ExperienceLocationField from './ExperienceLocationField'
import ExperienceImagesField, { type ExperienceImageItem } from './ExperienceImagesField'
import { SuitableCard, InclusionsCard, ExtraInfoPolicyField, FaqCard } from './ExperienceContentFields'
import ExperienceUnitInput from '@/app/ui-v3/ExperienceUnitInput'
import HighlightsField from '@/app/ui-v3/HighlightsField'
import { parseWholeNumber } from '@/lib/prf/number-format'
import { CATEGORY_OTHER_MAX } from '@/lib/prf/experience-categories'
import ExperienceSlotsField, { type SlotLine } from './ExperienceSlotsField'
import { HOLD_CUTOFF_HOURS, PROVIDER_HOLD_HOURS } from '@/lib/provider/hold-hours'
import type { ContentForm } from '@/lib/prf/experience-content-form'
import type { CancellationPolicy, DiscountRule } from '@/lib/prf/experience-terms'
import './experience-form.css'

export interface ExperienceFormData {
  name: string; categories: string[]; category_other: string | null; duration_minutes: number; price_per_person: number; max_participants: number; notice_period_hours: number
  experience_location_address: string; cancellation_rules_text: string; description: string
}
interface Props {
  formData: ExperienceFormData; setFormData: (next: ExperienceFormData) => void
  images: ExperienceImageItem[]; setImages: (next: ExperienceImageItem[]) => void; setUploading: (busy: boolean) => void
  content: ContentForm; setContent: (next: ContentForm) => void
  slots: SlotLine[]; setSlots: (next: SlotLine[]) => void; slotMode: 'create' | 'edit'
  policy: CancellationPolicy; group: DiscountRule[]; special: DiscountRule[]
  onPolicy: (v: CancellationPolicy) => void; onGroup: (v: DiscountRule[]) => void; onSpecial: (v: DiscountRule[]) => void
  /** Kept in the props for the pages; the design has no "Nghề và làng nghề" box any more. */
  craftLine?: string
  /** After a save attempt that was stopped by "Thông tin thêm": show the error of every row. */
  showExtraErrors?: boolean
  /** After a save attempt that was stopped by "Mô tả": the message under the box. */
  descriptionError?: string
}

// The five stored values of the data model (decision 21/11), with the names of the design.
const CATEGORIES = [
  { value: 'Workshop/Hands-on', label: 'Tự tay làm' },
  { value: 'Sightseeing', label: 'Tham quan xưởng, lò nung' },
  { value: 'Culinary/Tasting', label: 'Ẩm thực, trà' },
  { value: 'Cultural Show', label: 'Xem biểu diễn' },
  { value: 'Combo', label: 'Trọn gói' },
] as const
export const DESCRIPTION_COUNTER = 1000 // shown as n/1000; counted, not enforced (spec-EXP has no limit on the Experience description)

const Req = () => <span className="v3x-req">*</span>

export default function ExperienceFormBody(p: Props) {
  const { formData, setFormData } = p
  const set = <K extends keyof ExperienceFormData>(key: K, value: ExperienceFormData[K]) => setFormData({ ...formData, [key]: value })
  const number = (key: 'price_per_person' | 'duration_minutes' | 'max_participants' | 'notice_period_hours') => (event: React.ChangeEvent<HTMLInputElement>) => set(key, parseWholeNumber(event.target.value))
  return <>
    <section className="v3h3-card" aria-labelledby="general-title">
      <SectionHeading id="general-title">Thông tin chung</SectionHeading>
      <label className="v3h3-field"><span className="v3h3-lb">Tên trải nghiệm <Req /></span>
        <input id="experience-field-1" className="v3h3-in" type="text" required placeholder="Bắt đầu bằng việc khách sẽ làm, VD Tự đan giỏ mây" value={formData.name} onChange={e => set('name', e.target.value)} />
      </label>
      <div className="v3h3-field" role="group" aria-labelledby="experience-category-label">
        <span className="v3h3-lb" id="experience-category-label">Loại hoạt động <Req /><span className="v3h3-lb__aside">Chọn một hoặc nhiều</span></span>
        <div className="v3h3-chips">
          {CATEGORIES.map(item => <ExperienceChip key={item.value} check on={formData.categories.includes(item.value)}
            onToggle={() => set('categories', formData.categories.includes(item.value) ? formData.categories.filter(value => value !== item.value) : [...formData.categories, item.value])}>{item.label}</ExperienceChip>)}
          <ExperienceChip check on={formData.category_other !== null} onToggle={() => set('category_other', formData.category_other === null ? '' : null)}>Khác</ExperienceChip>
        </div>
        {formData.category_other !== null && <input className="v3h3-in v3h3-in--other" aria-label="Loại hoạt động khác" placeholder="Nhập loại hoạt động khác" maxLength={CATEGORY_OTHER_MAX} value={formData.category_other} onChange={e => set('category_other', e.target.value)} />}
      </div>
      <ExperienceLocationField value={formData.experience_location_address} onChange={value => set('experience_location_address', value)} />
    </section>

    <ExperienceImagesField images={p.images} onChange={p.setImages} onBusyChange={p.setUploading} />

    <section className="v3h3-card">
      <HighlightsField title="Điểm nổi bật của trải nghiệm" items={p.content.highlights} onChange={highlights => p.setContent({ ...p.content, highlights })} />
    </section>

    <section className="v3h3-card" aria-labelledby="intro-title">
      <SectionHeading id="intro-title">Giới thiệu</SectionHeading>
      <label className="v3h3-field"><span className="v3h3-lb">Mô tả <Req /><span className="v3h3-lb__aside">{formData.description.length}/{DESCRIPTION_COUNTER}</span></span>
        <textarea id="experience-description" className="v3h3-ta" rows={4} required placeholder="Đoàn sẽ làm gì, theo thứ tự nào, mang về gì" value={formData.description} onChange={e => set('description', e.target.value)}
          aria-invalid={p.descriptionError ? true : undefined} aria-describedby={p.descriptionError ? 'experience-description-error' : undefined} />
        {p.descriptionError && <span id="experience-description-error" className="v3h3-err" role="alert">{p.descriptionError}</span>}
      </label>
      <SuitableCard value={p.content} onChange={p.setContent} />
    </section>

    <section className="v3h3-card" aria-labelledby="price-title">
      <SectionHeading id="price-title">Giá và ca</SectionHeading>
      <div className="v3h3-grid3">
        <label className="v3h3-field"><span className="v3h3-lb">Giá mỗi khách <Req /></span>
          <ExperienceUnitInput id="experience-field-4" unit="₫" value={formData.price_per_person} onValue={value => set('price_per_person', value)} /></label>
        <label className="v3h3-field"><span className="v3h3-lb">Thời lượng mỗi ca <Req /></span>
          <ExperienceUnitInput id="experience-field-3" unit="phút" value={formData.duration_minutes} onValue={value => set('duration_minutes', value)} /></label>
        <label className="v3h3-field"><span className="v3h3-lb">Tối đa mỗi ca <Req /></span>
          <ExperienceUnitInput id="experience-field-5" unit="khách" value={formData.max_participants} onValue={value => set('max_participants', value)} /></label>
      </div>
      <ExperienceDiscountsField group={p.group} special={p.special} onGroup={p.onGroup} onSpecial={p.onSpecial} />
      <ExperienceSlotsField slots={p.slots} onChange={p.setSlots} duration={Number(formData.duration_minutes)} mode={p.slotMode} />
    </section>

    <InclusionsCard value={p.content} onChange={p.setContent} />

    <section className="v3h3-card" aria-labelledby="policy-title">
      <SectionHeading id="policy-title">Chính sách</SectionHeading>
      <div className="v3h3-row">Đặt trước ít nhất <input id="experience-field-6" className="v3h3-num" type="number" required min={0} aria-label="Số giờ đặt trước" value={formData.notice_period_hours} onChange={number('notice_period_hours')} /> giờ</div>
      <ExperienceCancellationField policy={p.policy} onPolicy={p.onPolicy} />
      <ExtraInfoPolicyField value={p.content} onChange={p.setContent} showErrors={p.showExtraErrors} />
      <div className="v3h3-grid2">
        <div className="v3x-fact"><span>Giữ chỗ chờ thanh toán</span><strong>Tối đa {PROVIDER_HOLD_HOURS} giờ, đến {HOLD_CUTOFF_HOURS} giờ trước ca</strong></div>
        <div className="v3x-fact"><span>Thanh toán</span><strong>Trực tiếp cho xưởng</strong></div>
      </div>
    </section>

    <FaqCard value={p.content} onChange={p.setContent} showErrors={p.showExtraErrors} />
  </>
}
