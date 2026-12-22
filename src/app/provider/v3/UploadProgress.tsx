import React from 'react'
import './upload-progress.css'

/** "Đang tải ảnh 2/5…" with a bar while a batch uploads (one request per photo); nothing when `progress` is null. */
export default function UploadProgress({ progress }: { progress: { done: number; total: number } | null }) {
  if (!progress) return null
  return <div role="status" className="v3x-upload-progress">
    <span>Đang tải ảnh {`${Math.min(progress.done + 1, progress.total)}/${progress.total}…`}</span>
    <progress max={progress.total} value={progress.done} aria-label="Tiến trình tải ảnh" />
  </div>
}
