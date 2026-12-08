// Xưởng H4: what AI Matching knows about an experience's activity types. `experience_types` lists every type (one or more);
// `experience_type` is the first one and is what code written before H4 reads. `activity_other` is the text the workshop typed in
// "Khác": it is user-typed, so it only ever travels as a quoted value (one line, at most 60 characters), never as an instruction.
import { CATEGORY_OTHER_MAX, singleLine } from '../prf/experience-categories'

export function activityTypesOf(item: { experience_types?: unknown; experience_type?: unknown; category?: unknown }): string[] {
  if (Array.isArray(item.experience_types)) {
    const list = item.experience_types.filter((value): value is string => typeof value === 'string' && value !== '')
    if (list.length) return list
  }
  const single = item.experience_type || item.category
  return typeof single === 'string' && single ? [single] : []
}

export function activityOther(item: { activity_other?: unknown }): string {
  return typeof item.activity_other === 'string' ? singleLine(item.activity_other).slice(0, CATEGORY_OTHER_MAX).trim() : ''
}
