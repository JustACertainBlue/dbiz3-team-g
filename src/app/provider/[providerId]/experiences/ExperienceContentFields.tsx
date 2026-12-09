'use client'
// Screen 32 part A: blocks of the content columns, in the order of mockup 32 (hab-mockup-v3/source/FormTraiNghiem.dc.html).
// Only columns that exist are shown: highlights, suitable_for, group_note, inclusions, guide_languages, extra_info (H11, replaces child_policy).
// H3 (design 07/12): chips for "Rất hợp cho", tags for "Bao gồm"; "Điểm nổi bật" is H2's HighlightsField, placed by the form body.
import React from 'react'
import { SUITABLE_FOR } from '@/lib/explore/vocabulary'
import { type ContentForm } from '@/lib/prf/experience-content-form'
import SectionHeading from '@/app/ui-v3/SectionHeading'
import ExtraInfoField from '@/app/ui-v3/ExtraInfoField'
import { EXPERIENCE_EXTRA_SUGGESTIONS } from '@/lib/prf/extra-info'
import FaqField from '@/app/ui-v3/FaqField'
import { EXPERIENCE_FAQ_SUGGESTIONS } from '@/lib/prf/faq'
import ExperienceChip from './ExperienceChip'
import ExperienceTagInput from './ExperienceTagInput'
import './experience-form.css'

type Props = { value: ContentForm; onChange: (next: ContentForm) => void }

export function SuitableCard({ value, onChange }: Props) {
  const toggle = (term: string) => onChange({ ...value, suitable_for: value.suitable_for.includes(term) ? value.suitable_for.filter(item => item !== term) : [...value.suitable_for, term] })
  return <>
    <div className="v3h3-field" role="group" aria-labelledby="suitable-label"><span className="v3h3-lb" id="suitable-label">Rất hợp cho</span>
      <div className="v3h3-chips">{SUITABLE_FOR.map(term => <ExperienceChip key={term} on={value.suitable_for.includes(term)} onToggle={() => toggle(term)}>{term}</ExperienceChip>)}</div>
    </div>
    <label className="v3h3-field"><span className="v3h3-lb">Phù hợp nhất với</span>
      <input id="group-note" className="v3h3-in" maxLength={120} placeholder="VD: Đoàn gia đình có trẻ từ 8 tuổi" value={value.group_note} onChange={e => onChange({ ...value, group_note: e.target.value })} />
    </label>
  </>
}

const GROUPS: Array<[keyof ContentForm, string]> = [
  ['included', 'Đã gồm trong giá'], ['per_guest', 'Mỗi khách có'], ['trong_buoi', 'Trong buổi trải nghiệm'], ['guide_languages', 'Ngôn ngữ hướng dẫn'],
  ['chup_anh', 'Chụp ảnh, quay phim'], ['luu_y', 'Lưu ý cho đoàn'], ['an_toan', 'An toàn'],
]

export function InclusionsCard({ value, onChange }: Props) {
  return <section className="v3h3-card" aria-labelledby="inc-title">
    <SectionHeading id="inc-title">Bao gồm</SectionHeading>
    {GROUPS.map(([id, label]) => <ExperienceTagInput key={id} id={`inc-${id}`} label={label} value={value[id] as string} onChange={next => onChange({ ...value, [id]: next })} />)}
    <label className="v3h3-check"><input type="checkbox" checked={value.take_home} onChange={e => onChange({ ...value, take_home: e.target.checked })} /> Mỗi khách mang về một sản phẩm tự làm</label>
  </section>
}

/** "Thông tin thêm" in the Chính sách block (design 08/12 02; replaces the fixed "Trẻ em" box). */
export function ExtraInfoPolicyField({ value, onChange, showErrors }: Props & { showErrors?: boolean }) {
  return <ExtraInfoField idPrefix="exp-extra" items={value.extra_info} suggestions={EXPERIENCE_EXTRA_SUGGESTIONS} showErrors={showErrors}
    onChange={rows => onChange({ ...value, extra_info: rows })} />
}

/** "Câu hỏi thường gặp", the last block of the form (design 09/12 09; same component as the workshop profile). */
export function FaqCard({ value, onChange, showErrors }: Props & { showErrors?: boolean }) {
  return <section className="v3h3-card" aria-label="Câu hỏi thường gặp">
    <FaqField idPrefix="exp-faq" items={value.faq} suggestions={EXPERIENCE_FAQ_SUGGESTIONS} target="trải nghiệm" showErrors={showErrors}
      onChange={rows => onChange({ ...value, faq: rows })} />
  </section>
}
