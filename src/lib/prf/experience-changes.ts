import type { ContentForm } from './experience-content-form'

// Xưởng H8 #2: "Có N thay đổi chưa lưu" for the Experience form, counted like the Provider profile (H2): one per changed
// field of the form and of the content, one each for photos, slots, cancellation policy, group discounts and special rates.
export interface ExperienceSnapshot {
  form: Record<string, unknown>
  content: ContentForm
  slots: string[]
  policy: unknown
  group: unknown
  special: unknown
  /** Identity and group of each photo, in order. */
  images: Array<{ file_id?: string; url?: string; file_name?: string; category: string }>
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const differing = (a: Record<string, unknown>, b: Record<string, unknown>) => Object.keys({ ...a, ...b }).filter(key => !same(a[key], b[key])).length

export function countExperienceChanges(initial: ExperienceSnapshot, current: ExperienceSnapshot): number {
  const imageKey = (list: ExperienceSnapshot['images']) => list.map(item => [item.file_id ?? item.url ?? item.file_name ?? '', item.category])
  return differing(initial.form, current.form)
    + differing(initial.content as unknown as Record<string, unknown>, current.content as unknown as Record<string, unknown>)
    + [!same(imageKey(initial.images), imageKey(current.images)), !same(initial.slots, current.slots), !same(initial.policy, current.policy),
      !same(initial.group, current.group), !same(initial.special, current.special)].filter(Boolean).length
}
