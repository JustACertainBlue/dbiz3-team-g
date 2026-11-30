import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { fold } from '@/lib/text/fold'
import { filterOptions, moveActive } from '@/app/ui-v3/combobox-logic'
import Combobox from '@/app/ui-v3/Combobox'
import Select from '@/app/ui-v3/Select'
import { filterChats } from '@/app/messages/chat-view'

// Xưởng B #1 and #5: shared v3 controls. The same `fold` as the chat search box.
describe('fold', () => {
  it('lower case, no accents, đ → d, trimmed', () => {
    expect(fold('  Công ty Du lịch Tràng An ')).toBe('cong ty du lich trang an')
    expect(fold('Đan mây')).toBe('dan may')
  })
  it('the chat search box still filters with it (case and accent insensitive)', () => {
    const chats = [{ organization: 'Công ty Tràng An', participant_name: 'Lan', experience_name: 'Nặn gốm' }]
    expect(filterChats(chats, 'TRANG an')).toHaveLength(1)
    expect(filterChats(chats, 'nan gom')).toHaveLength(1)
    expect(filterChats(chats, 'xyz')).toHaveLength(0)
    expect(filterChats(chats, '')).toHaveLength(1)
  })
})

describe('combobox logic', () => {
  const options = [{ value: 'a', label: 'Công ty Tràng An' }, { value: 'b', label: 'Du lịch Đông Dương' }, { value: 'c', label: 'Trải nghiệm Việt' }]
  it('filterOptions: no accents, no case; empty text lists all; no match is empty', () => {
    expect(filterOptions(options, 'trang').map(o => o.value)).toEqual(['a'])
    expect(filterOptions(options, 'DONG duong').map(o => o.value)).toEqual(['b'])
    expect(filterOptions(options, '').map(o => o.value)).toEqual(['a', 'b', 'c'])
    expect(filterOptions(options, 'zzz')).toEqual([])
  })
  it('moveActive: down and up wrap around, nothing to move on an empty list', () => {
    expect(moveActive(-1, 3, 'down')).toBe(0)
    expect(moveActive(2, 3, 'down')).toBe(0)
    expect(moveActive(0, 3, 'up')).toBe(2)
    expect(moveActive(-1, 3, 'up')).toBe(2)
    expect(moveActive(-1, 0, 'down')).toBe(-1)
  })
})

describe('Combobox markup', () => {
  const options = [{ value: 'a', label: 'Công ty Tràng An' }]
  const html = (props: Record<string, unknown> = {}) => renderToStaticMarkup(React.createElement(Combobox, { id: 'ag', options, value: '', onChange: () => {}, placeholder: 'Tìm công ty lữ hành đã trò chuyện với xưởng', noResultsText: 'Không có công ty phù hợp', emptyText: 'Xưởng chưa trò chuyện với công ty lữ hành nào', required: true, ...props }))
  it('one input with role combobox and the placeholder; list closed on first render', () => {
    const markup = html()
    expect(markup).toMatch(/<input[^>]*id="ag"[^>]*role="combobox"/)
    expect(markup).toContain('placeholder="Tìm công ty lữ hành đã trò chuyện với xưởng"')
    expect(markup).toContain('aria-expanded="false"')
    expect(markup).not.toContain('role="listbox"')
  })
  it('a chosen value shows its label and a clear button', () => {
    const markup = html({ value: 'a' })
    expect(markup).toContain('value="Công ty Tràng An"')
    expect(markup).toContain('aria-label="Xoá lựa chọn"')
  })
  it('no options at all: the "no chats yet" text, input disabled', () => {
    const markup = html({ options: [] })
    expect(markup).toContain('Xưởng chưa trò chuyện với công ty lữ hành nào')
    expect(markup).toMatch(/<input[^>]*disabled/)
  })
})

describe('Select markup', () => {
  it('a styled wrapper around a native select with the chevron icon', () => {
    const markup = renderToStaticMarkup(React.createElement(Select, { id: 'ex', value: 'a', onChange: () => {}, required: true }, React.createElement('option', { value: 'a' }, 'Nặn gốm')))
    expect(markup).toContain('v3c-select')
    expect(markup).toMatch(/<select[^>]*id="ex"/)
    expect(markup).toContain('<svg')
    expect(markup).toContain('Nặn gốm')
  })
})
