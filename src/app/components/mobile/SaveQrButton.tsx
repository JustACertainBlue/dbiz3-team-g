'use client'

// "Lưu mã QR" on phones (approved mobile mockup, 01/01): the QR as a PNG, through the share sheet (iOS: "Lưu hình ảnh") when
// the phone can share files, otherwise as a download. Hidden from 768 px by mobile-app.css.
import React, { useState } from 'react'
import { Download } from 'lucide-react'

const SIZE = 720

async function qrPng(src: string): Promise<Blob> {
  const image = new Image()
  image.src = src
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const context = canvas.getContext('2d')!
  context.fillStyle = '#fff'
  context.fillRect(0, 0, SIZE, SIZE)
  context.drawImage(image, 24, 24, SIZE - 48, SIZE - 48)
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('no image')), 'image/png'))
}

export default function SaveQrButton({ src, code }: { src: string; code: string }) {
  const [failed, setFailed] = useState(false)
  async function save() {
    setFailed(false)
    try {
      const file = new File([await qrPng(src)], `ma-qr-${code}.png`, { type: 'image/png' })
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return }
      const url = URL.createObjectURL(file), link = document.createElement('a')
      link.href = url; link.download = file.name; link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (cause) { if ((cause as Error)?.name !== 'AbortError') setFailed(true) } // AbortError: the share sheet was closed
  }
  return <div className="m-saveqr m-only">
    <button type="button" className="m-smallbtn" onClick={save}><Download aria-hidden="true" size={17} />Lưu mã QR</button>
    {failed && <p role="alert" className="v3a-err">Chưa lưu được mã QR. Bạn chụp màn hình giúp nhé.</p>}
  </div>
}
