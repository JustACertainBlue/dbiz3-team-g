import type { DemoRow } from '../demo/types'

/** Marker for "column is NULL/empty" in a RowScope. */
export const EMPTY = { empty: true } as const

/**
 * Row scope for keyed writes (egress round 3). One entry per column, ANDed:
 *  - string          column = value
 *  - string[]        column = ANY(values)
 *  - EMPTY           column is empty (SQL NULL; '' in fixtures). null/undefined are NOT accepted, so a missing id never matches NULL rows
 *  - key 'lower(col)' compares lower(col) to the (already lower-cased) value, so it can use a lower(...) index.
 * Values must be non-empty strings; an empty list or '' throws instead of silently matching nothing.
 */
export type RowScope = Readonly<Record<string, string | readonly string[] | typeof EMPTY>>

/** Declared table the callback only inserts into: nothing is read or locked. */
export const INSERT_ONLY = { insertOnly: true } as const

export interface TableScope {
  /** One RowScope, or several that are ORed (rows matching any of them are loaded); INSERT_ONLY loads nothing. */
  where: RowScope | readonly RowScope[] | typeof INSERT_ONLY
  /** Load only these columns (plus the primary key). Changes to unloaded columns are impossible. */
  columns?: readonly string[]
  /** Row lock taken on the loaded rows: 'update' (default), 'share' (blocks writers only) or 'none' (plain read). */
  lock?: 'update' | 'share' | 'none'
}

export interface TxScope {
  /** Advisory lock keys (see lock-keys.ts); sorted by the store before locking. */
  locks?: readonly string[]
  /** Declared tables: only rows matching the scope are read, locked and written back. */
  tables: Readonly<Record<string, TableScope>>
}

const LOWER = /^lower\(([a-z][a-z0-9_]*)\)$/
export const scopeColumn = (key: string): { column: string; lower: boolean } => {
  const match = LOWER.exec(key)
  return match ? { column: match[1], lower: true } : { column: key, lower: false }
}

export const scopeList = (where: TableScope['where']): readonly RowScope[] =>
  where === INSERT_ONLY ? [] : Array.isArray(where) ? where as readonly RowScope[] : [where as RowScope]

export function assertScope(scope: RowScope): void {
  const entries = Object.entries(scope)
  if (!entries.length) throw new Error('A row scope needs at least one column')
  for (const [key, value] of entries) {
    if (value === EMPTY) continue
    const list = value as unknown
    if (list == null || (typeof list === 'string' ? list === '' : !Array.isArray(list) || list.length === 0 || list.some(item => typeof item !== 'string' || item === ''))) {
      throw new Error(`Row scope ${key} needs non-empty values`)
    }
  }
}

/** In-process equivalent of the SQL filter, used by the fixture store and by tests. */
export function matchesScope(row: DemoRow, scope: RowScope): boolean {
  return Object.entries(scope).every(([key, value]) => {
    const { column, lower } = scopeColumn(key)
    const actual = row[column] ?? ''
    if (value === EMPTY) return actual === ''
    const wanted = typeof value === 'string' ? [value] : value as readonly string[]
    return wanted.includes(lower ? actual.toLowerCase() : actual)
  })
}
export const matchesAny = (row: DemoRow, where: TableScope['where']): boolean => scopeList(where).some(scope => matchesScope(row, scope))

/**
 * Table order in a scoped transaction: accounts first, then alphabetical. Every transaction takes its row locks in
 * this order, so a login (account FOR SHARE, then a new session) and a lock/reset (account FOR UPDATE, then that
 * account's sessions) can never interleave: whoever holds the account row decides which sessions the other sees.
 */
const FIRST = ['user_accounts']
export const lockOrderOf = (names: readonly string[]): string[] =>
  [...names].sort((a, b) => (FIRST.includes(a) ? FIRST.indexOf(a) : FIRST.length) - (FIRST.includes(b) ? FIRST.indexOf(b) : FIRST.length) || (a < b ? -1 : a > b ? 1 : 0))

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Ids that come from a request must be checked before a keyed query: PostgreSQL rejects a malformed uuid with an error, a fixture just finds nothing. */
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value)
