import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { bookingContextFromProfile, recommendationCardView } from '@/app/ai-matching/card-view'
import { parseSearch } from '@/lib/explore/v3-search'
import RequestButton from '@/app/explore/v3/RequestButton'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/app/auth-v3/useHydrated', () => ({ useHydrated: () => true }))

function requestMarkup(date: string) {
  const bookingContext = bookingContextFromProfile({ hard_constraints: { group_size: 20, target_date_or_range: { start_date: date } } })
  const link = recommendationCardView({ experience_id: 'e1', provider_id: 'p1', bookingContext }).scheduleHref
  const params = Object.fromEntries(new URL(link, 'https://example.invalid').searchParams)
  const query = parseSearch(params)
  return renderToStaticMarkup(React.createElement(RequestButton, {
    experiences: [{ id: 'e1', name: 'Gốm', max: 30 }], date: query.date, guests: query.guests,
    initialOpen: true, initialSlots: [{ start: '09:00', end: '10:00', label: 'Ca sáng' }], slotTime: '09:00',
  }))
}

describe('SYS-02 | AI link to request form', () => {
  it('the destination query pre-fills the date and 20 guests without sending anything', () => {
    const markup = requestMarkup('2099-12-14')
    expect(markup).toContain('value="2099-12-14"')
    expect(markup).toContain('value="20"')
    expect(markup).toContain('09:00–10:00')
    expect(markup).not.toContain('Ngày đã chọn đã qua')
  })

  it('keeps an expired date and guest count visible, explains the correction and disables sending', () => {
    const markup = requestMarkup('2000-01-01')
    expect(markup).toContain('value="2000-01-01"')
    expect(markup).toContain('value="20"')
    expect(markup).toContain('Ngày đã chọn đã qua')
    expect(markup).toMatch(/<button type="submit"[^>]*disabled=""/)
  })
})
