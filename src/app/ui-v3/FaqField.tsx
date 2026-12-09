'use client'
import React, { useState } from 'react'
import { Info } from 'lucide-react'
import AddButton from './AddButton'
import RemoveButton from './RemoveButton'
import { FAQ_A_MAX, FAQ_MAX_ROWS, FAQ_Q_MAX, faqKey, faqRowErrors, type FaqItem } from '@/lib/prf/faq'
import './xuong-controls.css'

// "Câu hỏi thường gặp" of the workshop and experience forms (design 09/12 09-cau-hoi-thuong-gap): numbered rows of a question box and an
// answer box (count …/600) with ✕, "+ Thêm câu hỏi" on the right of the title, a dashed "Chưa có câu hỏi nào" box when empty and a
// "Gợi ý:" line of quick questions (hidden once present). No reorder buttons, no "đã điền sẵn" strip. Items in, items out; rules in faq.ts.
// A row's error shows once its boxes were left, or for every row after a save attempt (`showErrors`).
export default function FaqField({ items, onChange, suggestions, showErrors = false, idPrefix = 'faq', target = 'xưởng/trải nghiệm' }: {
  items: readonly FaqItem[]; onChange: (items: FaqItem[]) => void; suggestions: readonly string[]; showErrors?: boolean; idPrefix?: string
  /** Where the questions show, for the tooltip: "xưởng", "trải nghiệm" or both. */
  target?: string
}) {
  const [touched, setTouched] = useState<ReadonlySet<number>>(new Set())
  const full = items.length >= FAQ_MAX_ROWS
  const errors = faqRowErrors(items)
  const touch = (index: number) => setTouched(current => new Set(current).add(index))
  const set = (index: number, key: keyof FaqItem, value: string) => onChange(items.map((row, i) => i === index ? { ...row, [key]: value } : row))
  const remove = (index: number) => {
    onChange(items.filter((_, i) => i !== index))
    setTouched(current => new Set([...current].filter(i => i !== index).map(i => i > index ? i - 1 : i)))
  }
  const add = (q = '') => {
    if (full) return
    onChange([...items, { q, a: '' }])
    if (q) requestAnimationFrame(() => document.getElementById(`${idPrefix}-a-${items.length}`)?.focus())
  }
  const present = new Set(items.map(row => faqKey(row.q)))
  const offered = full ? [] : suggestions.filter(question => !present.has(faqKey(question))).slice(0, 3)
  const shown = (index: number) => showErrors || touched.has(index)
  const tip = `Hiện ở mục Câu hỏi thường gặp trên trang ${target}, theo thứ tự thêm vào. Tối đa ${FAQ_MAX_ROWS} câu.`
  return <div className="v3x-faq">
    <div className="v3x-faq__head">
      <span className="v3x-faq__title" id={`${idPrefix}-title`}>Câu hỏi thường gặp</span>
      <span className="v3x-faq__tip" title={tip} aria-label={tip}><Info aria-hidden="true" size={16} strokeWidth={2} /></span>
      <span className="v3x-faq__hint">Không bắt buộc</span>
      <AddButton className="v3x-faq__add" disabled={full} title={full ? `Tối đa ${FAQ_MAX_ROWS} câu hỏi` : 'Thêm câu hỏi'} onClick={() => add()}>Thêm câu hỏi</AddButton>
    </div>
    {items.length === 0 && <div className="v3x-faq__empty">
      <strong>Chưa có câu hỏi nào</strong>
      <span>Mục Câu hỏi thường gặp sẽ ẩn trên trang công khai.</span>
    </div>}
    {items.map((row, index) => {
      const error = shown(index) ? errors[index] : {}
      return <div key={index} className="v3x-faq__row" role="group" aria-labelledby={`${idPrefix}-title`}>
        <span className="v3x-faq__no" aria-hidden="true">{index + 1}</span>
        <div className="v3x-faq__cells">
          <label className="v3x-faq__cell"><span className="v3x-faq__lb">Câu hỏi</span>
            <input id={`${idPrefix}-q-${index}`} aria-label={`Câu hỏi ${index + 1}`} placeholder="VD: Xe 45 chỗ vào tới xưởng được không?" maxLength={FAQ_Q_MAX} aria-invalid={Boolean(error.q)}
              className={`v3x-faq__in v3x-faq__in--q${error.q ? ' v3x-faq__in--bad' : ''}`} value={row.q}
              onChange={event => set(index, 'q', event.target.value)} onBlur={() => touch(index)} />
          </label>
          {error.q && <span className="v3x-faq__err" role="alert">{error.q}</span>}
          <label className="v3x-faq__cell"><span className="v3x-faq__lb">Trả lời</span>
            <textarea id={`${idPrefix}-a-${index}`} aria-label={`Trả lời câu ${index + 1}`} rows={2} placeholder="Câu trả lời ngắn gọn, đúng với thực tế của xưởng" maxLength={FAQ_A_MAX} aria-invalid={Boolean(error.a)}
              className={`v3x-faq__in v3x-faq__ta${error.a ? ' v3x-faq__in--bad' : ''}`} value={row.a}
              onChange={event => set(index, 'a', event.target.value)} onBlur={() => touch(index)} />
          </label>
          {error.a && <span className="v3x-faq__err" role="alert">{error.a}</span>}
          <span className="v3x-faq__cnt">{row.a.length}/{FAQ_A_MAX}</span>
        </div>
        <RemoveButton className="v3x-faq__rm" label="Xoá câu hỏi" onClick={() => remove(index)} />
      </div>
    })}
    {offered.length > 0 && <div className="v3x-extra__tips">
      <span className="v3x-extra__tiplb">Gợi ý:</span>
      {offered.map(question => <button key={question} type="button" className="v3x-extra__tip" onClick={() => add(question)}>+ {question}</button>)}
    </div>}
  </div>
}
