import { checkRecentQuery,type RecentChatMessagesQuery } from './recent-messages'
import { adminOverviewIn,firstAgencyMessagesIn,type AdminOverviewQuery,type AdminOverviewTotals } from './admin-overview'
import { adminBookingPageIn,adminDashboardTotalsIn,adminTopPairsIn,type AdminBookingPageQuery,type AdminDashboardQuery,type AdminDashboardTotals,type AdminPairQuery,type AdminPairRow } from './admin-dashboard'
import { AsyncPostgresStore } from './async-store'
import { getDbClient } from './client'
import { demoRepository as fixtureRepository } from '../demo/json-repository'
import type { BatchOperation, DemoRow } from '../demo/types'
import { AsyncLocalStorage } from 'node:async_hooks'
import { assertScope, matchesAny, matchesScope, scopeList, type RowScope, type TxScope } from './scope'
import { orderLockKeys } from './lock-keys'
import { fixtureProviderBookingCounts,fixtureProviderBookingPage,type ProviderBookingFilter,type ProviderBookingPageQuery } from './booking-list-query'
import { explorePoints } from '../explore/quality'

export interface ApplicationStore {
  all(name:string):Promise<DemoRow[]>
  find(name:string,predicate:(row:DemoRow)=>boolean):Promise<DemoRow|undefined>
  /** Keyed read: equality on non-empty values, executed in SQL. Prefer it to all()/find() on any table that grows. */
  /** A value may be a list (`column = ANY(list)`), so one query can read the rows of several keys. */
  where?(name:string,criteria:Readonly<Record<string,string|readonly string[]>>):Promise<DemoRow[]>
  /** Only the named columns of every row (for example page data without password_hash). */
  project?(name:string,columns:readonly string[]):Promise<DemoRow[]>
  /** Egress round 4: rows matching `where` (every row when omitted) with only the named `columns` (all when omitted); both run in SQL. */
  select?(name:string,query:{where?:RowScope|readonly RowScope[];columns?:readonly string[]}):Promise<DemoRow[]>
  /** Egress round 7: the first row matching `where` (by primary key), only the named `columns` (all when omitted); one SQL query with LIMIT 1.
   *  A '' or empty-list value matches nothing and runs no query (what find() with === gave). Use it instead of find() for a keyed lookup. */
  findBy?(name:string,where:RowScope,columns?:readonly string[]):Promise<DemoRow|undefined>
  /** Egress round 4: one count per value of `column` among the rows matching `where`; a GROUP BY in SQL. Empty values are skipped. */
  countBy?(name:string,column:string,where?:RowScope):Promise<Record<string,number>>
  /** Egress round 4: Explore popularity points per experience ({ experience_id, points }), summed in SQL (explore/quality.ts). */
  exploreQuality?():Promise<DemoRow[]>
  /** Egress round 5: messages of the given Chats, newest first per Chat: at most `limit` per Chat and/or only those sent after
   *  `after` (ISO time); one windowed query. Callers sort in history order (sent_at, message_id; Q6). */
  recentChatMessages?(query:RecentChatMessagesQuery):Promise<DemoRow[]>
  /** Egress round 6: totals of the admin overview (aggregates over bookings, chats and status history; admin-overview.ts). */
  adminOverview?(query:AdminOverviewQuery):Promise<AdminOverviewTotals>
  /** Admin dashboard (spec-ADM FR-003/009/010; admin-dashboard.ts): period totals, the top 10 pairs, one page of the booking table; all in SQL. */
  adminDashboardTotals?(query:AdminDashboardQuery):Promise<AdminDashboardTotals>
  adminTopPairs?(query:AdminPairQuery):Promise<AdminPairRow[]>
  adminBookingPage?(query:AdminBookingPageQuery):Promise<DemoRow[]>
  /** Egress round 6: first Agency message of each AI matching session (matching_session_id, sent_at, text). */
  firstAgencyMessages?(sessionIds:readonly string[]):Promise<DemoRow[]>
  /** On hold bookings with no payment report whose hold_expires_at is at or before `at`; the filter runs in SQL. */
  dueHolds?(at:Date,providerId?:string):Promise<DemoRow[]>
  /** H23: On hold bookings with no payment report (`reported`: only those with one) whose hold_expires_at is after `from` and at or before `to`; the filter runs in SQL. */
  holdsEndingBetween?(from:Date,to:Date,reported?:boolean):Promise<DemoRow[]>
  /** Approved Tour Agencies (agency_id, company_name) whose name contains `text` (case-insensitive; '' = all), by name, at most `limit`; filter, order and limit run in SQL. */
  activeAgencies?(text:string,limit:number):Promise<DemoRow[]>
  /** Workshop booking list: one count per status for a Provider (+ date range, + search); a GROUP BY in SQL. */
  providerBookingCounts?(filter:ProviderBookingFilter):Promise<Record<string,number>>
  /** Workshop booking list: one page, filtered, searched, ordered and limited in SQL. Rows carry experience_name and agency_name. */
  providerBookingPage?(query:ProviderBookingPageQuery):Promise<DemoRow[]>
  snapshot(names:readonly string[]):Promise<Record<string,DemoRow[]>>
  insert(name:string,row:DemoRow):Promise<DemoRow>
  /** Keyed update (egress round 3): every row matching `where` changes in one UPDATE; returns the first. Prefer it to update(). */
  updateWhere?(name:string,where:RowScope,changes:Partial<DemoRow>):Promise<DemoRow|undefined>
  /** Keyed delete; returns the number of rows removed. Prefer it to remove(). */
  removeWhere?(name:string,where:RowScope):Promise<number>
  /** Legacy: the predicate runs in JS, so PostgreSQL reads and locks the whole table. Refused in tests on PostgreSQL. */
  update(name:string,predicate:(row:DemoRow)=>boolean,changes:Partial<DemoRow>):Promise<DemoRow|undefined>
  remove(name:string,predicate:(row:DemoRow)=>boolean):Promise<number>
  applyBatch(operations:readonly BatchOperation[]):Promise<DemoRow[]>
  /** `spec` is a TxScope (declared rows only) or, legacy, table names (whole tables). The callback is synchronous. */
  transaction<T>(spec:readonly string[]|TxScope,work:(tables:Record<string,DemoRow[]>)=>T):Promise<T>
  /** `keys` are advisory lock keys (db/lock-keys.ts), sorted by the store; bare table names are legacy. */
  atomic<T>(keys:readonly string[],work:()=>Promise<T>):Promise<T>
}

const matches=(criteria:Readonly<Record<string,string|readonly string[]>>)=>(row:DemoRow)=>matchesScope(row,criteria)
// Ordinary tests explicitly use isolated fixtures. Live failures never fall back to JSON.
// Fixture rows for ordinary tests. Exported (PR #306, Vu Minh Thu); the live app never reads them as a fallback.
// In-process lock keys for fixtures: the same keys and order as PostgreSQL advisory locks, re-entrant per async context.
const heldKeys=new AsyncLocalStorage<Set<string>>()
declare global { var __habFixtureLockTails:Map<string,Promise<void>>|undefined }
async function acquireKey(key:string):Promise<()=>void> {
  const tails=globalThis.__habFixtureLockTails??=new Map()
  const previous=tails.get(key)??Promise.resolve()
  let release!:()=>void
  const mine=new Promise<void>(resolve=>{release=resolve})
  const tail=previous.then(()=>mine)
  tails.set(key,tail)
  await previous
  return ()=>{release();if(tails.get(key)===tail)tails.delete(key)}
}
async function fixtureAtomic<T>(keys:readonly string[],work:()=>Promise<T>):Promise<T> {
  const inherited=heldKeys.getStore()??new Set<string>(),taken:Array<{key:string;release:()=>void}>=[]
  try{
    for(const key of orderLockKeys(keys)){
      if(inherited.has(key))continue
      taken.push({key,release:await acquireKey(key)})
    }
    return await heldKeys.run(new Set([...inherited,...taken.map(item=>item.key)]),work)
  }finally{for(const item of taken.reverse())item.release()}
}
/** Scoped transaction on fixtures: the callback sees only the declared rows (so a scope that is too narrow fails in ordinary tests). */
function fixtureTransaction<T>(spec:readonly string[]|TxScope,work:(tables:Record<string,DemoRow[]>)=>T):T {
  if(Array.isArray(spec))return fixtureRepository().transaction(work)
  const scope=spec as TxScope,names=Object.keys(scope.tables)
  for(const name of names)for(const one of scopeList(scope.tables[name].where))assertScope(one)
  return fixtureRepository().transaction(all=>{
    const view:Record<string,DemoRow[]>={},origin:Record<string,Set<DemoRow>>={}
    for(const name of names){const rows=all[name]??=[];view[name]=rows.filter(row=>matchesAny(row,scope.tables[name].where));origin[name]=new Set(view[name])}
    const result=work(view)
    if(result instanceof Promise)throw new Error('Aggregate callbacks must be synchronous; use the SQL transaction API for async work')
    if(Object.keys(view).some(name=>!names.includes(name)))throw new Error('Undeclared aggregate table')
    for(const name of names){
      const kept=new Set(view[name])
      const next=all[name].filter(row=>!origin[name].has(row)||kept.has(row))
      for(const row of view[name])if(!origin[name].has(row))next.push(row)
      all[name]=next
    }
    return result
  })
}
const fixtureOperation=(operation:BatchOperation):BatchOperation=>'where' in operation?{table:operation.table,match:row=>matchesScope(row,operation.where),changes:operation.changes}:operation
const dueRows=(rows:DemoRow[],at:Date,providerId?:string)=>rows.filter(row=>row.status==='On hold'&&!row.paid_reported_at&&Date.parse(row.hold_expires_at)<=at.getTime()&&(!providerId||row.provider_id===providerId))
const endingBetween=(rows:DemoRow[],from:Date,to:Date,reported=false)=>rows.filter(row=>row.status==='On hold'&&!!row.paid_reported_at===reported&&Date.parse(row.hold_expires_at)>from.getTime()&&Date.parse(row.hold_expires_at)<=to.getTime())
const pick=(columns:readonly string[]|undefined)=>(row:DemoRow):DemoRow=>columns?Object.fromEntries(columns.map(column=>[column,row[column]??''])):row
const selectIn=async(read:(name:string)=>Promise<DemoRow[]>,name:string,query:{where?:RowScope|readonly RowScope[];columns?:readonly string[]})=>{
  const scopes=query.where?scopeList(query.where):undefined
  if(scopes&&!scopes.length)throw new Error('select() needs at least one scope')
  for(const one of scopes??[])assertScope(one)
  return(await read(name)).filter(row=>!scopes||scopes.some(one=>matchesScope(row,one))).map(pick(query.columns))
}
/** No row can match a '' or empty-list value (find() compared with ===); RowScope itself refuses them, so findBy answers undefined first. */
export const matchesNothing=(where:RowScope)=>Object.values(where).some(value=>value===''||(Array.isArray(value)&&value.length===0))
const findByIn=async(read:(name:string)=>Promise<DemoRow[]>,name:string,where:RowScope,columns?:readonly string[])=>{
  if(matchesNothing(where))return undefined
  assertScope(where)
  const row=(await read(name)).find(item=>matchesScope(item,where))
  return row&&pick(columns)(row)
}
const countByIn=async(read:(name:string)=>Promise<DemoRow[]>,name:string,column:string,where?:RowScope)=>{
  const counts:Record<string,number>={}
  for(const row of (await read(name)))if(row[column]&&(!where||matchesScope(row,where)))counts[row[column]]=(counts[row[column]]??0)+1
  return counts
}
const newestFirst=(a:DemoRow,b:DemoRow)=>(Date.parse(b.sent_at)-Date.parse(a.sent_at))||b.message_id.localeCompare(a.message_id)
const recentChatMessagesIn=async(read:(name:string)=>Promise<DemoRow[]>,query:RecentChatMessagesQuery)=>{
  checkRecentQuery(query)
  const ids=new Set(query.chatIds),after=query.after===undefined?undefined:Date.parse(query.after),groups=new Map<string,DemoRow[]>()
  for(const row of (await read('chat_messages')))if(ids.has(row.chat_session_id)&&(after===undefined||Date.parse(row.sent_at)>after))(groups.get(row.chat_session_id)??groups.set(row.chat_session_id,[]).get(row.chat_session_id)!).push(row)
  return [...groups.values()].flatMap(rows=>{rows.sort(newestFirst);return query.limit===undefined?rows:rows.slice(0,query.limit)})
}
const exploreQualityIn=async(read:(name:string)=>Promise<DemoRow[]>)=>{const [sessions,interactions]=await Promise.all([read('explore_sessions'),read('explore_interactions')]);return explorePoints(sessions,interactions)}
const activeAgenciesIn=async(read:(name:string)=>Promise<DemoRow[]>,text:string,limit:number):Promise<DemoRow[]>=>{
  const [profiles,accounts]=await Promise.all([read('agency_profiles'),read('user_accounts')]),approved=new Set(accounts.filter(row=>row.account_status==='Approved').map(row=>row.user_id)),needle=text.toLowerCase()
  return profiles.filter(row=>approved.has(row.user_id)&&row.company_name.toLowerCase().includes(needle)).sort((a,b)=>a.company_name.localeCompare(b.company_name)).slice(0,limit).map(row=>({agency_id:row.agency_id,company_name:row.company_name}))
}
export const fixtures:KeyedStore={
  all:async name=>fixtureRepository().all(name),
  find:async(name,predicate)=>fixtureRepository().find(name,predicate),
  where:async(name,criteria)=>(await fixtureRepository().all(name)).filter(matches(criteria)),
  project:async(name,columns)=>(await fixtureRepository().all(name)).map(row=>Object.fromEntries(columns.map(column=>[column,row[column]??'']))),
  select:async(name,query)=>selectIn(async table=>fixtureRepository().all(table),name,query),
  findBy:async(name,where,columns)=>findByIn(async table=>fixtureRepository().all(table),name,where,columns),
  countBy:async(name,column,where)=>countByIn(async table=>fixtureRepository().all(table),name,column,where),
  exploreQuality:async()=>exploreQualityIn(async table=>fixtureRepository().all(table)),
  recentChatMessages:async query=>recentChatMessagesIn(async table=>fixtureRepository().all(table),query),
  adminOverview:async query=>adminOverviewIn(async table=>fixtureRepository().all(table),query),
  adminDashboardTotals:async query=>adminDashboardTotalsIn(async table=>fixtureRepository().all(table),query),
  adminTopPairs:async query=>adminTopPairsIn(async table=>fixtureRepository().all(table),query),
  adminBookingPage:async query=>adminBookingPageIn(async table=>fixtureRepository().all(table),query),
  firstAgencyMessages:async ids=>firstAgencyMessagesIn(async table=>fixtureRepository().all(table),ids),
  dueHolds:async(at,providerId)=>dueRows(await fixtureRepository().all('bookings'),at,providerId),
  holdsEndingBetween:async(from,to,reported)=>endingBetween(await fixtureRepository().all('bookings'),from,to,reported),
  activeAgencies:async(text,limit)=>activeAgenciesIn(async name=>fixtureRepository().all(name),text,limit),
  providerBookingCounts:async filter=>{const [b,e,a]=await Promise.all(['bookings','experiences','agency_profiles'].map(name=>fixtureRepository().all(name)));return fixtureProviderBookingCounts(b,e,a,filter)},
  providerBookingPage:async query=>{const [b,e,a]=await Promise.all(['bookings','experiences','agency_profiles'].map(name=>fixtureRepository().all(name)));return fixtureProviderBookingPage(b,e,a,query)},
  snapshot:async names=>fixtureRepository().snapshot(names),
  insert:async(name,row)=>fixtureRepository().insert(name,row),
  update:async(name,predicate,changes)=>fixtureRepository().update(name,predicate,changes),
  remove:async(name,predicate)=>fixtureRepository().remove(name,predicate),
  updateWhere:async(name,where,changes)=>{assertScope(where);return fixtureRepository().transaction(all=>{let first:DemoRow|undefined;for(const row of all[name]??[])if(matchesScope(row,where)){Object.assign(row,changes);first??={...row}};return first})},
  removeWhere:async(name,where)=>{assertScope(where);return fixtureRepository().remove(name,row=>matchesScope(row,where))},
  applyBatch:async operations=>fixtureRepository().applyBatch(operations.map(fixtureOperation)),
  transaction:async(spec,work)=>fixtureTransaction(spec,work),
  atomic:async(keys,work)=>fixtureAtomic(keys,work),
}
const override=new AsyncLocalStorage<ApplicationStore>()
/** Isolate hosted rollback tests without changing the process-wide production adapter. */
export function withApplicationStore<T>(store:ApplicationStore,work:()=>Promise<T>):Promise<T>{return override.run(store,work)}
let postgres:KeyedStore|undefined
/** Every store the app can run on offers keyed reads; a hand-made test store without them falls back to scanning all(). */
export type KeyedStore=ApplicationStore&Required<Pick<ApplicationStore,'where'|'project'|'select'|'findBy'|'countBy'|'exploreQuality'|'recentChatMessages'|'adminOverview'|'firstAgencyMessages'|'dueHolds'|'holdsEndingBetween'|'activeAgencies'|'updateWhere'|'removeWhere'|'providerBookingCounts'|'providerBookingPage'>>
function keyed(store:ApplicationStore):KeyedStore {
  if(store.where&&store.project&&store.select&&store.findBy&&store.countBy&&store.exploreQuality&&store.recentChatMessages&&store.adminOverview&&store.firstAgencyMessages&&store.dueHolds&&store.holdsEndingBetween&&store.activeAgencies&&store.updateWhere&&store.removeWhere&&store.providerBookingCounts&&store.providerBookingPage)return store as KeyedStore
  return Object.assign(Object.create(store),{
    where:store.where??(async(name:string,criteria:Readonly<Record<string,string>>)=>(await store.all(name)).filter(matches(criteria))),
    project:store.project??(async(name:string,columns:readonly string[])=>(await store.all(name)).map(row=>Object.fromEntries(columns.map(column=>[column,row[column]??''])))),
    select:store.select??((name:string,query:{where?:RowScope|readonly RowScope[];columns?:readonly string[]})=>selectIn(table=>store.all(table),name,query)),
    findBy:store.findBy??((name:string,where:RowScope,columns?:readonly string[])=>findByIn(table=>store.all(table),name,where,columns)),
    countBy:store.countBy??((name:string,column:string,where?:RowScope)=>countByIn(table=>store.all(table),name,column,where)),
    exploreQuality:store.exploreQuality??(()=>exploreQualityIn(table=>store.all(table))),
    recentChatMessages:store.recentChatMessages??((query:RecentChatMessagesQuery)=>recentChatMessagesIn(table=>store.all(table),query)),
    adminOverview:store.adminOverview??((query:AdminOverviewQuery)=>adminOverviewIn(table=>store.all(table),query)),
    firstAgencyMessages:store.firstAgencyMessages??((ids:readonly string[])=>firstAgencyMessagesIn(table=>store.all(table),ids)),
    dueHolds:store.dueHolds??(async(at:Date,providerId?:string)=>dueRows(await store.all('bookings'),at,providerId)),
    holdsEndingBetween:store.holdsEndingBetween??(async(from:Date,to:Date,reported?:boolean)=>endingBetween(await store.all('bookings'),from,to,reported)),
    activeAgencies:store.activeAgencies??((text:string,limit:number)=>activeAgenciesIn(name=>store.all(name),text,limit)),
    providerBookingCounts:store.providerBookingCounts??(async(filter:ProviderBookingFilter)=>{const [b,e,a]=await Promise.all(['bookings','experiences','agency_profiles'].map(name=>store.all(name)));return fixtureProviderBookingCounts(b,e,a,filter)}),
    providerBookingPage:store.providerBookingPage??(async(query:ProviderBookingPageQuery)=>{const [b,e,a]=await Promise.all(['bookings','experiences','agency_profiles'].map(name=>store.all(name)));return fixtureProviderBookingPage(b,e,a,query)}),
    updateWhere:store.updateWhere??(async(name:string,where:RowScope,changes:Partial<DemoRow>)=>store.update(name,row=>matchesScope(row,where),changes)),
    removeWhere:store.removeWhere??(async(name:string,where:RowScope)=>store.remove(name,row=>matchesScope(row,where))),
  }) as KeyedStore
}
export function demoRepository():KeyedStore {
  if(override.getStore())return keyed(override.getStore()!)
  if(process.env.NODE_ENV==='test'&&process.env.HAB_TEST_POSTGRES!=='1')return fixtures
  return postgres??=keyed(new AsyncPostgresStore(getDbClient()))
}
