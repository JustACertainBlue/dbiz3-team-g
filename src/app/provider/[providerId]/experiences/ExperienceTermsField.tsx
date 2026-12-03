'use client'
import React from 'react'
import type { CancellationPolicy, DiscountRule } from '@/lib/prf/experience-terms'
import { PlusIcon, TrashIcon } from './ExperienceIcons'

// Screen 32: the discounts belong to "Giá & ca", the cancellation rules to "Chính sách của xưởng" (mockup 32), so they are two
// components; the default export still renders both, in the order it always did.
// Groups are plain blocks (role="group" + a title), not <fieldset>/<legend>: a legend inside a grid fieldset was squeezed into a
// one-word column on the edit screen. Styles: provider-v3.css (.pv3-terms).
type Discounts = { group: DiscountRule[]; special: DiscountRule[]; onGroup: (value: DiscountRule[]) => void; onSpecial: (value: DiscountRule[]) => void }
type Cancellation = { policy: CancellationPolicy; onPolicy: (value: CancellationPolicy) => void }

const RemoveButton = ({ label, onClick }: { label: string; onClick: () => void }) => <button type="button" className="pv3-iconbtn pv3-iconbtn--danger" aria-label={label} title={label} onClick={onClick}><TrashIcon /></button>
const AddButton = ({ onClick, children }: { onClick: () => void; children: string }) => <button type="button" className="pv3-addbtn" onClick={onClick}><PlusIcon />{children}</button>

function discounts(id: string, label: string, removeLabel: string, values: DiscountRule[], change: (value: DiscountRule[]) => void) {
  return <div className="pv3-terms__group" role="group" aria-labelledby={id}>
    <h3 className="pv3-terms__title" id={id}>{label} (tùy chọn)</h3>
    {values.map((rule, index) => <div className="pv3-terms__row" key={index}>
      <label className="pv3-terms__field"><span>Từ số khách</span><input className="prf-input" type="number" min={1} required value={rule.pax_threshold} onChange={e => change(values.map((row, i) => i === index ? { ...row, pax_threshold: Number(e.target.value) } : row))} /></label>
      <label className="pv3-terms__field"><span>Giảm giá (%)</span><input className="prf-input" type="number" min={0} max={100} step="0.01" required value={rule.discount_percentage} onChange={e => change(values.map((row, i) => i === index ? { ...row, discount_percentage: Number(e.target.value) } : row))} /></label>
      <RemoveButton label={removeLabel} onClick={() => change(values.filter((_, i) => i !== index))} />
    </div>)}
    <div><AddButton onClick={() => change([...values, { pax_threshold: 1, discount_percentage: 0 }])}>Thêm mức giá</AddButton></div>
  </div>
}

export function ExperienceDiscountsField({ group, special, onGroup, onSpecial }: Discounts) {
  return <section className="pv3-terms">{discounts('terms-group', 'Chiết khấu đoàn', 'Xoá mức chiết khấu đoàn', group, onGroup)}{discounts('terms-special', 'Giá đặc biệt', 'Xoá mức giá đặc biệt', special, onSpecial)}</section>
}

export function ExperienceCancellationField({ policy, onPolicy }: Cancellation) {
  return <section className="pv3-terms"><div className="pv3-terms__group" role="group" aria-labelledby="terms-cancel">
    <h3 className="pv3-terms__title" id="terms-cancel">Chính sách hủy</h3>
    {policy.rules.map((rule, index) => <div className="pv3-terms__row" key={index}>
      <label className="pv3-terms__field"><span>Báo trước (giờ)</span><input className="prf-input" type="number" min={0} required value={rule.threshold_hours} onChange={e => onPolicy({ ...policy, rules: policy.rules.map((row, i) => i === index ? { ...row, threshold_hours: Number(e.target.value) } : row) })} /></label>
      <label className="pv3-terms__field"><span>Phí hủy (%)</span><input className="prf-input" type="number" min={0} max={100} step="0.01" required value={rule.fee_percentage} onChange={e => onPolicy({ ...policy, rules: policy.rules.map((row, i) => i === index ? { ...row, fee_percentage: Number(e.target.value) } : row) })} /></label>
      <RemoveButton label="Xoá quy tắc hủy" onClick={() => onPolicy({ ...policy, rules: policy.rules.filter((_, i) => i !== index) })} />
    </div>)}
    {policy.before_hours !== undefined && <div className="pv3-terms__row">
      <label className="pv3-terms__field"><span>Báo trước (quy tắc hiện có, giờ)</span><input className="prf-input" type="number" min={0} required value={Number(policy.before_hours)} onChange={e => onPolicy({ ...policy, before_hours: Number(e.target.value) })} /></label>
      <label className="pv3-terms__field"><span>Hoàn tiền (%)</span><input className="prf-input" type="number" min={0} max={100} value={Number(policy.refund_percent ?? 0)} onChange={e => onPolicy({ ...policy, refund_percent: Number(e.target.value) })} /></label>
    </div>}
    <div><AddButton onClick={() => onPolicy({ ...policy, rules: [...policy.rules, { threshold_hours: 0, fee_percentage: 0 }] })}>Thêm quy tắc hủy</AddButton></div>
    <label className="pv3-terms__field"><span>Ghi chú</span><textarea className="prf-textarea" value={policy.notes || ''} onChange={e => onPolicy({ ...policy, notes: e.target.value })} /></label>
  </div></section>
}

export default function ExperienceTermsField(props: Discounts & Cancellation) {
  return <><ExperienceCancellationField policy={props.policy} onPolicy={props.onPolicy} /><ExperienceDiscountsField group={props.group} special={props.special} onGroup={props.onGroup} onSpecial={props.onSpecial} /></>
}
