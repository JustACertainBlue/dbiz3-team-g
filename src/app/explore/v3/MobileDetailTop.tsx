'use client'

// Experience detail on phones (approved mobile mockup, 01/01): back and share float over the photo. Hidden from 768 px.
import React from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import ShareButton from './ShareButton'

export default function MobileDetailTop({ title, fallback }: { title: string; fallback: string }) {
  const router = useRouter()
  // Back to the results with their filters; a link opened in a new tab has nothing to go back to and opens the list.
  const back = () => { if (window.history.length > 1) router.back(); else router.push(fallback) }
  return <div className="m-float m-only">
    <button type="button" className="v3d-share" aria-label="Quay lại" onClick={back}><ArrowLeft aria-hidden="true" /></button>
    <ShareButton title={title} />
  </div>
}
