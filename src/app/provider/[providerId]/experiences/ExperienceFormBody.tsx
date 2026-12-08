'use client'
// Screens 32 (EXP069 add, EXP070 edit) on the design of 07/12/2026 (02-sua-trai-nghiem.html): Thông tin chung · Ảnh · Điểm nổi bật ·
// Giới thiệu · Giá và ca · Bao gồm · Chính sách. Shared by the add and the edit page; the page keeps state, save and rules.
// Not shown (no column to store them): "Câu hỏi thường gặp", "Người hướng dẫn", child ages. "Loại hoạt động" is still one choice
// (the five stored values), built from chips so H4 can make it multiple + "Khác".
import React from 'react'
import SectionHeading from '@/app/ui-v3/SectionHeading'
import { ExperienceCancellationField, ExperienceDiscountsField } from './ExperienceTermsField'
import ExperienceChip from './ExperienceChip'
import ExperienceLocationField from './ExperienceLocationField'
import ExperienceImagesField, { type ExperienceImageItem } from './ExperienceImagesField'
import { HighlightsCard, SuitableCard, InclusionsCard, ChildPolicyField } from './ExperienceContentFields'
import ExperienceSlotsField, { type SlotLine } from './ExperienceSlotsField'
import { PROVIDER_HOLD_HOURS } from '@/lib/provider/hold-hours'
import type { ContentForm } from '@/lib/prf/experience-content-form'
import type { CancellationPolicy, DiscountRule } from '@/lib/prf/experience-terms'
import './experience-form.css'

export interface ExperienceFormData {
  name: string; category: string; duration_minutes: number; price_per_person: number; max_participants: number; notice_period_hours: number
  experience_location_address: string; cancellation_rules_text: string; description: string
}
interface Props {
  formData: ExperienceFormData; setFormData: (next: ExperienceFormData) => void; hasActiveBookings: boolean
  images: ExperienceImageItem[]; setImages: (next: ExperienceImageItem[]) => void; setUploading: (busy: boolean) => void
  content: ContentForm; setContent: (next: ContentForm) => void
  slots: SlotLine[]; setSlots: (next: SlotLine[]) => void; slotMode: 'create' | 'edit'
  policy: CancellationPolicy; group: DiscountRule[]; special: DiscountRule[]
  onPolicy: (v: CancellationPolicy) => void; onGroup: (v: DiscountRule[]) => void; onSpecial: (v: DiscountRule[]) => void
  /** Kept in the props for the pages; the design has no "Nghề và làng nghề" box any more. */
  craftLine?: string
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
  const { formData, setFormData, hasActiveBookings: locked } = p
  const set = <K extends keyof ExperienceFormData>(key: K, value: ExperienceFormData[K]) => setFormData({ ...formData, [key]: value })
  const number = (key: 'price_per_person' | 'duration_minutes' | 'max_participants' | 'notice_period_hours') => (event: React.ChangeEvent<HTMLInputElement>) => set(key, Number(event.target.value))
  return <>
    <section className="v3h3-card" aria-labelledby="general-title">
      <SectionHeading id="general-title">Thông tin chung</SectionHeading>
      <label className="v3h3-field"><span className="v3h3-lb">Tên trải nghiệm <Req /></span>
        <input id="experience-field-1" className="v3h3-in" type="text" required placeholder="Bắt đầu bằng việc khách sẽ làm, VD Tự đan giỏ mây" value={formData.name} onChange={e => set('name', e.target.value)} />
      </label>
      <div className="v3h3-field" role="group" aria-labelledby="experience-category-label">
        <span className="v3h3-lb" id="experience-category-label">Loại hoạt động <Req /></span>
        <div className="v3h3-chips">{CATEGORIES.map(item => <ExperienceChip key={item.value} check on={formData.category === item.value} onToggle={() => set('category', item.value)}>{item.label}</ExperienceChip>)}</div>
      </div>
      <ExperienceLocationField value={formData.experience_location_address} locked={locked} onChange={value => set('experience_location_address', value)} />
    </section>

    <ExperienceImagesField images={p.images} onChange={p.setImages} onBusyChange={p.setUploading} />

    <HighlightsCard value={p.content} onChange={p.setContent} />

    <section className="v3h3-card" aria-labelledby="intro-title">
      <SectionHeading id="intro-title">Giới thiệu</SectionHeading>
      <label className="v3h3-field"><span className="v3h3-lb">Mô tả <Req /><span className="v3h3-lb__aside">{formData.description.length}/{DESCRIPTION_COUNTER}</span></span>
        <textarea id="experience-description" className="v3h3-ta" rows={4} required placeholder="Đoàn sẽ làm gì, theo thứ tự nào, mang về gì" value={formData.description} onChange={e => set('description', e.target.value)} />
      </label>
      <SuitableCard value={p.content} onChange={p.setContent} />
    </section>

    <section className="v3h3-card" aria-labelledby="price-title">
      <SectionHeading id="price-title">Giá và ca</SectionHeading>
      <div className="v3h3-grid3">
        <label className="v3h3-field"><span className="v3h3-lb">Giá mỗi khách <Req /></span>
          <input id="experience-field-4" className="v3h3-in" type="number" required min={1} disabled={locked} value={formData.price_per_person} onChange={number('price_per_person')} /></label>
        <label className="v3h3-field"><span className="v3h3-lb">Thời lượng mỗi ca <Req /></span>
          <input id="experience-field-3" className="v3h3-in" type="number" required min={1} disabled={locked} value={formData.duration_minutes} onChange={number('duration_minutes')} /></label>
        <label className="v3h3-field"><span className="v3h3-lb">Tối đa mỗi ca <Req /></span>
          <input id="experience-field-5" className="v3h3-in" type="number" required min={1} disabled={locked} value={formData.max_participants} onChange={number('max_participants')} /></label>
      </div>
      <ExperienceDiscountsField group={p.group} special={p.special} onGroup={p.onGroup} onSpecial={p.onSpecial} disabled={locked} />
      <ExperienceSlotsField slots={p.slots} onChange={p.setSlots} duration={Number(formData.duration_minutes)} mode={p.slotMode} />
    </section>

    <InclusionsCard value={p.content} onChange={p.setContent} />

    <section className="v3h3-card" aria-labelledby="policy-title">
      <SectionHeading id="policy-title">Chính sách</SectionHeading>
      <div className="v3h3-row">Đặt trước ít nhất <input id="experience-field-6" className="v3h3-num" type="number" required min={0} aria-label="Số giờ đặt trước" value={formData.notice_period_hours} onChange={number('notice_period_hours')} /> giờ</div>
      <ExperienceCancellationField policy={p.policy} onPolicy={p.onPolicy} />
      <ChildPolicyField value={p.content} onChange={p.setContent} />
      <div className="v3h3-grid2">
        <div className="v3x-fact"><span>Giữ chỗ chờ thanh toán</span><strong>{PROVIDER_HOLD_HOURS} giờ</strong></div>
        <div className="v3x-fact"><span>Thanh toán</span><strong>Trực tiếp cho xưởng</strong></div>
      </div>
    </section>
  </>
}
