'use client'
import React, { useLayoutEffect, useRef, useState } from 'react'
import AddButton from './AddButton'
import RemoveButton from './RemoveButton'
import {
  EXTRA_INFO_LABEL_MAX, EXTRA_INFO_MAX_ROWS, EXTRA_INFO_VALUE_MAX, extraInfoRowErrors, labelKey, type ExtraInfoItem,
} from '@/lib/prf/extra-info'
import './xuong-controls.css'

// "Thông tin thêm" of the workshop and experience forms (design 08/12 01 + 02): rows of a name box (170 px) and a content box with ✕,
// "+ Thêm thông tin" on the right of the title, and a "Gợi ý:" line of named rows (hidden once present). Items in, items out; rules in
// extra-info.ts. A row's error shows once its boxes were left, or for every row after a save attempt (`showErrors`).
export default function ExtraInfoField({ items, onChange, suggestions, showErrors = false, idPrefix = 'extra', labelExample = 'Trẻ em' }: {
  items: readonly ExtraInfoItem[]; onChange: (items: ExtraInfoItem[]) => void; suggestions: readonly string[]; showErrors?: boolean; idPrefix?: string
  /** VD in the placeholder of the name box (design: "Đỗ xe" on the workshop, "Trẻ em" on the experience). */
  labelExample?: string
}) {
  const [touched, setTouched] = useState<ReadonlySet<number>>(new Set())
  const valueBoxes = useRef<Array<HTMLTextAreaElement | null>>([])
  const full = items.length >= EXTRA_INFO_MAX_ROWS
  // The content box grows with its text (design: one row, at least 44 px high).
  useLayoutEffect(() => { for (const box of valueBoxes.current) if (box) { box.style.height = 'auto'; box.style.height = `${box.scrollHeight + 2}px` } })
  const errors = extraInfoRowErrors(items)
  const touch = (index: number) => setTouched(current => new Set(current).add(index))
  const set = (index: number, key: keyof ExtraInfoItem, value: string) => onChange(items.map((row, i) => i === index ? { ...row, [key]: value } : row))
  const remove = (index: number) => {
    onChange(items.filter((_, i) => i !== index))
    setTouched(current => new Set([...current].filter(i => i !== index).map(i => i > index ? i - 1 : i)))
  }
  const add = (label = '') => {
    if (full) return
    onChange([...items, { label, value: '' }])
    if (label) requestAnimationFrame(() => valueBoxes.current[items.length]?.focus())
  }
  const present = new Set(items.map(row => labelKey(row.label)))
  const offered = full ? [] : suggestions.filter(name => !present.has(labelKey(name)))
  const shown = (index: number) => showErrors || touched.has(index)
  return <div className="v3x-extra">
    <div className="v3x-extra__head">
      <span className="v3x-extra__title" id={`${idPrefix}-title`}>Thông tin thêm</span>
      <span className="v3x-extra__hint">Không bắt buộc</span>
      <AddButton className="v3x-extra__add" disabled={full} title={full ? 'Tối đa 10 mục' : undefined} onClick={() => add()}>Thêm thông tin</AddButton>
    </div>
    {items.map((row, index) => {
      const error = shown(index) ? errors[index] : {}
      return <div key={index} className="v3x-extra__row" role="group" aria-labelledby={`${idPrefix}-title`}>
        <div className="v3x-extra__cell v3x-extra__cell--label">
          <input aria-label="Tên mục" placeholder={`Tên mục, VD ${labelExample}`} maxLength={EXTRA_INFO_LABEL_MAX} aria-invalid={Boolean(error.label)}
            className={`v3x-extra__in v3x-extra__in--label${error.label ? ' v3x-extra__in--bad' : ''}`} value={row.label}
            onChange={event => set(index, 'label', event.target.value)} onBlur={() => touch(index)} />
          {error.label && <span className="v3x-extra__err" role="alert">{error.label}</span>}
        </div>
        <div className="v3x-extra__cell">
          <textarea ref={node => { valueBoxes.current[index] = node }} aria-label="Nội dung" placeholder="Nội dung" rows={1} maxLength={EXTRA_INFO_VALUE_MAX} aria-invalid={Boolean(error.value)}
            className={`v3x-extra__in v3x-extra__ta${error.value ? ' v3x-extra__in--bad' : ''}`} value={row.value}
            onChange={event => set(index, 'value', event.target.value)} onBlur={() => touch(index)} />
          {error.value && <span className="v3x-extra__err" role="alert">{error.value}</span>}
        </div>
        <RemoveButton className="v3x-extra__rm" label="Xoá mục" onClick={() => remove(index)} />
      </div>
    })}
    {offered.length > 0 && <div className="v3x-extra__tips">
      <span className="v3x-extra__tiplb">Gợi ý:</span>
      {offered.map(name => <button key={name} type="button" className="v3x-extra__tip" onClick={() => add(name)}>+ {name}</button>)}
    </div>}
  </div>
}
