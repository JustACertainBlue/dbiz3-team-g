'use client'
// Screen 32 part A: blocks of the content columns, in the order of mockup 32 (hab-mockup-v3/source/FormTraiNghiem.dc.html).
// Only columns that exist are shown: highlights, suitable_for, group_note, inclusions, guide_languages, child_policy.
// H3 (design 07/12): chips for "Rất hợp cho", tags for "Bao gồm"; HighlightsCard is replaced in the next commit (H2's HighlightsField).
import React from 'react'
import { SUITABLE_FOR } from '@/lib/explore/vocabulary'
import { HIGHLIGHT_BOXES, type ContentForm } from '@/lib/prf/experience-content-form'
import SectionHeading from '@/app/ui-v3/SectionHeading'
import ExperienceChip from './ExperienceChip'
import ExperienceTagInput from './ExperienceTagInput'
import './experience-form.css'

type Props = { value: ContentForm; onChange: (next: ContentForm) => void }

export function HighlightsCard({ value, onChange }: Props) {
  return <section className="v3h3-card">
    <SectionHeading>Điểm nổi bật của trải nghiệm</SectionHeading>
    <div className="v3h3-grid2">{value.highlights.slice(0, HIGHLIGHT_BOXES).map((box, index) => <div key={index} className="v3h3-field">
      <label className="v3h3-lb" htmlFor={`hl-title-${index}`}>Ô {index + 1} · Tiêu đề</label>
      <input id={`hl-title-${index}`} className="v3h3-in" maxLength={80} placeholder="Tiêu đề ngắn, vd Tự đan mây tre" value={box.title} onChange={e => onChange({ ...value, highlights: value.highlights.map((item, i) => i === index ? { ...item, title: e.target.value } : item) })} />
      <input className="v3h3-in" aria-label={`Ô ${index + 1} · Mô tả`} maxLength={120} placeholder="Một dòng mô tả, vd Có người hướng dẫn từng bước" value={box.sub} onChange={e => onChange({ ...value, highlights: value.highlights.map((item, i) => i === index ? { ...item, sub: e.target.value } : item) })} />
    </div>)}</div>
  </section>
}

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

export function ChildPolicyField({ value, onChange }: Props) {
  return <label className="v3h3-field"><span className="v3h3-lb v3h3-lb--l">Trẻ em</span>
    <input id="child-policy" className="v3h3-in" maxLength={200} value={value.child_policy} onChange={e => onChange({ ...value, child_policy: e.target.value })} />
  </label>
}
