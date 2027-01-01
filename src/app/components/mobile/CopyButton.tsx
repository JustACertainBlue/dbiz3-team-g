'use client'

// "Chép" beside a value on phones (approved mobile mockup, 01/01). Hidden from 768 px by mobile-app.css.
import React, { useState } from 'react'
import { Check, Copy } from 'lucide-react'

export async function copyText(text: string, clipboard: { writeText(text: string): Promise<void> } | undefined): Promise<boolean> {
  if (!clipboard) return false
  try { await clipboard.writeText(text); return true } catch { return false }
}

export default function CopyButton({ value, label }: { value: string; /** What is copied, for the accessible name. */ label: string }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle')
  async function copy() {
    setState(await copyText(value, navigator.clipboard) ? 'done' : 'failed')
    setTimeout(() => setState('idle'), 2000)
  }
  return <button type="button" className="m-smallbtn m-only" aria-label={`Chép ${label}`} onClick={copy}>
    {state === 'done' ? <Check aria-hidden="true" size={17} /> : <Copy aria-hidden="true" size={17} />}
    <span aria-live="polite">{state === 'done' ? 'Đã chép' : state === 'failed' ? 'Chưa chép được' : 'Chép'}</span>
  </button>
}
