'use client'
import React from 'react'
import AddButton from '@/app/ui-v3/AddButton'
import RemoveButton from '@/app/ui-v3/RemoveButton'
import { policyRefund, policyWithRefund, type CancellationPolicy, type DiscountRule } from '@/lib/prf/experience-terms'
import './experience-form.css'

// Screen 32, design 07/12: every rule is one sentence with its numbers in small boxes and a ✕ ("Từ [ ] khách, giảm [ ] %",
// "Báo trước [ ] giờ, hoàn [ ] %"). The "+ Thêm …" button sits on the right of the title row it adds to.
// Discounts belong to "Giá và ca", cancellation to "Chính sách". Special rates only show when there are some (no add button in the design).
type Discounts = { group: DiscountRule[]; special: DiscountRule[]; onGroup: (value: DiscountRule[]) => void; onSpecial: (value: DiscountRule[]) => void; disabled?: boolean }
type Cancellation = { policy: CancellationPolicy; onPolicy: (value: CancellationPolicy) => void }

const num = (value: string) => value === '' ? 0 : Number(value)
// EX-01 (test 20/12): a box holding 0 showed "0", and typing 10 after it gave "010". An empty box now stays empty (0 is
// still what is saved), and a click selects the number so typing replaces it.
const shown = (value: number) => value === 0 ? '' : value

function discounts(id: string, title: string, removeLabel: string, values: DiscountRule[], change: (value: DiscountRule[]) => void, add?: React.ReactNode) {
  return <div className="v3h3-sub" role="group" aria-labelledby={id}>
    <div className="v3h3-lb v3h3-lb--head"><span id={id}>{title}</span>{add ? <span style={{ marginLeft: 'auto' }}>{add}</span> : null}</div>
    {values.map((rule, index) => <div className="v3h3-row" key={index}>
      Từ <input className="v3h3-num" type="number" min={1} required aria-label="Từ số khách" value={shown(rule.pax_threshold)} placeholder="0" onFocus={e => e.currentTarget.select()} onChange={e => change(values.map((row, i) => i === index ? { ...row, pax_threshold: num(e.target.value) } : row))} /> khách, giảm <input className="v3h3-num" type="number" min={0} max={100} step="0.01" required aria-label="Phần trăm giảm" value={shown(rule.discount_percentage)} placeholder="0" onFocus={e => e.currentTarget.select()} onChange={e => change(values.map((row, i) => i === index ? { ...row, discount_percentage: num(e.target.value) } : row))} /> %
      <RemoveButton label={removeLabel} onClick={() => change(values.filter((_, i) => i !== index))} />
    </div>)}
  </div>
}

export function ExperienceDiscountsField({ group, special, onGroup, onSpecial, disabled }: Discounts) {
  return <>
    {discounts('terms-group', 'Giảm giá theo đoàn', 'Xoá mức giảm', group, onGroup, <AddButton disabled={disabled} onClick={() => onGroup([...group, { pax_threshold: 1, discount_percentage: 0 }])}>Thêm mức giảm</AddButton>)}
    {special.length > 0 ? discounts('terms-special', 'Giá đặc biệt', 'Xoá mức giá đặc biệt', special, onSpecial) : null}
  </>
}

export function ExperienceCancellationField({ policy, onPolicy }: Cancellation) {
  // Old rows of the seed are stored as { before_hours, refund_percent } (the refund itself); new rows as { threshold_hours, fee_percentage }.
  const legacy = policy.before_hours !== undefined
  const dropLegacy = () => { const { before_hours: _hours, refund_percent: _refund, ...rest } = policy; onPolicy(rest as CancellationPolicy) }
  return <div className="v3h3-sub" role="group" aria-labelledby="terms-cancel">
    <div className="v3h3-lb v3h3-lb--l v3h3-lb--head"><span id="terms-cancel">Huỷ và hoàn tiền</span>
      <span style={{ marginLeft: 'auto' }}><AddButton onClick={() => onPolicy({ ...policy, rules: [...policy.rules, { threshold_hours: 0, fee_percentage: 0 }] })}>Thêm quy tắc</AddButton></span></div>
    {policy.rules.map((rule, index) => <div className="v3h3-row" key={index}>
      Báo trước <input className="v3h3-num" type="number" min={0} required aria-label="Báo trước, giờ" value={rule.threshold_hours} onChange={e => onPolicy({ ...policy, rules: policy.rules.map((row, i) => i === index ? { ...row, threshold_hours: num(e.target.value) } : row) })} /> giờ, hoàn <input className="v3h3-num" type="number" min={0} max={100} step="0.01" required aria-label="Phần trăm hoàn" value={policyRefund(rule)} onChange={e => onPolicy(policyWithRefund(policy, index, num(e.target.value)))} /> %
      <RemoveButton label="Xoá quy tắc" onClick={() => onPolicy({ ...policy, rules: policy.rules.filter((_, i) => i !== index) })} />
    </div>)}
    {legacy ? <div className="v3h3-row">
      Báo trước <input className="v3h3-num" type="number" min={0} required aria-label="Báo trước, giờ" value={Number(policy.before_hours)} onChange={e => onPolicy({ ...policy, before_hours: num(e.target.value) })} /> giờ, hoàn <input className="v3h3-num" type="number" min={0} max={100} aria-label="Phần trăm hoàn" value={Number(policy.refund_percent ?? 0)} onChange={e => onPolicy({ ...policy, refund_percent: num(e.target.value) })} /> %
      <RemoveButton label="Xoá quy tắc" onClick={dropLegacy} />
    </div> : null}
    <input className="v3h3-in" aria-label="Ghi chú" placeholder="Ghi chú thêm về huỷ và hoàn tiền" maxLength={500} value={policy.notes || ''} onChange={e => onPolicy({ ...policy, notes: e.target.value })} />
  </div>
}
