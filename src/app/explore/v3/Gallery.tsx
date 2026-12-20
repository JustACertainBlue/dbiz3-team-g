// Shared gallery of 03, 04/23 and 24 (human review 2026-11-19, second round): never an empty tile.
// 5+ images: 1 large + 2×2, the fifth tile says "+N ảnh"; 4: 1 large + one wide on top right and 2 below;
// 3: 1 large + 2 stacked; 2: two halves; 1: one full; 0: nothing.
// Step 2B: landscape images come first (stable), so the large tile gets a landscape image when there is one; tile 1 is the
// page's LCP image, the other tiles are eager with fetchpriority=low.
// H17 (decision 09/12): `keepOrder` shows the images as given, so the large tile is the main image the owner chose (experience
// detail and preview: the experience's first photo; workshop pages: the workshop form's cover), also when it is portrait.
import React from 'react'
import { landscapeFirst, type ImageRef } from '@/lib/prf/media-urls'
import GalleryView from './GalleryView'
import { gallerySizes } from './gallery-sizes'

export { landscapeFirst, gallerySizes }

export default function Gallery({ images, alt, className, maxWidth = 1100, keepOrder = false }: { images: ImageRef[]; alt: string; className?: string; maxWidth?: number; keepOrder?: boolean }) {
  if (!images.length) return null
  return <GalleryView images={keepOrder ? images : landscapeFirst(images)} alt={alt} className={className} maxWidth={maxWidth} />
}
