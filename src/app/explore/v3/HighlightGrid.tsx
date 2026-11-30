'use client'
// "Điểm nổi bật" of the workshop (24/30) and the experience (04/23/33), one component (human review 30/11 #11, pattern
// mau-booking.com/1.png and 2.png). 2 columns, equal-height cells, title and subtitle on one line each. A cell whose text is
// really cut (measured here, in the browser) gets a small arrow and opens a popup with the full text; the others do not.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight, CircleCheck } from 'lucide-react'
import Modal from '@/app/components/ui/Modal'
import { ARROW_SPACE, isClamped } from './highlight-logic'

export interface HighlightItem { title: string; sub?: string }
const useBeforePaint = typeof window === 'undefined' ? useEffect : useLayoutEffect

export default function HighlightGrid({ items }: { items: HighlightItem[] }) {
  const grid = useRef<HTMLDivElement>(null)
  const [cut, setCut] = useState<boolean[]>([])
  const [open, setOpen] = useState<number | null>(null)
  const measure = useCallback(() => {
    const cells = Array.from(grid.current?.querySelectorAll<HTMLElement>('.v3hl__cell') ?? [])
    const next = cells.map(cell => {
      const extra = cell.classList.contains('is-more') ? ARROW_SPACE : 0
      return Array.from(cell.querySelectorAll<HTMLElement>('.v3hl__t, .v3hl__s')).some(line => isClamped({ scrollWidth: line.scrollWidth, clientWidth: line.clientWidth + extra }))
    })
    setCut(previous => previous.length === next.length && previous.every((value, index) => value === next[index]) ? previous : next)
  }, [])
  useBeforePaint(() => {
    measure()
    const observer = typeof ResizeObserver === 'undefined' || !grid.current ? null : new ResizeObserver(measure)
    if (grid.current) observer?.observe(grid.current)
    void document.fonts?.ready.then(measure)
    return () => observer?.disconnect()
  }, [measure, items])
  if (!items.length) return null
  const current = open === null ? null : items[open]
  return <>
    <div ref={grid} className="v3hl">{items.map((item, index) => <div key={item.title} className={cut[index] ? 'v3hl__cell is-more' : 'v3hl__cell'}>
      <span className="v3hl__i" aria-hidden="true"><CircleCheck /></span>
      <span className="v3hl__x"><b className="v3hl__t">{item.title}</b>{item.sub && <span className="v3hl__s">{item.sub}</span>}</span>
      {cut[index] && <button type="button" className="v3hl__more" aria-label={`Xem đầy đủ: ${item.title}`} aria-haspopup="dialog" onClick={() => setOpen(index)}><ChevronRight aria-hidden="true" /></button>}
    </div>)}</div>
    {current && <Modal open onClose={() => setOpen(null)} title={current.title} icon={<CircleCheck />} width={560}>{current.sub && <p className="v3hl__full">{current.sub}</p>}</Modal>}
  </>
}
