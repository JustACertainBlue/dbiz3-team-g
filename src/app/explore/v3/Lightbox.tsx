'use client'
// Lightbox of the shared gallery (human review 30/11 #9): one image at a time, previous / next, closed with ✕, Escape or
// a click on the dark background. Focus goes to ✕ on open and back to the tile on close; Tab stays inside.
import React, { useEffect, useRef } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { variantSrc, variantSrcSet, type ImageRef } from '@/lib/prf/media-urls'
import { lightboxKey, stepIndex } from './gallery-nav'

export default function Lightbox({ images, index, alt, onClose, onIndex }: { images: ImageRef[]; index: number; alt: string; onClose: () => void; onIndex: (index: number) => void }) {
  const root = useRef<HTMLDivElement>(null)
  const state = useRef({ index, count: images.length, onClose, onIndex })
  state.current = { index, count: images.length, onClose, onIndex }
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    root.current?.querySelector<HTMLElement>('.v3lb__close')?.focus()
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function onKey(event: KeyboardEvent) {
      const action = lightboxKey(event.key, state.current.index, state.current.count)
      if (action) { event.preventDefault(); if (action.type === 'close') state.current.onClose(); else state.current.onIndex(action.index) }
      else if (event.key === 'Tab') {
        const focusable = Array.from(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])
        const first = focusable[0], last = focusable[focusable.length - 1]
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; previous?.focus?.() }
  }, [])
  const image = images[index]
  if (!image) return null
  const backdrop = (event: React.MouseEvent) => { if (event.target === event.currentTarget) onClose() }
  return <div ref={root} className="v3lb" role="dialog" aria-modal="true" aria-label="Xem ảnh" onClick={backdrop}>
    <button type="button" className="v3lb__close" aria-label="Đóng" onClick={onClose}><X aria-hidden="true" /></button>
    <div className="v3lb__stage" onClick={backdrop}>
      {images.length > 1 && <button type="button" className="v3lb__nav v3lb__nav--prev" aria-label="Ảnh trước" disabled={index <= 0} onClick={() => onIndex(stepIndex(index, -1, images.length))}><ChevronLeft aria-hidden="true" /></button>}
      <img key={image.url} className="v3lb__img" src={variantSrc(image.url, 1600)} srcSet={variantSrcSet(image.url) ?? undefined} sizes="100vw" alt={`${alt}, ảnh ${index + 1}`} />
      {images.length > 1 && <button type="button" className="v3lb__nav v3lb__nav--next" aria-label="Ảnh sau" disabled={index >= images.length - 1} onClick={() => onIndex(stepIndex(index, 1, images.length))}><ChevronRight aria-hidden="true" /></button>}
    </div>
    <p className="v3lb__count" aria-live="polite">{`${index + 1} / ${images.length}`}</p>
  </div>
}
