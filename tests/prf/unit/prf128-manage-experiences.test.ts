/**
 * Issue #218 — PRF128 Edit Provider Profile links to EXP067 Experience Management
 * (screen-spec-PRF128.md:44 §3 #18 "Manage Experiences | Button / navigation | Create/Update/Delete; no publish toggle";
 * :63 §5 "| 4 | Manage Experiences | Select | … | EXP067 |"). The page loads its data in the browser,
 * so the check reads its source.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const page = readFileSync('src/app/provider/[providerId]/edit/page.tsx', 'utf8')

describe('#218 | PRF128 Manage Experiences → EXP067', () => {
  // H2 (design 07/12): the "Quản lý trải nghiệm" button is not drawn. EXP067 stays reachable from the header menu "Trải nghiệm"
  // and each experience row has an edit icon to its own form (screen 32).
  it('has no "Quản lý trải nghiệm" button; each experience row links to its edit form', () => {
    expect(page).not.toContain('Quản lý trải nghiệm')
    expect(page).toMatch(/href=\{`\/provider\/\$\{params\.providerId\}\/experiences\/\$\{item\.experience_id\}\/edit`\}/)
  })
})
