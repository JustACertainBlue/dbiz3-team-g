import type { ApplicationStore } from '@/lib/db/application-store'
import { demoRepository } from '@/lib/db/application-store'
import type { DemoRow } from '@/lib/demo/types'
import { matchesAny, matchesScope, type RowScope, type TxScope } from '@/lib/db/scope'

// Egress meter. Wraps the isolated fixture store and charges every call the way AsyncPostgresStore
// does against the pooler: all / find / update / remove / snapshot / transaction read the WHOLE table
// (SELECT * with the predicate applied in JS); where / dueHolds / holdsEndingBetween / project read only what SQL returns.
export interface Meter {
  rows: number
  bytes: number
  queries: number
  atomic: number
  /** lock keys taken by atomic(), in call order */
  lockKeys: string[]
  /** legacy table-name locks / whole-table write paths still used */
  legacy: number
  /** rows named by keyed writes (updateWhere / removeWhere / where-updates) */
  keyedWrites: number
  /** whole-table reads per table (the expensive kind) */
  scans: Record<string, number>
  /** rows read per table */
  byTable: Record<string, number>
  reset(): void
}

export function countingStore(): { store: ApplicationStore; meter: Meter } {
  const inner = demoRepository() as ApplicationStore & Record<string, any>
  const meter: Meter = {
    rows: 0, bytes: 0, queries: 0, atomic: 0, lockKeys: [], legacy: 0, keyedWrites: 0, scans: {}, byTable: {},
    reset() { this.rows = 0; this.bytes = 0; this.queries = 0; this.atomic = 0; this.lockKeys = []; this.legacy = 0; this.keyedWrites = 0; this.scans = {}; this.byTable = {} },
  }
  const charge = (table: string, rows: readonly DemoRow[], scan: boolean) => {
    meter.queries += 1
    meter.rows += rows.length
    meter.byTable[table] = (meter.byTable[table] ?? 0) + rows.length
    meter.bytes += rows.reduce((sum, row) => sum + JSON.stringify(row).length, 0)
    if (scan) meter.scans[table] = (meter.scans[table] ?? 0) + 1
  }
  const scanOf = async (table: string) => { charge(table, await inner.all(table), true) }
  const store: Record<string, unknown> = {
    all: async (name: string) => { const rows = await inner.all(name); charge(name, rows, true); return rows },
    find: async (name: string, predicate: (row: DemoRow) => boolean) => { await scanOf(name); return inner.find(name, predicate) },
    snapshot: async (names: readonly string[]) => { for (const name of names) await scanOf(name); return inner.snapshot(names) },
    insert: async (name: string, row: DemoRow) => inner.insert(name, row),
    update: async (name: string, predicate: (row: DemoRow) => boolean, changes: Partial<DemoRow>) => { meter.legacy += 1; await scanOf(name); return inner.update(name, predicate, changes) },
    remove: async (name: string, predicate: (row: DemoRow) => boolean) => { meter.legacy += 1; await scanOf(name); return inner.remove(name, predicate) },
    updateWhere: async (name: string, where: RowScope, changes: Partial<DemoRow>) => { meter.keyedWrites += 1; meter.queries += 1; return inner.updateWhere!(name, where, changes) },
    removeWhere: async (name: string, where: RowScope) => { meter.keyedWrites += 1; meter.queries += 1; return inner.removeWhere!(name, where) },
    applyBatch: async (operations: Parameters<ApplicationStore['applyBatch']>[0]) => {
      for (const operation of operations) {
        if ('match' in operation) { meter.legacy += 1; await scanOf(operation.table) } else if ('where' in operation) { meter.keyedWrites += 1; meter.queries += 1 }
      }
      return inner.applyBatch(operations)
    },
    transaction: async (spec: readonly string[] | TxScope, work: (tables: Record<string, DemoRow[]>) => unknown) => {
      if (Array.isArray(spec)) { meter.legacy += spec.length; for (const name of spec as readonly string[]) await scanOf(name) }
      else {
        // The way PostgreSQL does it: only the rows matching each table's scope are read.
        for (const [name, scope] of Object.entries((spec as TxScope).tables)) charge(name, (await inner.all(name)).filter((row: DemoRow) => matchesAny(row, scope.where)), false)
        meter.lockKeys.push(...((spec as TxScope).locks ?? []))
      }
      return inner.transaction(spec, work)
    },
    atomic: async (keys: readonly string[], work: () => Promise<unknown>) => { meter.atomic += 1; meter.lockKeys.push(...keys); meter.legacy += keys.filter(key => !key.includes(':')).length; return inner.atomic(keys, work) },
  }
  // Keyed reads exist only after the egress fix; before it the production code never calls them.
  void matchesScope
  // Egress round 4: one SQL query each, charged by what comes back (countBy: one row per group; exploreQuality: one per experience).
  store.countBy = async (name: string, column: string, where?: RowScope) => { const counts = await inner.countBy!(name, column, where); charge(name, Object.keys(counts).map(value => ({ value })) as unknown as DemoRow[], false); return counts }
  // Egress round 5: one windowed SELECT of chat_messages, charged by the rows that come back.
  store.recentChatMessages = async (query: any) => { const rows = await inner.recentChatMessages!(query); charge('chat_messages', rows, false); return rows }
  // Egress round 6: aggregate statements over bookings (charged by the rows they return) and the first Agency message per session.
  store.adminOverview = async (query: any) => {
    const totals = await inner.adminOverview!(query)
    charge('bookings', [...totals.monthly, ...totals.providerTotals, ...totals.agencyTotals, ...(totals.scopeAgencyIds ?? []).map((value: string) => ({ value })), {}, {}, {}] as unknown as DemoRow[], false)
    return totals
  }
  // Admin dashboard (spec-ADM FR-003/009/010): aggregates, at most ten pairs, one page of bookings.
  store.adminDashboardTotals = async (query: any) => {
    const totals = await inner.adminDashboardTotals!(query)
    charge('bookings', [...totals.daily, ...(totals.scopeAgencyIds ?? []).map((value: string) => ({ value })), {}, {}, {}] as unknown as DemoRow[], false)
    return totals
  }
  for (const method of ['adminTopPairs', 'adminBookingPage'] as const) store[method] = async (query: any) => { const rows = await (inner[method] as any)(query); charge('bookings', rows, false); return rows }
  store.firstAgencyMessages = async (ids: any) => { const rows = await inner.firstAgencyMessages!(ids); charge('matching_messages', rows, false); return rows }
  // Egress round 7: one keyed SELECT … LIMIT 1, charged by the row that comes back (none for '' values: no query).
  store.findBy = async (name: string, where: RowScope, columns?: readonly string[]) => {
    if (Object.values(where).some(value => value === '' || (Array.isArray(value) && value.length === 0))) return undefined
    const row = await inner.findBy!(name, where, columns); charge(name, row ? [row] : [], false); return row
  }
  store.exploreQuality = async () => { const rows = await inner.exploreQuality!(); charge('explore_interactions', rows, false); return rows }
  for (const method of ['where', 'dueHolds', 'holdsEndingBetween', 'project', 'select'] as const) {
    store[method] = async (...args: any[]) => {
      const rows = (await (inner[method] as (...a: any[]) => Promise<DemoRow[]>)(...args))
      charge(String(args[0] instanceof Date ? 'bookings' : args[0]), rows, false)
      return rows
    }
  }
  // One SQL query that returns only the matching rows (like where): charged by what comes back.
  store.activeAgencies = async (text: string, limit: number) => { const rows = await inner.activeAgencies!(text, limit); charge('agency_profiles', rows, false); return rows }
  // Workshop booking list (H14): one SQL query each; charged by the rows that come back (counts: one row per status).
  store.providerBookingPage = async (query: any) => { const rows = await inner.providerBookingPage!(query); charge('bookings', rows, false); return rows }
  store.providerBookingCounts = async (filter: any) => { const counts = await inner.providerBookingCounts!(filter); charge('bookings', Object.keys(counts).map(status => ({ status })) as unknown as DemoRow[], false); return counts }
  return { store: store as unknown as ApplicationStore, meter }
}
