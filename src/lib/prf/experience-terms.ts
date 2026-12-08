export type CancellationPolicy = { rules: Array<{ threshold_hours: number; fee_percentage: number }>; notes?: string; [key: string]: unknown }
export type DiscountRule = { pax_threshold: number; discount_percentage: number }
export function cancellationPatch(initial: CancellationPolicy, current: CancellationPolicy) {
  return JSON.stringify(initial) === JSON.stringify(current) ? {} : { cancellation_policy: current }
}
export function readCancellationPolicy(value: unknown): CancellationPolicy {
  let parsed: unknown = value
  if (typeof value === 'string') { try { parsed = JSON.parse(value) } catch { return { rules: [], notes: value } } }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { rules: [] }
  const object = parsed as Record<string, unknown>
  return { ...object, rules: Array.isArray(object.rules) ? object.rules as CancellationPolicy['rules'] : [], notes: typeof object.notes === 'string' ? object.notes : '' }
}
export function cancellationLines(value: unknown): string[] {
  const policy = readCancellationPolicy(value)
  const lines = policy.rules.map(rule => `Báo trước ${rule.threshold_hours} giờ: phí hủy ${rule.fee_percentage}%`)
  if (policy.before_hours !== undefined) lines.push(`Báo trước ${policy.before_hours} giờ${policy.refund_percent !== undefined ? `: hoàn ${policy.refund_percent}%` : ''}`)
  if (policy.notes) lines.push(policy.notes)
  return lines
}

// Screen 32 asks for the refund ("Báo trước [ ] giờ, hoàn [ ] %"); spec-PRF FR-006 stores the fee. The public page already shows
// refund = 100 − fee (explore/v3-detail.ts), so the two always complement each other: fee = 100 − refund.
const round2 = (value: number) => Math.round(value * 100) / 100
export const policyRefund = (rule: CancellationPolicy['rules'][number]): number => round2(Math.min(100, Math.max(0, 100 - Number(rule.fee_percentage))))
export function policyWithRefund(policy: CancellationPolicy, index: number, refund: number): CancellationPolicy {
  const fee = round2(100 - Math.min(100, Math.max(0, Number(refund) || 0)))
  return { ...policy, rules: policy.rules.map((rule, at) => at === index ? { ...rule, fee_percentage: fee } : rule) }
}
