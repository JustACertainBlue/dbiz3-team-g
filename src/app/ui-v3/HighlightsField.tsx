'use client'
import React, { useState } from 'react'
import { Check } from 'lucide-react'
import IconButton from './IconButton'
import SectionHeading from './SectionHeading'
import { padHighlights, startEditing, viewHighlights, type HighlightItem } from './highlights-logic'
import './xuong-controls.css'

// "Điểm nổi bật" block of the workshop and experience forms (design 07/12): four cells like the public page, a pencil switches to
// editing (title ≤ 80, description ≤ 160), the tick goes back. `prefill` are the values the page computes while nothing is typed:
// they are shown in view mode and filled in on the first edit. The component keeps no profile knowledge: items in, items out.
export default function HighlightsField({ title, items, onChange, prefill = [], titleMax = 80, subMax = 160 }: {
  title: string; items: readonly HighlightItem[]; onChange: (items: HighlightItem[]) => void
  prefill?: ReadonlyArray<Partial<HighlightItem>>; titleMax?: number; subMax?: number
}) {
  const [editing, setEditing] = useState(false)
  const rows = padHighlights(items)
  const set = (index: number, key: keyof HighlightItem, value: string) => onChange(rows.map((row, i) => i === index ? { ...row, [key]: value } : row))
  const begin = () => { const next = startEditing(rows, prefill); if (next.some((row, i) => row !== rows[i])) onChange(next); setEditing(true) }
  const action = editing
    ? <IconButton icon="done" tone="primary" label="Xong" onClick={() => setEditing(false)} />
    : <IconButton icon="edit" label="Sửa điểm nổi bật" onClick={begin} />
  return <section className="v3x-hl" aria-label={title}>
    <SectionHeading action={action}>{title}</SectionHeading>
    <div className="v3x-hl__grid">
      {(editing ? rows : viewHighlights(rows, prefill)).map((row, index) =>
        <div key={index} className="v3x-hl__cell">
          <span className="v3x-hl__tick" aria-hidden="true"><Check size={18} strokeWidth={1.8} /></span>
          {editing
            ? <div className="v3x-hl__edit">
              <input aria-label="Tiêu đề" className="v3x-hl__in v3x-hl__in--title" maxLength={titleMax} value={row.title} onChange={event => set(index, 'title', event.target.value)} />
              <input aria-label="Mô tả ngắn" className="v3x-hl__in" maxLength={subMax} value={row.sub} onChange={event => set(index, 'sub', event.target.value)} />
            </div>
            : <div className="v3x-hl__text"><strong>{row.title}</strong><span>{row.sub}</span></div>}
        </div>)}
    </div>
  </section>
}
