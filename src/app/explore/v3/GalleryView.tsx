'use client'
// Tiles of the shared gallery. A tile whose image fails to load is dropped and the rest re-flow (1-5 tiles); when none is
// left the whole block disappears: never an empty tile (D27, human decisions 2026-11-19 and 2026-11-21).
import React, { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ImageRef } from '@/lib/prf/media-urls'
import CoverImage from './CoverImage'
import { gallerySizes } from './gallery-sizes'
import Lightbox from './Lightbox'

export default function GalleryView({ images, alt, className, maxWidth }: { images: ImageRef[]; alt: string; className?: string; maxWidth: number }) {
  const [gone, setGone] = useState<string[]>([])
  const [at, setAt] = useState(0) // phones: the strip is swiped, one photo at a time; 0 until the page runs in the browser
  useEffect(() => { setAt(1) }, [])
  const [open, setOpen] = useState<number | null>(null)
  const drop = useCallback((url: string) => setGone(list => list.includes(url) ? list : [...list, url]), [])
  const usable = images.filter(image => !gone.includes(image.url))
  if (!usable.length) return null
  const shown = usable.slice(0, 5)
  const more = usable.length - shown.length
  return <>
  {at > 0 && shown.length > 1 && <span className="m-gcount m-only" aria-hidden="true">{at}/{shown.length}</span>}
  <div className={`v3g v3g--n${shown.length}${className ? ` ${className}` : ''}`} onScroll={event => { const box = event.currentTarget; setAt(Math.round(box.scrollLeft / Math.max(1, box.clientWidth)) + 1) }}>
    {shown.map((image, index) => <div key={`${image.url}-${index}`} className={`v3g__t v3g__t${index + 1}`}>
      <CoverImage image={image} hideEmpty onNone={() => drop(image.url)} alt={index === 0 ? alt : ''} sizes={gallerySizes(shown.length, index, maxWidth)} priority={index === 0 ? 'lcp' : 'low'} />
      <button type="button" className="v3g__open" aria-label={`Xem ảnh ${index + 1} trong ${usable.length}`} aria-haspopup="dialog" onClick={() => setOpen(index)} />
      {index === shown.length - 1 && more > 0 && <span className="v3d-more">+{more} ảnh</span>}
    </div>)}
  </div>
  {open !== null && createPortal(<Lightbox images={usable} index={Math.min(open, usable.length - 1)} alt={alt} onClose={() => setOpen(null)} onIndex={setOpen} />, document.body)}
  </>
}
