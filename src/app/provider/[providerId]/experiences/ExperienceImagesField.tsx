'use client'

// EXP069 / EXP070 image field, design 07/12: ONE grid for all photos. Each tile has the group in a small select (bottom left), a white ✕
// (top right) and "Ảnh chính" on the first one. The browser reads type, size and dimensions and checks BR-008 before sending; uploads use the
// private media endpoint (the API persists the bytes privately and returns the durable media URL). Removing the last photo of a group is
// refused (BR-015), and the check line turns a group red while it has no photo (BR-009; the pages stop the save). The order of the grid is
// the order saved (display_order), so dragging a tile changes which photo is "Ảnh chính".
// H17 (decision 09/12): a photo that cannot be shown (flagged by the API, a URL the form cannot preview, or a failed load in the
// browser) is a clear "Ảnh không tải được" tile; its ✕ always removes it, even as the last photo of its group (the check line then
// turns that group red and the page stops the save until a replacement is added).

import React, { useRef, useState } from 'react'
import { useParams } from 'next/navigation'
import AddButton from '@/app/ui-v3/AddButton'
import RemoveButton from '@/app/ui-v3/RemoveButton'
import SectionHeading from '@/app/ui-v3/SectionHeading'
import Select from '@/app/ui-v3/Select'
import { EXPERIENCE_IMAGE_CATEGORIES, canRemoveImage, imageMetadataError, missingCategories } from '@/lib/prf/experience-images'
import './experience-form.css'
import { userMessage } from '@/lib/prf/user-message'

export interface ExperienceImageItem {
  file_id?: string
  url?: string
  file_name: string
  category: string
  media_type: string
  file_size_bytes: number
  width_px: number
  height_px: number
  previewUrl?: string
  /** H17: the public pages cannot show this file (GET /api/prf/experience/[id]); the form draws an error tile with a working ✕. */
  broken?: boolean
}

/** API payload: kept images by file_id, new uploads with their metadata. */
export function toImagesPayload(images: ExperienceImageItem[]) {
  return images.map(image => image.file_id
    ? { file_id: image.file_id, category: image.category }
    : {
        url: image.url, file_name: image.file_name, category: image.category, media_type: image.media_type,
        file_size_bytes: image.file_size_bytes, width_px: image.width_px, height_px: image.height_px,
      })
}

async function readDimensions(file: File): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(file)
  const size = { width: bitmap.width, height: bitmap.height }
  bitmap.close()
  return size
}

// Names of the design (short); the stored values are the three of the data model.
const GROUP_NAMES: Record<string, string> = { Activity: 'Hoạt động', Space: 'Không gian', Product: 'Sản phẩm' }
const LAST_IMAGE = 'Không xoá được: mỗi nhóm ảnh cần ít nhất một ảnh.'

export default function ExperienceImagesField({ images, onChange, onBusyChange }: {
  images: ExperienceImageItem[]
  onChange: (images: ExperienceImageItem[]) => void
  onBusyChange?: (busy: boolean) => void
}) {
  const params = useParams<{ providerId: string }>()
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dropFiles, setDropFiles] = useState(false)
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set())
  const fileInput = useRef<HTMLInputElement>(null)
  const latest = useRef(images)
  latest.current = images

  const addFiles = async (files: File[]) => {
    if (files.length === 0) return
    setError(null)
    setUploading(true); onBusyChange?.(true)
    try {
      for (const file of files) {
        let dimensions = { width: 0, height: 0 }
        try { dimensions = await readDimensions(file) } catch { setError(`${file.name}: không đọc được ảnh (JPG/JPEG/PNG/WEBP).`); continue }
        const item: ExperienceImageItem = {
          url: `upload://${crypto.randomUUID()}/${encodeURIComponent(file.name)}`, file_name: file.name,
          category: '', media_type: file.type, file_size_bytes: file.size, width_px: dimensions.width, height_px: dimensions.height,
        }
        const reason = imageMetadataError(item)
        if (reason) { setError(`${file.name}: ${reason}`); continue }
        try {
          const form = new FormData(); form.set('file', file); form.set('provider_id', params.providerId)
          const response = await fetch('/api/prf/media', { method: 'POST', body: form }); const data = await response.json()
          if (!response.ok) throw new Error(userMessage(data.error, 'Chưa tải được ảnh.'))
          // The new photo starts in the first group that has none yet, else in "Hoạt động"; the select on the tile changes it.
          const category = missingCategories(latest.current)[0] ?? EXPERIENCE_IMAGE_CATEGORIES[0].value
          onChange([...latest.current, { ...data, file_id: undefined, category, previewUrl: data.url }])
        } catch (cause) { setError(cause instanceof Error ? cause.message : 'Không thể tải ảnh.') }
      }
    } finally { setUploading(false); onBusyChange?.(false) }
  }

  const srcOf = (image: ExperienceImageItem) => image.previewUrl || (image.url?.startsWith('/api/prf/media/') || /^https?:\/\//.test(image.url ?? '') ? image.url : undefined)
  const isBroken = (image: ExperienceImageItem) => Boolean(image.broken) || !srcOf(image) || failed.has(image.file_id ?? image.url ?? '')
  const remove = (index: number) => {
    // aria-disabled (not disabled): the button can still be focused and pressed, so the reason shows on hover, focus and press.
    if (!isBroken(images[index]) && !canRemoveImage(images, index)) { setError(LAST_IMAGE); return }
    setError(null)
    onChange(images.filter((_, i) => i !== index))
  }
  const regroup = (index: number, category: string) => onChange(images.map((image, i) => i === index ? { ...image, category } : image))
  const move = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0) return
    const next = [...images]; const [item] = next.splice(from, 1); next.splice(to, 0, item)
    onChange(next)
  }
  const hasFiles = (event: React.DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files')

  const missing = missingCategories(images)
  return <section className="v3h3-card" aria-labelledby="images-title">
    <SectionHeading id="images-title" action={<AddButton disabled={uploading} onClick={() => fileInput.current?.click()}>Thêm ảnh</AddButton>}>Ảnh</SectionHeading>
    <div className="v3h3-checks">
      {EXPERIENCE_IMAGE_CATEGORIES.map(category => {
        const count = images.filter(image => image.category === category.value).length
        const name = GROUP_NAMES[category.value]
        return <span key={category.value} className={`v3x-check${missing.includes(category.value) ? ' v3x-check--miss' : ''}`}>{count > 0 ? `✓ ${name} ${count}` : `${name} ${count}`}</span>
      })}
      <span className="v3h3-hint">(Mỗi nhóm cần ít nhất 1 ảnh)</span>
    </div>
    {error && <div role="alert" className="v3h3-photo-error">{error}</div>}
    <input ref={fileInput} type="file" className="v3h3-photo-file" aria-label="Chọn ảnh" tabIndex={-1} multiple accept="image/jpeg,image/png,image/webp"
      onChange={event => { void addFiles(Array.from(event.target.files ?? [])); event.target.value = '' }} />
    <div className={`v3h3-grid-photos${dropFiles ? ' v3h3-grid-photos--drop' : ''}`}
      onDragOver={event => { if (hasFiles(event)) { event.preventDefault(); setDropFiles(true) } }}
      onDragLeave={() => setDropFiles(false)}
      onDrop={event => { setDropFiles(false); if (hasFiles(event)) { event.preventDefault(); if (!uploading) void addFiles(Array.from(event.dataTransfer.files)) } }}>
      {images.map((image, index) => {
        const broken = isBroken(image)
        const removable = broken || canRemoveImage(images, index)
        const key = image.file_id ?? image.url ?? ''
        return <div key={key} className={`v3x-photo${dragFrom === index ? ' v3x-photo--drag' : ''}${broken ? ' v3x-photo--broken' : ''}`} draggable
          onDragStart={event => { setDragFrom(index); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', String(index)) }}
          onDragOver={event => { if (dragFrom !== null && !hasFiles(event)) event.preventDefault() }}
          onDrop={event => { if (dragFrom !== null && !hasFiles(event)) { event.preventDefault(); event.stopPropagation(); move(dragFrom, index) } setDragFrom(null) }}
          onDragEnd={() => setDragFrom(null)}>
          {broken
            ? <span className="v3x-photo__broken" role="img" aria-label={`Ảnh không tải được: ${image.file_name}`}>Ảnh không tải được</span>
            : <img src={srcOf(image)} alt="" draggable={false} onError={() => setFailed(previous => new Set(previous).add(key))} />}
          {index === 0 ? <span className="v3x-photo__main">Ảnh chính</span> : null}
          <RemoveButton variant="onImage" label="Xoá ảnh" aria-disabled={removable ? undefined : true} tooltip={removable ? undefined : LAST_IMAGE} onClick={() => remove(index)} />
          <span className="v3x-photo__group">
            <Select size="sm" aria-label="Nhóm ảnh" value={image.category} onChange={event => regroup(index, event.target.value)}>
              {EXPERIENCE_IMAGE_CATEGORIES.map(category => <option key={category.value} value={category.value}>{GROUP_NAMES[category.value]}</option>)}
            </Select>
          </span>
        </div>
      })}
    </div>
    <p className="v3h3-hint">JPEG, PNG, WEBP; tối thiểu 1280×720, tối đa 10 MB. Bấm + hoặc kéo thả ảnh vào đây; kéo để đổi thứ tự.</p>
  </section>
}
