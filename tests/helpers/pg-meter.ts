import type { Pool } from 'pg'

export interface TableStat { rows: number; bytes: number; queries: number }
export interface ReadStat { rows: number; bytes: number; queries: number; byTable: Record<string, TableStat> }

/**
 * Read meter for a local pg Pool (egress rounds 4–5): every SELECT a checked-out client runs while recording is counted per table
 * (first `FROM "schema"."table"`), with its row count and the JSON size of its rows. Catalog and lock queries are skipped.
 */
export function meterPool(pool: Pool): { start(): void; stop(): ReadStat } {
  let recording: Record<string, TableStat> | undefined
  const wrapped = new WeakSet<object>()
  const meter = (target: { query: (...args: any[]) => Promise<any> }) => {
    if (wrapped.has(target)) return
    wrapped.add(target)
    const query = target.query.bind(target)
    const count = (sql: string, result: any) => {
      if (!recording || !result || !/^\s*(WITH|SELECT)/i.test(sql) || /pg_class|pg_advisory|current_database/.test(sql)) return
      const table = /FROM\s+"[a-z_]+"\."([a-z_]+)"/i.exec(sql)?.[1] ?? 'other'
      const entry = recording[table] ??= { rows: 0, bytes: 0, queries: 0 }
      entry.queries += 1; entry.rows += result.rows?.length ?? 0; entry.bytes += Buffer.byteLength(JSON.stringify(result.rows ?? []))
    }
    // pg calls client.query(text, values, callback) for pool.query(): meter that form through the callback.
    target.query = (...args: any[]) => {
      const sql = String(typeof args[0] === 'string' ? args[0] : args[0]?.text ?? '')
      const last = args.length - 1
      if (typeof args[last] === 'function') {
        const callback = args[last]
        args[last] = (error: unknown, result: any) => { if (!error) count(sql, result); callback(error, result) }
        return query(...args)
      }
      return Promise.resolve(query(...args)).then((result: any) => { count(sql, result); return result })
    }
  }
  const connect = pool.connect.bind(pool) as (callback?: (...args: any[]) => void) => any
  ;(pool as any).connect = (callback?: (error: unknown, client: any, release: unknown) => void) => callback
    ? connect((error: unknown, client: any, release: unknown) => { if (client) meter(client); callback(error, client, release) })
    : connect().then((client: any) => { meter(client); return client })
  return {
    start() { recording = {} },
    stop() {
      const byTable = recording ?? {}
      recording = undefined
      const sum = (key: keyof TableStat) => Object.values(byTable).reduce((total, entry) => total + entry[key], 0)
      return { rows: sum('rows'), bytes: sum('bytes'), queries: sum('queries'), byTable }
    },
  }
}
