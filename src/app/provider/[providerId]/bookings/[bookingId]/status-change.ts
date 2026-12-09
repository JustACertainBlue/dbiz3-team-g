// Status change from the workshop booking detail (design 07/12, toast of H1): POST /api/bkg/bookings/[id]/status as before;
// the server still checks every action, this only reports the result in the toast.
export interface ToastApi {
  success(title: string, detail?: string): number
  error(title: string, options?: { detail?: string; onRetry?: () => void }): number
}

const SUCCESS_DETAIL: Record<string, string> = { Booked: 'Đã nhận tiền', Cancelled: 'Đã huỷ đặt chỗ' }

export async function postStatusChange(input: {
  bookingId: string
  body: Record<string, string>
  toast: ToastApi
  onDone: () => void
  fetchImpl?: typeof fetch
}): Promise<boolean> {
  const { bookingId, body, toast, onDone, fetchImpl = fetch } = input
  const retry = () => { void postStatusChange(input) }
  try {
    const response = await fetchImpl(`/api/bkg/bookings/${bookingId}/status`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    const json = await response.json() as { error?: { code: string; message: string } }
    if (!response.ok) {
      toast.error('Chưa lưu được thay đổi', { detail: json.error?.message ?? 'Không đổi được trạng thái.', onRetry: retry })
      return false
    }
    toast.success('Đã lưu thay đổi', SUCCESS_DETAIL[body.target_status])
    onDone()
    return true
  } catch {
    toast.error('Chưa lưu được thay đổi', { detail: 'Không kết nối được máy chủ. Thử lại.', onRetry: retry })
    return false
  }
}
