'use client'
import React, { useState } from 'react'
import RemoveButton from '@/app/ui-v3/RemoveButton'
import './experience-form.css'

// "Bao gồm" row (design 07/12): a label, one tag per item with a ✕, and a dashed box "Gõ rồi Enter". The saved format stays
// one item per line (experience-content-form.ts); this component only turns that text into tags and back.
const toItems = (text: string) => text.split('\n').map(item => item.trim()).filter(Boolean)

export default function ExperienceTagInput({ label, value, onChange, id }: { label: string; value: string; onChange: (next: string) => void; id: string }) {
  const [draft, setDraft] = useState('')
  const items = toItems(value)
  const commit = () => {
    const text = draft.replace(/\s+/g, ' ').trim()
    if (!text) return
    if (!items.includes(text)) onChange([...items, text].join('\n'))
    setDraft('')
  }
  return <div className="v3h3-inc" role="group" aria-labelledby={`${id}-label`}>
    <span className="v3h3-lb" id={`${id}-label`}>{label}</span>
    <div className="v3h3-tags">
      {items.map((item, index) => <span key={`${item}-${index}`} className="v3x-tag">{item}
        <RemoveButton label={`Bỏ mục “${item}”`} onClick={() => onChange(items.filter((_, at) => at !== index).join('\n'))} /></span>)}
      <input className="v3h3-tags__input" aria-label={`Thêm mục: ${label}`} placeholder="Gõ rồi Enter" value={draft} maxLength={200}
        onChange={event => setDraft(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit() } else if (event.key === 'Backspace' && !draft && items.length) onChange(items.slice(0, -1).join('\n')) }}
        onBlur={commit} />
    </div>
  </div>
}
