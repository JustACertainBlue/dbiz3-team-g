'use client'
import React, { useSyncExternalStore } from 'react'
import { Check, X } from 'lucide-react'
import { toastStore, type ToastItem } from './toast-store'
import './toast.css'

// Toast area, mounted once in the root layout. Forms call useToast().success(...) / .error(..., { onRetry }) after saving.
export function useToast() {
  return { success: toastStore.success, error: toastStore.error, dismiss: toastStore.dismiss }
}

export function ToastView({ toasts, onDismiss, onRetry }: { toasts: readonly ToastItem[]; onDismiss: (id: number) => void; onRetry: (id: number) => void }) {
  if (toasts.length === 0) return null
  return <div className="v3x-toasts">
    {toasts.map(toast => <div key={toast.id} className={`v3x-toast v3x-toast--${toast.kind}`} role={toast.kind === 'error' ? 'alert' : 'status'}>
      <span className="v3x-toast__mark" aria-hidden="true">{toast.kind === 'success' ? <Check size={16} strokeWidth={2.2} /> : <span style={{ fontWeight: 700 }}>!</span>}</span>
      <div className="v3x-toast__body">
        <strong className="v3x-toast__title">{toast.title}</strong>
        {toast.detail ? <span className="v3x-toast__detail">{toast.detail}</span> : null}
        {toast.kind === 'error' && toast.onRetry ? <button type="button" className="v3x-toast__retry" onClick={() => onRetry(toast.id)}>Thử lại</button> : null}
      </div>
      <button type="button" className="v3x-toast__close" aria-label="Đóng thông báo" onClick={() => onDismiss(toast.id)}><X aria-hidden="true" size={16} strokeWidth={2} /></button>
    </div>)}
  </div>
}

const NONE: readonly ToastItem[] = []

export default function ToastProvider({ children }: { children: React.ReactNode }) {
  const toasts = useSyncExternalStore(toastStore.subscribe, toastStore.getSnapshot, () => NONE)
  return <>{children}<ToastView toasts={toasts} onDismiss={toastStore.dismiss} onRetry={toastStore.retry} /></>
}
