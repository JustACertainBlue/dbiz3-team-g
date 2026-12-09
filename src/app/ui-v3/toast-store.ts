// Toast state outside React so any form can call it right after saving (design 07/12): success hides after 4 s,
// an error stays until closed and may carry a "Thử lại" callback. At most 3 toasts, the oldest is dropped.
export type ToastKind = 'success' | 'error'
export interface ToastItem { id: number; kind: ToastKind; title: string; detail?: string; onRetry?: () => void }
export const SUCCESS_MS = 4000
const MAX = 3

export function createToastStore() {
  let items: ToastItem[] = []
  let next = 1
  const listeners = new Set<() => void>()
  const timers = new Map<number, ReturnType<typeof setTimeout>>()
  const emit = () => listeners.forEach(listener => listener())
  const set = (value: ToastItem[]) => { items = value; emit() }
  function dismiss(id: number) {
    const timer = timers.get(id)
    if (timer) { clearTimeout(timer); timers.delete(id) }
    if (items.some(item => item.id === id)) set(items.filter(item => item.id !== id))
  }
  function push(item: Omit<ToastItem, 'id'>): number {
    const id = next++
    const all = [...items, { ...item, id }]
    const dropped = all.slice(0, Math.max(0, all.length - MAX))
    dropped.forEach(old => { const t = timers.get(old.id); if (t) { clearTimeout(t); timers.delete(old.id) } })
    set(all.slice(-MAX))
    if (item.kind === 'success') timers.set(id, setTimeout(() => dismiss(id), SUCCESS_MS))
    return id
  }
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    getSnapshot: () => items,
    success: (title: string, detail?: string) => push({ kind: 'success', title, detail }),
    error: (title: string, options: { detail?: string; onRetry?: () => void } = {}) => push({ kind: 'error', title, detail: options.detail, onRetry: options.onRetry }),
    dismiss,
    retry(id: number) { const item = items.find(entry => entry.id === id); dismiss(id); item?.onRetry?.() },
  }
}

export const toastStore = createToastStore()
