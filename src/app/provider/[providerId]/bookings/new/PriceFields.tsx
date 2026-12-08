'use client'
// "Giá đã thống nhất" fields shared by screen 35 create and edit (Xưởng B #3): price per guest, "Giảm giá (%)" (whole number 0–100) and the
// total they give. The server recomputes the total from the same two values; the number shown here is only a preview.
import React from 'react'
import { adjustmentLine } from '@/lib/booking/display'
import { agreedTotal, ruleDiscountPct } from '@/lib/booking/agreed-price'
import { priceBreakdown, type DiscountRule } from '@/lib/booking/group-price'
import ExperienceUnitInput from '@/app/ui-v3/ExperienceUnitInput'

const vnd = (value: number) => `${value.toLocaleString('vi-VN')} ₫`

/** Price per guest as a whole number of đồng (Xưởng H8): a stored fraction shows rounded down. */
export const wholePerGuest = (value: number): string => String(Math.floor(value))

/** The discount typed as a whole number 0–100, or null. */
export const parseDiscount = (text: string): number | null => /^\d{1,3}$/.test(text.trim()) && Number(text) <= 100 ? Number(text) : null

/** Preview total, or null while a field is empty / out of range / gives 0. */
export function previewTotal(perGuest: string, guests: number, discount: string): number | null {
  const each = Number(perGuest), pct = parseDiscount(discount)
  if (!(each > 0) || !(guests > 0) || pct === null) return null
  const total = agreedTotal(each, guests, pct)
  return total > 0 ? total : null
}

export default function PriceFields({ perGuest, onPerGuest, discount, onDiscount, guests, listPrice, rules, perGuestHelp }: {
  perGuest: string; onPerGuest: (value: string) => void; discount: string; onDiscount: (value: string) => void
  guests: number; listPrice: number; rules: readonly DiscountRule[]; perGuestHelp?: string
}) {
  const total = previewTotal(perGuest, guests, discount)
  const shown = total !== null ? priceBreakdown({ perGuest: listPrice, guests, agreedTotal: total, rules }) : null
  const pct = parseDiscount(discount)
  const rulePct = guests > 0 ? ruleDiscountPct(guests, rules) : 0
  return <div className="v3b-row">
    <div className="v3b-f"><label htmlFor="pp">Giá mỗi khách <span className="v3b-req">*</span></label>
      <ExperienceUnitInput id="pp" unit="₫" value={Math.trunc(Number(perGuest)) || 0} onValue={value => onPerGuest(value > 0 ? String(value) : '')} />
      {perGuestHelp && <p className="v3b-help">{perGuestHelp}</p>}</div>
    <div className="v3b-f"><label htmlFor="dc">Giảm giá (%) <span className="v3b-req">*</span></label>
      <input id="dc" type="number" inputMode="numeric" min={0} max={100} step={1} value={discount} onChange={event => onDiscount(event.target.value)} aria-invalid={pct === null ? true : undefined} required />
      {pct === null && discount !== '' ? <p className="v3b-note v3b-note--err" role="alert">Nhập số nguyên từ 0 đến 100</p>
        : <p className="v3b-help">{rulePct > 0 ? `Quy tắc giảm giá đoàn của trải nghiệm: ${rulePct}%.` : 'Trải nghiệm chưa có giảm giá đoàn cho số khách này.'}</p>}</div>
    <div className="v3b-f"><span className="v3b-lab">Tổng</span><p className="v3b-total">{total !== null ? vnd(total) : '—'}</p>
      {shown && <>
        {shown.discount > 0 && <p className="v3b-help">{shown.strike ? <><s className="v3b-old">{vnd(shown.listTotal)}</s> · </> : ''}giảm {shown.discountPct}% {shown.agreedDiscount ? 'theo thoả thuận' : 'giá đoàn'} (− {vnd(shown.discount)})</p>}
        {shown.discount === 0 && shown.strike && <p className="v3b-help"><s className="v3b-old">{vnd(shown.listTotal)}</s></p>}
        {shown.adjustment !== 0 && <p className="v3b-help">{adjustmentLine(shown.adjustment)}</p>}
      </>}
    </div>
  </div>
}
