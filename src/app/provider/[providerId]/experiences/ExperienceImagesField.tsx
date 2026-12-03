'use client'

// EXP069 / EXP070 image field (slice B). The Provider picks image files; the browser reads their
// type, size and dimensions and checks BR-008 before sending. Uploads use the private media endpoint;
// the API persists bytes privately and returns the durable media URL. Removing the last image of a category is disabled (BR-015).

import React, { useState } from 'react'
import { useParams } from 'next/navigation'
import { TrashIcon, UploadIcon } from './ExperienceIcons'
import {
  EXPERIENCE_IMAGE_CATEGORIES,
  canRemoveImage,
  imageMetadataError,
} from '@/lib/prf/experience-images'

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
}

/** API payload: kept images by file_id, new uploads with their metadata. */
export function toImagesPayload(images: ExperienceImageItem[]) {
  return images.map(image => image.file_id
    ? { file_id: image.file_id }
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

const mb = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`

export default function ExperienceImagesField({
  images,
  onChange,
  onBusyChange,
}: {
  images: ExperienceImageItem[]
  onChange: (images: ExperienceImageItem[]) => void
  onBusyChange?: (busy:boolean)=>void
}) {
  const params=useParams<{providerId:string}>()
  const [uploading,setUploading]=useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const addFile = async (category: string, file: File | undefined) => {
    if (!file) return
    setError(null)
    let dimensions = { width: 0, height: 0 }
    try {
      dimensions = await readDimensions(file)
    } catch {
      setError(`${file.name}: không đọc được ảnh (JPG/JPEG/PNG/WEBP).`)
      return
    }
    const item: ExperienceImageItem = {
      url: `upload://${crypto.randomUUID()}/${encodeURIComponent(file.name)}`,
      file_name: file.name,
      category,
      media_type: file.type,
      file_size_bytes: file.size,
      width_px: dimensions.width,
      height_px: dimensions.height,
    }
    const reason = imageMetadataError(item)
    if (reason) {
      setError(`${file.name}: ${reason}`)
      return
    }
    setUploading(true);onBusyChange?.(true)
    try {
      const form=new FormData(); form.set('file',file); form.set('provider_id',params.providerId)
      const response=await fetch('/api/prf/media',{method:'POST',body:form}); const data=await response.json()
      if(!response.ok)throw new Error(data.error)
      onChange([...images,{...data,file_id:undefined,category,previewUrl:data.url}])
    } catch(cause){setError(cause instanceof Error?cause.message:'Không thể tải ảnh.')} finally{setUploading(false);onBusyChange?.(false)}
  }

  const LAST_IMAGE = 'Không xoá được: mỗi nhóm ảnh cần ít nhất một ảnh.'
  const remove = (index: number) => {
    // aria-disabled (not disabled): the button can still be focused and pressed, so the reason is shown on hover, focus and press.
    if (!canRemoveImage(images, index)) { setNotice(LAST_IMAGE); return }
    setNotice(null)
    onChange(images.filter((_, i) => i !== index))
  }

  return (
    <div className="pv3-images">
      <p className="prf-field-helper">JPG/JPEG/PNG/WEBP, tối đa 10 MB, tối thiểu 1280×720. Mỗi nhóm cần ít nhất một ảnh.</p>
      {error && <div role="alert" className="pv3-images__error">{error}</div>}
      {notice && <div role="status" className="pv3-images__notice">{notice}</div>}
      {uploading && <p role="status" className="prf-field-helper">Đang tải ảnh…</p>}
      {EXPERIENCE_IMAGE_CATEGORIES.map(category => {
        const inputId = `image-${category.value}`
        return <div key={category.value} className="prf-field-group">
          <span className="prf-label" id={`${inputId}-label`}>{category.label} *</span>
          <ul className="pv3-images__list">
            {images.map((image, index) => image.category !== category.value ? null : (
              <li key={image.file_id ?? image.url} className="pv3-images__item">
                {(image.previewUrl || image.url?.startsWith('/api/prf/media/'))
                  ? <img src={image.previewUrl || image.url} alt="" className="pv3-images__thumb" />
                  : <span aria-hidden="true" className="pv3-images__thumb pv3-images__thumb--empty" />}
                <span className="pv3-images__meta"><b>{image.file_name}</b><span>{image.width_px}×{image.height_px} · {mb(image.file_size_bytes)}</span></span>
                <button type="button" className="pv3-iconbtn pv3-iconbtn--danger" aria-label={`Xoá ảnh ${image.file_name}`}
                  aria-disabled={canRemoveImage(images, index) ? undefined : true} title={canRemoveImage(images, index) ? 'Xoá ảnh' : LAST_IMAGE} onClick={() => remove(index)}><TrashIcon /></button>
              </li>
            ))}
          </ul>
          <input id={inputId} type="file" className="pv3-upload__input" disabled={uploading} aria-labelledby={`${inputId}-label`} accept="image/jpeg,image/png,image/webp"
            onChange={e => { void addFile(category.value, e.target.files?.[0]); e.target.value = '' }} />
          <label className={`pv3-upload${uploading ? ' pv3-upload--busy' : ''}`} htmlFor={inputId}
            onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (!uploading) void addFile(category.value, e.dataTransfer.files?.[0]) }}><UploadIcon />Tải ảnh lên<span className="pv3-upload__hint">Kéo thả ảnh vào đây hoặc bấm để chọn</span></label>
        </div>
      })}
    </div>
  )
}
