// H22: the slot label rule of migration 20261208110100_hab_slot_label_trua, for the content loads (dev-load-content.mjs,
// prod-content-load.mjs). Since H6a a slot starting 11:00–13:59 is "Ca trưa". A label equal to what the OLD automatic rule gave
// for that start ("Ca sáng" under 12:00, "Ca chiều" from 12:00) is an automatic one and becomes "Ca trưa"; any other label (for
// example "Ca đặc biệt") is kept. Without this, loading a content file made before H6a would bring the old label back.

/** @param {string} label @param {string} start HH:MM */
export function truaLabel(label, start) {
  if (start >= '11:00' && start < '14:00' && label === (start < '12:00' ? 'Ca sáng' : 'Ca chiều')) return 'Ca trưa'
  return label
}

/** @param {Record<string, Array<{label: string, start_time: string}>>} slots per experience id */
export const relabelSlots = slots =>
  Object.fromEntries(Object.entries(slots).map(([id, rows]) => [id, rows.map(row => ({ ...row, label: truaLabel(row.label, row.start_time) }))]))
