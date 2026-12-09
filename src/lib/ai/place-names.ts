import type { Village } from '@/lib/db/seed-loader'

// Name lookup against the villages of the database. This compares names with names; it does not read
// what the user meant. Diacritics, case and a leading "làng" or "xưởng" do not make two names differ.

function foldPlace(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:lang nghe|lang|xuong|thon|xa)\s+/, '')
}

/** True when the named place is a village of the platform (either name contains the other). */
export function isKnownPlace(name: string, villages: Array<Pick<Village, 'village_name'>>): boolean {
  const needle = foldPlace(name)
  if (needle.length < 2) return false
  return villages.some(village => {
    const known = foldPlace(village.village_name ?? '')
    return known.length >= 2 && (known.includes(needle) || needle.includes(known))
  })
}
