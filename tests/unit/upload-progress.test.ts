/** jade 22/12: uploading several photos on the workshop profile page shows the same counter and bar as the experience form. */
import { readFileSync } from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import UploadProgress from '@/app/provider/v3/UploadProgress'

const html = (progress: { done: number; total: number } | null) => renderToStaticMarkup(React.createElement(UploadProgress, { progress }))
const source = (path: string) => readFileSync(`src/app/provider/[providerId]/${path}`, 'utf8')

describe('upload progress', () => {
  it('counts the photo being sent and is announced to screen readers', () => {
    expect(html({ done: 0, total: 5 })).toContain('Đang tải ảnh 1/5…')
    expect(html({ done: 1, total: 5 })).toMatch(/role="status".*Đang tải ảnh 2\/5….*<progress max="5" value="1" aria-label="Tiến trình tải ảnh">/)
    expect(html({ done: 5, total: 5 })).toContain('Đang tải ảnh 5/5…')
    expect(html(null)).toBe('')
  })
  it.each(['edit/page.tsx', 'experiences/ExperienceImagesField.tsx'])('%s shows it and always clears it when the batch ends', path => {
    expect(source(path)).toContain('<UploadProgress progress={progress} />')
    expect(source(path)).toMatch(/finally \{ setUploading\(false\); setProgress\(null\)/)
  })
  it('the profile page counts at most the photos of one go, none for the certificate, and takes no drop during an upload', () => {
    const page = source('edit/page.tsx')
    expect(page).toContain('Math.min(list.length, MAX_FILES_PER_UPLOAD)')
    expect(page).toContain('if (!isCertificate) setProgress(')
    expect(page).toContain('if (!uploading) void uploadFiles(event.dataTransfer.files)')
  })
})
