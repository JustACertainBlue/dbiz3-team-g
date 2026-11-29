import type { RowScope } from '../db/scope'

export type DemoRow = Record<string, string>

export interface DemoDatabase {
  meta: {
    format: 'hab-demo-json-v1'
    seeded_at: string
    source: 'data/seed/*.csv'
  }
  tables: Record<string, DemoRow[]>
}

export interface BatchInsert {
  table: string
  row: DemoRow
}

/** Legacy update: the predicate runs in JS, so PostgreSQL reads and locks the whole table. Prefer BatchUpdateWhere. */
export interface BatchUpdate {
  table: string
  match: (row: DemoRow) => boolean
  changes: Partial<DemoRow>
}

/** Keyed update (egress round 3): `where` names the row(s) by key columns (see db/scope.ts); no row matched → error. */
export interface BatchUpdateWhere {
  table: string
  where: RowScope
  changes: Partial<DemoRow>
}

export type BatchOperation = BatchInsert | BatchUpdate | BatchUpdateWhere

export interface DemoRepository {
  all(table: string): DemoRow[]
  find(table: string, predicate: (row: DemoRow) => boolean): DemoRow | undefined
  insert(table: string, row: DemoRow): DemoRow
  update(table: string, predicate: (row: DemoRow) => boolean, changes: Partial<DemoRow>): DemoRow | undefined
  remove(table: string, predicate: (row: DemoRow) => boolean): number
  applyBatch(operations: readonly BatchOperation[]): DemoRow[]
  snapshot(tableNames: readonly string[]): Record<string, DemoRow[]>
  reset(): void
}
