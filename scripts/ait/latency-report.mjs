#!/usr/bin/env node
// p50/p95 latency per AIT stage (and per provider) from the JSON log lines that src/lib/log writes.
// Usage: node scripts/ait/latency-report.mjs app.log [more.log ...]   or   cat app.log | node scripts/ait/latency-report.mjs
// Reads only stage, duration_ms, provider/model and outcome fields; never prints message text.
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'

function percentile(sorted, p) {
  if (sorted.length === 0) return NaN
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[index]
}

function providerOf(record) {
  if (typeof record.provider === 'string') return record.provider
  if (typeof record.model === 'string' && record.model) return record.model.split(':')[0].split('/')[0]
  return null
}

export function summarize(lines) {
  const groups = new Map()
  const add = (key, ms, failed) => {
    const group = groups.get(key) ?? { values: [], failed: 0 }
    group.values.push(ms)
    if (failed) group.failed += 1
    groups.set(key, group)
  }
  for (const line of lines) {
    const start = line.indexOf('{')
    if (start < 0) continue
    let record
    try { record = JSON.parse(line.slice(start)) } catch { continue }
    const ms = Number(record.duration_ms)
    if (!Number.isFinite(ms)) continue
    const stage = typeof record.stage === 'string' ? record.stage : (providerOf(record) ? 'provider_attempt' : null)
    if (!stage) continue
    const failed = record.level === 'WARN' || record.level === 'ERROR' || ['failed', 'unavailable', 'unusable'].includes(record.outcome)
    add(stage, ms, failed)
    const provider = providerOf(record)
    if (provider) add(`${stage} [${provider}]`, ms, failed)
  }
  return [...groups.entries()]
    .map(([key, { values, failed }]) => {
      const sorted = [...values].sort((a, b) => a - b)
      return { key, count: sorted.length, failed, p50: percentile(sorted, 50), p95: percentile(sorted, 95), max: sorted[sorted.length - 1] }
    })
    .sort((a, b) => a.key.localeCompare(b.key))
}

async function readLines(files) {
  const lines = []
  const sources = files.length > 0 ? files.map(file => createReadStream(file)) : [process.stdin]
  for (const source of sources) {
    for await (const line of createInterface({ input: source, crlfDelay: Infinity })) lines.push(line)
  }
  return lines
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('latency-report.mjs')) {
  const rows = summarize(await readLines(process.argv.slice(2)))
  if (rows.length === 0) {
    console.log('No AIT timing lines found (expected JSON lines with stage and duration_ms).')
  } else {
    const width = Math.max(...rows.map(row => row.key.length), 5)
    console.log(`${'stage'.padEnd(width)}  ${'n'.padStart(5)}  ${'fail'.padStart(4)}  ${'p50 ms'.padStart(7)}  ${'p95 ms'.padStart(7)}  ${'max ms'.padStart(7)}`)
    for (const row of rows) {
      console.log(`${row.key.padEnd(width)}  ${String(row.count).padStart(5)}  ${String(row.failed).padStart(4)}  ${String(row.p50).padStart(7)}  ${String(row.p95).padStart(7)}  ${String(row.max).padStart(7)}`)
    }
  }
}
