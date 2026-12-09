'use client'

import { useEffect } from 'react'
import { useToast } from '@/app/ui-v3/Toast'

// /edit of a booking that is no longer "Chờ thanh toán" redirects here with ?edit=blocked: explain once, then drop the marker from the address.
export default function EditBlockedNotice() {
  const toast = useToast()
  useEffect(() => {
    const url = new URL(window.location.href)
    if (url.searchParams.get('edit') !== 'blocked') return
    toast.error('Không sửa được đặt chỗ', { detail: 'Chỉ sửa được khi đặt chỗ đang chờ thanh toán.' })
    url.searchParams.delete('edit')
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
  }, [toast])
  return null
}
