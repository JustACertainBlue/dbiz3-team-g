// "Other" (Khác) carries what the company typed, in the same list as the fixed values: "Other: <text>". The column holds any
// text (jsonb array), so no migration is needed and older entries with a bare "Other" stay valid.
const PREFIX = 'Other: '
export const OTHER_TEXT_MAX = 100

export const isOther = (type: string) => type === 'Other' || type.startsWith(PREFIX)
export const otherText = (types: readonly string[]) => (types.find(isOther) ?? '').slice(PREFIX.length)
export const setOtherText = (types: readonly string[], text: string) => types.map(type => (isOther(type) ? PREFIX + text : type))
/** "Other" ticked but nothing written. */
export const lacksOtherText = (types: readonly string[]) => types.some(isOther) && !otherText(types).trim()
/** What is sent: the text without outer spaces; a bare "Other" when nothing was written. */
export const tidyTourTypes = (types: readonly string[]) =>
  types.map(type => (isOther(type) ? (PREFIX + type.slice(PREFIX.length).trim()).replace(/: $/, '') : type))
/** Ticks or unticks one of the fixed values; unticking "Other" also drops its text. */
export const toggleTourType = (types: readonly string[], type: string) => {
  const same = (item: string) => (type === 'Other' ? isOther(item) : item === type)
  return types.some(same) ? types.filter(item => !same(item)) : [...types, type]
}
export const hasTourType = (types: readonly string[], type: string) => (type === 'Other' ? types.some(isOther) : types.includes(type))
