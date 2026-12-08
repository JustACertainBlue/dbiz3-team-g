import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Xưởng H4: the add and edit pages send the chosen types and the "Khác" text, not the old single value.
const base = 'src/app/provider/[providerId]/experiences'
describe('experience pages send categories and category_other', () => {
  for (const file of [`${base}/new/page.tsx`, `${base}/[experienceId]/edit/page.tsx`]) {
    it(file, () => {
      const source = readFileSync(file, 'utf8')
      expect(source).toContain('categories: formData.categories,')
      expect(source).toContain('category_other: formData.category_other,')
      expect(source).not.toMatch(/\bcategory: formData\.category\b/)
    })
  }
  it('the edit page loads the stored types and "Khác" text through readCategories / readCategoryOther', () => {
    const source = readFileSync(`${base}/[experienceId]/edit/page.tsx`, 'utf8')
    expect(source).toContain('readCategories(data)')
    expect(source).toContain('readCategoryOther(data)')
  })
})
