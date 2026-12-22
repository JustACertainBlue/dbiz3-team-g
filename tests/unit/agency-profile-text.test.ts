// HDT review page and edit-link form: tour types in Vietnamese, address in postal order (PostgreSQL jsonb does not keep key order).
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { agencyAddress, tourTypes } from '@/app/admin/_v3/profile-format'
import ReviseView from '@/app/auth-v3/ReviseView'
;(globalThis as { React?: typeof React }).React = React

describe('agency profile text', () => {
  it('shows tour types in Vietnamese, from JSON text or an array, and keeps an unknown value', () => {
    expect(tourTypes('["Cultural/Heritage","Craft Village/Experiential"]')).toBe('Văn hoá, di sản; Làng nghề, trải nghiệm')
    expect(tourTypes(['Culinary', 'Tour xe đạp'])).toBe('Ẩm thực; Tour xe đạp')
    expect(tourTypes('')).toBe('')
  })
  it('orders the address street, ward, district, city', () => {
    const stored = { ward: 'Hàng Bài', street: '22 phố Huế', district: 'Hoàn Kiếm', city_province: 'Hà Nội' }
    for (const value of [stored, JSON.stringify(stored)]) expect(agencyAddress(value)).toBe('22 phố Huế, Hàng Bài, Hoàn Kiếm, Hà Nội')
    expect(agencyAddress('12 Lê Duẩn, Hà Nội')).toBe('12 Lê Duẩn, Hà Nội')
  })
  it('the edit-link form lists company and tour types in Vietnamese and keeps the stored values', () => {
    const data = { comments: '', full_name: 'A', email: 'a@mail.example.net', company_name: 'C', company_type: 'TMC', tax_id: '1234567890', team_size: 1, tour_types: ['Culinary'], location: {}, contact_information: {} }
    const html = renderToStaticMarkup(React.createElement(ReviseView as React.ComponentType<Record<string, unknown>>, { data, setData() {}, files: [], setFiles() {}, confirmed: false, setConfirmed() {}, hydrated: true, busy: false, error: '', submit() {} }))
    expect(html).toMatch(/<option value="Culinary"[^>]*>Ẩm thực<\/option>/)
    expect(html).toMatch(/<option value="Travel Agency"[^>]*>Công ty lữ hành<\/option>/)
  })
})
