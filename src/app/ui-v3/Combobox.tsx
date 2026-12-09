'use client'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { filterOptions, moveActive, remoteListState, type ComboOption } from './combobox-logic'
import './form-controls.css'

// v3 search combobox: one input; typing opens the suggestions right under it, a click or Enter picks one, the ✕ clears.
// Keyboard: ArrowUp / ArrowDown move, Enter picks, Esc closes. The filter runs on the options already loaded, unless `loadOptions`
// is given (Xưởng H8): then the list comes from the server, asked when the box gets the focus (empty text) and 250 ms after typing;
// `options` is then only what is already known (the chosen company), `emptyText` / `noResultsText` / `errorText` fill the list.
const TYPING_DELAY_MS = 250
export default function Combobox({ id, options, value, onChange, placeholder, noResultsText, emptyText, errorText, required, invalid, loadOptions }: {
  id: string; options: readonly ComboOption[]; value: string; onChange: (value: string) => void
  placeholder: string; noResultsText: string; emptyText: string; errorText?: string; required?: boolean; invalid?: boolean
  loadOptions?: (text: string) => Promise<readonly ComboOption[]>
}) {
  const [remote, setRemote] = useState<readonly ComboOption[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [known, setKnown] = useState<ComboOption | undefined>(options.find(option => option.value === value))
  const selected = loadOptions ? (known && known.value === value ? known : undefined) : options.find(option => option.value === value)
  const [text, setText] = useState(selected?.label ?? '')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const input = useRef<HTMLInputElement>(null)
  const empty = !loadOptions && options.length === 0
  const request = useRef(0)
  const lastQuery = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const ask = (query: string, delay: number) => {
    if (!loadOptions) return
    clearTimeout(timer.current)
    lastQuery.current = query
    const mine = ++request.current
    timer.current = setTimeout(() => {
      loadOptions(query).then(rows => { if (mine === request.current) { setRemote(rows); setFailed(false) } }, () => { if (mine === request.current) setFailed(true) })
    }, delay)
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  // While a company is chosen the box shows its name and the list offers everything; once the Provider types, the list filters.
  const shown = useMemo(() => loadOptions ? [...(remote ?? [])] : filterOptions(options, selected && text === selected.label ? '' : text), [loadOptions, remote, options, selected, text])
  const remoteState = loadOptions ? remoteListState({ loaded: remote !== null, failed, text: selected && text === selected.label ? '' : text, count: shown.length }) : 'options'
  const listId = `${id}-list`

  const pick = (option: ComboOption) => { setKnown(option); onChange(option.value); setText(option.label); setOpen(false); setActive(-1) }
  const clear = () => { onChange(''); setText(''); setOpen(true); setActive(-1); ask('', 0); input.current?.focus() }
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) { setOpen(true); return }
      setActive(moveActive(active, shown.length, event.key === 'ArrowDown' ? 'down' : 'up'))
    } else if (event.key === 'Enter') {
      if (open && shown[active]) { event.preventDefault(); pick(shown[active]) } else if (open) event.preventDefault()
    } else if (event.key === 'Escape') {
      if (open) { event.preventDefault(); setOpen(false); setActive(-1); setText(selected?.label ?? '') }
    }
  }

  return <div className="v3c-combo" data-open={open ? 'true' : 'false'}>
    <input ref={input} id={id} className="v3c-combo__input" role="combobox" aria-expanded={open} aria-controls={open ? listId : undefined} aria-autocomplete="list" autoComplete="off"
      aria-activedescendant={open && active >= 0 ? `${id}-opt-${active}` : undefined} aria-invalid={invalid ? true : undefined}
      value={empty ? '' : text} placeholder={empty ? emptyText : placeholder} disabled={empty} required={required}
      onChange={event => { setText(event.target.value); if (value) onChange(''); setOpen(true); setActive(-1); ask(event.target.value, TYPING_DELAY_MS) }}
      onFocus={() => { setOpen(true); if (loadOptions) { const query = selected && text === selected.label ? '' : text; if (remote === null || failed || lastQuery.current !== query) ask(query, 0) } }} onBlur={() => { setOpen(false); setActive(-1); setText(selected?.label ?? '') }} onKeyDown={onKeyDown} />
    {!empty && (text || value) && <button type="button" className="v3c-combo__clear" aria-label="Xoá lựa chọn" onMouseDown={event => event.preventDefault()} onClick={clear}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
    </button>}
    {open && !empty && <ul id={listId} className="v3c-combo__list" role="listbox">
      {!loadOptions && shown.length === 0 && <li className="v3c-combo__none" role="presentation">{noResultsText}</li>}
      {remoteState === 'none' && <li className="v3c-combo__none" role="presentation">{noResultsText}</li>}
      {remoteState === 'empty' && <li className="v3c-combo__none" role="presentation">{emptyText}</li>}
      {remoteState === 'error' && <li className="v3c-combo__none" role="alert">{errorText ?? noResultsText}</li>}
      {shown.map((option, index) => <li key={option.value} id={`${id}-opt-${index}`} role="option" aria-selected={option.value === value} data-active={index === active ? 'true' : 'false'}
        className="v3c-combo__opt" onMouseDown={event => event.preventDefault()} onClick={() => pick(option)} onMouseEnter={() => setActive(index)}>{option.label}</li>)}
    </ul>}
  </div>
}
