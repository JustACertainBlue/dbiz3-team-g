import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import BookerForm from '../../src/app/agency/[agencyId]/bookings/[bookingId]/BookerForm'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {}, refresh() {}, replace() {} }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }))
afterEach(() => vi.unstubAllGlobals())

describe('payment on phones', () => {
  it('offers "Lưu mã QR" and copies the amount as digits and the transfer text', () => {
    const html = renderToStaticMarkup(h(BookerForm, { bookingId: 'b1', companyName: 'C', email: 'e', contactName: '', contactPhone: '', note: '', saved: false, amount: 1680000, code: 'HAB-67A2CB' }))
    expect(html).toContain('Lưu mã QR')
    expect(html).toContain('aria-label="Chép số tiền"')
    expect(html).toContain('aria-label="Chép nội dung chuyển khoản"')
  })
  it('copyText uses the clipboard and says when it could not', async () => {
    const { copyText } = await import('../../src/app/components/mobile/CopyButton')
    const writeText = vi.fn().mockResolvedValue(undefined)
    expect(await copyText('1680000', { writeText })).toBe(true)
    expect(writeText).toHaveBeenCalledWith('1680000')
    expect(await copyText('x', { writeText: vi.fn().mockRejectedValue(new Error('no')) })).toBe(false)
    expect(await copyText('x', undefined)).toBe(false)
  })
})

describe('phone number and "Gọi"', () => {
  it('shows the number beside the button, and nothing without a number', async () => {
    const { default: PhoneRow } = await import('../../src/app/components/mobile/PhoneRow')
    const html = renderToStaticMarkup(h(PhoneRow, { title: 'Xưởng', phone: '0900 000 034' }))
    expect(html).toContain('0900 000 034')
    expect(html).toMatch(/<a href="tel:0900000034"[^>]*>[\s\S]*Gọi<\/a>/)
    expect(renderToStaticMarkup(h(PhoneRow, { title: 'Xưởng', phone: null }))).toBe('')
    expect(renderToStaticMarkup(h(PhoneRow, { title: 'Xưởng', phone: '  ' }))).toBe('')
  })
})

describe('search on the results page', () => {
  it('the closed search line says what was searched', async () => {
    const { searchSummary } = await import('../../src/lib/explore/search-summary')
    expect(searchSummary({ q: '', date: '2027-01-15', guests: 12 })).toBe('Mọi nghề, 15/01, 12 khách')
    expect(searchSummary({ q: 'gốm', date: '', guests: null })).toBe('gốm')
  })
})

describe('month headings of the booking list', () => {
  it('one heading when the month changes', async () => {
    const { monthHeading } = await import('../../src/lib/booking/agency-list')
    expect(monthHeading('2027-01-15T02:00:00.000Z', undefined)).toBe('Tháng 1, 2027')
    expect(monthHeading('2027-01-10T02:00:00.000Z', '2027-01-15T02:00:00.000Z')).toBe('')
    // 31/12 18:00 UTC is already January in Hà Nội.
    expect(monthHeading('2026-12-31T18:00:00.000Z', '2027-01-10T02:00:00.000Z')).toBe('')
    expect(monthHeading('2026-12-20T02:00:00.000Z', '2027-01-10T02:00:00.000Z')).toBe('Tháng 12, 2026')
  })
})
