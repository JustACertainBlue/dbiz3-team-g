import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'csv-parse/sync'
import { describe, expect, it } from 'vitest'
import { truaLabel } from '../../scripts/db/slot-label.mjs'

// H22 item 6: a slot starting 11:00–13:59 is "Ca trưa" (migration 20261208110100_hab_slot_label_trua). The content loads now
// relabel the old automatic labels (scripts/db/slot-label.mjs); this scan keeps content files from carrying them at all:
// every tracked .json / .csv file, plus the local snapshots in .demo-data/prod-content/*.json when this checkout has them
// (git-ignored, so only on the laptop that exported them).
const ROOT = process.cwd()

describe('H22 | truaLabel = the rule of migration 20261208110100', () => {
  it.each([
    ['Ca sáng', '10:59', 'Ca sáng'], ['Ca sáng', '11:00', 'Ca trưa'], ['Ca sáng', '11:59', 'Ca trưa'], ['Ca chiều', '12:00', 'Ca trưa'],
    ['Ca chiều', '13:59', 'Ca trưa'], ['Ca chiều', '14:00', 'Ca chiều'], ['Ca chiều', '11:15', 'Ca chiều'], ['Ca sáng', '12:15', 'Ca sáng'],
    ['Ca đặc biệt', '11:45', 'Ca đặc biệt'], ['Ca trưa', '12:00', 'Ca trưa'],
  ])('%s at %s -> %s', (label, start, expected) => {
    expect(truaLabel(label, start)).toBe(expected)
  })
})

type Slot = { label: string; start: string }
// Slot objects inside any JSON value: { label, start } (draft CSV) or { label, start_time } (snapshot).
function slotsIn(value: unknown, found: Slot[] = []): Slot[] {
  if (Array.isArray(value)) for (const item of value) slotsIn(item, found)
  else if (value && typeof value === 'object') {
    const row = value as Record<string, unknown>
    const start = typeof row.start === 'string' ? row.start : typeof row.start_time === 'string' ? row.start_time : undefined
    if (typeof row.label === 'string' && start) found.push({ label: row.label, start: start.slice(0, 5) })
    for (const item of Object.values(row)) slotsIn(item, found)
  }
  return found
}
const jsonCells = (text: string): unknown[] => {
  const rows = parse(text, { columns: true, skip_empty_lines: true, bom: true, relax_column_count: true }) as Array<Record<string, string>>
  return rows.flatMap(row => Object.values(row).filter(cell => /^\s*[[{]/.test(cell ?? '')).flatMap(cell => { try { return [JSON.parse(cell)] } catch { return [] } }))
}

function contentFiles(): string[] {
  const tracked = spawnSync('git', ['ls-files', '-z', '--', '*.json', '*.csv'], { cwd: ROOT, encoding: 'utf8' })
  if (tracked.status !== 0) throw new Error(`git ls-files failed: ${tracked.stderr}`)
  const files = tracked.stdout.split('\0').filter(Boolean)
  const local = join(ROOT, '.demo-data', 'prod-content')
  if (existsSync(local)) files.push(...readdirSync(local).filter(name => name.endsWith('.json')).map(name => join('.demo-data', 'prod-content', name)))
  return files
}

describe('H22 | no content file names a slot 11:00–13:59 with the old automatic label', () => {
  it('scans every tracked .json / .csv (and local .demo-data/prod-content snapshots)', () => {
    const files = contentFiles()
    expect(files.length).toBeGreaterThan(50) // the seed alone has more: guards against an empty list
    const wrong: string[] = []
    for (const file of files) {
      const text = readFileSync(join(ROOT, file), 'utf8')
      let values: unknown[] = []
      if (file.endsWith('.json')) { try { values = [JSON.parse(text)] } catch { values = [] } } else values = jsonCells(text)
      for (const slot of slotsIn(values)) if (truaLabel(slot.label, slot.start) !== slot.label) wrong.push(`${file}: "${slot.label}" at ${slot.start}`)
    }
    expect(wrong).toEqual([])
  })

  it('the scanner finds an old label in a draft CSV cell and in a snapshot (so an empty result means something)', () => {
    const csv = 'experience_id,slots\nx,"[{""label"":""Ca chiều"",""start"":""12:30"",""end"":""13:30"",""weekdays"":[1]}]"\n'
    expect(slotsIn(jsonCells(csv))).toEqual([{ label: 'Ca chiều', start: '12:30' }])
    expect(slotsIn({ slots: { a: [{ label: 'Ca sáng', start_time: '11:00:00' }] } })).toEqual([{ label: 'Ca sáng', start: '11:00' }])
  })
})
