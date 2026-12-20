// Cross-team test 20/12, BK-25: a Guest typing the AI matching address got "This page could not be found".
// The route itself redirects a Guest to /login (ai-matching/layout.tsx); the 404 came from a case variant
// of the address (e.g. "/Ai-matching", phone keyboards capitalise the first letter), which Next.js treats as another route.
import { describe, expect, it } from 'vitest'
import { canonicalPath } from '@/lib/routing/canonical-path'

describe('BK-25: case variants of a top-level page go to the real page', () => {
  it('lower-cases the first segment of a known page', () => {
    expect(canonicalPath('/Ai-matching')).toBe('/ai-matching')
    expect(canonicalPath('/AI-MATCHING')).toBe('/ai-matching')
    expect(canonicalPath('/Login')).toBe('/login')
    expect(canonicalPath('/Explore/experiences')).toBe('/explore/experiences')
  })
  it('keeps the rest of the path as typed (ids, names)', () => {
    expect(canonicalPath('/Provider/AbC-1/experiences')).toBe('/provider/AbC-1/experiences')
  })
  it('leaves correct, unknown, API and asset paths alone', () => {
    for (const path of ['/ai-matching', '/', '/Unknown', '/api/Foo', '/_next/static/x.js', '/favicon.ico'])
      expect(canonicalPath(path)).toBeNull()
  })
})

import { readFileSync } from 'node:fs'

describe('HC-11: a past day on the agency calendar looks disabled, even with a trip', () => {
  // Past days are rendered as <span aria-disabled="true"> whatever their trip colour (schedule/page.tsx).
  const css = readFileSync('src/app/agency/[agencyId]/schedule/schedule-v3.css', 'utf8')
  it('dims every disabled day cell, after the trip colours so it wins', () => {
    const rule = css.indexOf('.v3s-cell[aria-disabled="true"]{opacity:.45')
    expect(rule).toBeGreaterThan(-1)
    expect(rule).toBeGreaterThan(css.indexOf('.k-booked{'))
  })
})
