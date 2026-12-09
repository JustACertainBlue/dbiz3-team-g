/** UI v3 integration Step 2 item 10: one payment wording on every screen (Agency and Provider): Booked = "Đã thanh toán", On hold = "Chờ thanh toán". */
import { describe, expect, it } from 'vitest'
import { statusLabel } from '@/lib/status-labels'

describe('payment labels', () => {
  it('booking and calendar status labels', () => {
    for (const family of ['booking', 'calendar'] as const) {
      expect(statusLabel(family, 'On hold')).toBe('Chờ thanh toán')
      expect(statusLabel(family, 'Booked')).toBe('Đã thanh toán')
    }
    expect(statusLabel('booking', 'Completed')).toBe('Hoàn tất')
    expect(statusLabel('booking', 'Cancelled')).toBe('Đã huỷ')
  })
})
