import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { countExperienceChanges, type ExperienceSnapshot } from '@/lib/prf/experience-changes'
import { emptyContentForm } from '@/lib/prf/experience-content-form'

// Xưởng H8 #2: "Có N thay đổi chưa lưu" and a disabled Save on Thêm / Sửa trải nghiệm, counted like H2 (one per changed field or block).
const base = (): ExperienceSnapshot => ({
  form: { name: 'Đan mây', categories: ['Workshop/Hands-on'], category_other: null, duration_minutes: 90, price_per_person: 150000, max_participants: 25, notice_period_hours: 24, experience_location_address: '', cancellation_rules_text: '', description: '' },
  content: emptyContentForm(), slots: ['09:00', '14:00'], policy: { rules: [] }, group: [], special: [],
  images: [{ file_id: 'f1', category: 'Activity' }],
})
const copy = (s: ExperienceSnapshot): ExperienceSnapshot => JSON.parse(JSON.stringify(s))

describe('countExperienceChanges', () => {
  it('nothing changed: 0 (Save stays disabled)', () => expect(countExperienceChanges(base(), copy(base()))).toBe(0))
  it('one per changed field of the form', () => {
    const now = copy(base()); now.form.name = 'Đan lát'; now.form.price_per_person = 200000
    expect(countExperienceChanges(base(), now)).toBe(2)
  })
  it('typing and undoing the change goes back to 0', () => {
    const now = copy(base()); now.form.name = 'x'; now.form.name = 'Đan mây'
    expect(countExperienceChanges(base(), now)).toBe(0)
  })
  it('one per changed content field, highlights count as one block', () => {
    const now = copy(base()); now.content.group_note = 'Nhóm nhỏ'; now.content.highlights[0].title = 'A'; now.content.highlights[2].sub = 'B'
    expect(countExperienceChanges(base(), now)).toBe(2)
  })
  it('photos, slots, policy, group discounts and special rates are one each', () => {
    const now = copy(base())
    now.images.push({ file_id: 'f2', category: 'Space' }); now.slots.push('16:00')
    now.policy = { rules: [{ hours_before: 24, refund_percent: 50 }] } as never
    now.group = [{ pax: 10, pct: 5 }] as never; now.special = [{ label: 'x' }] as never
    expect(countExperienceChanges(base(), now)).toBe(5)
  })
  it('a photo moved to another group or reordered counts as the photos block', () => {
    const a = base(); a.images.push({ file_id: 'f2', category: 'Space' })
    const moved = copy(a); moved.images[1].category = 'Product'
    const reordered = copy(a); reordered.images.reverse()
    expect(countExperienceChanges(a, moved)).toBe(1)
    expect(countExperienceChanges(a, reordered)).toBe(1)
  })
})

describe('the pages', () => {
  const files = { new: 'src/app/provider/[providerId]/experiences/new/page.tsx', edit: 'src/app/provider/[providerId]/experiences/[experienceId]/edit/page.tsx' }
  for (const [name, file] of Object.entries(files)) {
    const source = readFileSync(file, 'utf8')
    it(`${name}: Save is disabled while nothing changed and the bar says "Có N thay đổi chưa lưu"`, () => {
      expect(source).toMatch(/changes === 0/)
      expect(source).toMatch(/Có \{changes\} thay đổi chưa lưu/)
    })
  }
  it('add: after a successful save the page moves on without the leave box', () => {
    expect(readFileSync(files.new, 'utf8')).toMatch(/leaveAfterSave\(`\/provider\/\$\{params\.providerId\}\/experiences`\)/)
  })
  it('edit: after a successful save the baseline is the saved form (count back to 0)', () => {
    expect(readFileSync(files.edit, 'utf8')).toMatch(/markSaved\(\)/)
  })
})
