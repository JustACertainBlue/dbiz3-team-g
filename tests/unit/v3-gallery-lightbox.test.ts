/**
 * Human review 30/11 (workshop preview, item #9): every gallery tile opens a lightbox that shows the images one by one
 * (previous / next, closed with ✕ or Escape). One shared gallery, so screens 03, 04/23, 24, 30 and 33 all get it.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Gallery from '@/app/explore/v3/Gallery'
import Lightbox from '@/app/explore/v3/Lightbox'
import { lightboxKey, stepIndex } from '@/app/explore/v3/gallery-nav'

;(globalThis as { React?: typeof React }).React = React
const images = (n: number) => Array.from({ length: n }, (_, i) => ({ url: `/api/prf/media/f${i + 1}`, width: 1280, height: 960 }))

describe('gallery tiles open the lightbox', () => {
  it.each([1, 2, 3, 4, 5, 8])('%i image(s): one "open" button per visible tile', n => {
    const html = renderToStaticMarkup(React.createElement(Gallery, { images: images(n), alt: 'Xưởng' }))
    const buttons = [...html.matchAll(/<button type="button" class="v3g__open" aria-label="([^"]+)" aria-haspopup="dialog">/g)].map(m => m[1])
    expect(buttons).toHaveLength(Math.min(n, 5))
    expect(buttons[0]).toBe(`Xem ảnh 1 trong ${n}`)
  })
  it('does not render the lightbox until a tile is clicked', () => {
    expect(renderToStaticMarkup(React.createElement(Gallery, { images: images(3), alt: 'Xưởng' }))).not.toContain('role="dialog"')
  })
})

describe('Lightbox', () => {
  const render = (index: number, n = 5) => renderToStaticMarkup(React.createElement(Lightbox, { images: images(n), index, alt: 'Xưởng mây tre', onClose: () => {}, onIndex: () => {} }))
  it('is a modal dialog with ✕, a counter and the current image only', () => {
    const html = render(1)
    expect(html).toMatch(/role="dialog" aria-modal="true" aria-label="Xem ảnh"/)
    expect(html).toMatch(/<button type="button" class="v3lb__close" aria-label="Đóng"/)
    expect(html).toContain('2 / 5')
    expect((html.match(/<img /g) ?? []).length).toBe(1)
    expect(html).toContain('alt="Xưởng mây tre, ảnh 2"')
  })
  it('has previous and next buttons, each disabled at its end', () => {
    expect(render(0)).toMatch(/aria-label="Ảnh trước" disabled=""/)
    expect(render(0)).not.toMatch(/aria-label="Ảnh sau" disabled/)
    expect(render(4)).toMatch(/aria-label="Ảnh sau" disabled=""/)
    expect(render(4)).not.toMatch(/aria-label="Ảnh trước" disabled/)
  })
  it('a single image has no previous / next buttons', () => {
    const html = render(0, 1)
    expect(html).not.toContain('Ảnh trước')
    expect(html).not.toContain('Ảnh sau')
  })
  it('stepIndex stays inside the list', () => {
    expect(stepIndex(0, -1, 5)).toBe(0)
    expect(stepIndex(4, 1, 5)).toBe(4)
    expect(stepIndex(1, 1, 5)).toBe(2)
    expect(stepIndex(3, -1, 5)).toBe(2)
  })
  it('lightboxKey: Escape closes, arrows step, other keys do nothing', () => {
    expect(lightboxKey('Escape', 2, 5)).toEqual({ type: 'close' })
    expect(lightboxKey('ArrowRight', 2, 5)).toEqual({ type: 'go', index: 3 })
    expect(lightboxKey('ArrowLeft', 2, 5)).toEqual({ type: 'go', index: 1 })
    expect(lightboxKey('ArrowLeft', 0, 5)).toBeNull()
    expect(lightboxKey('ArrowRight', 4, 5)).toBeNull()
    expect(lightboxKey('a', 2, 5)).toBeNull()
  })
  it('has the overlay and the open-button CSS', () => {
    const css = readFileSync('src/app/explore/v3/explore-v3.css', 'utf8')
    expect(css).toMatch(/\.v3g__open \{[^}]*position: absolute; inset: 0;/)
    expect(css).toMatch(/\.v3lb \{[^}]*position: fixed; inset: 0;/)
  })
})
