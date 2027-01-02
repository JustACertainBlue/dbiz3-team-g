import { randomUUID } from 'node:crypto'
import type { DbClient,SqlExecutor } from './client'
import type { DemoRow,BatchOperation } from '../demo/types'
import { legacyRow } from './repository'
import { invalidateReadCache } from './read-cache'
import { isLegacyLockKey,orderLockKeys } from './lock-keys'
import { EMPTY,assertScope,lockOrderOf,scopeColumn,scopeList,type RowScope,type TableScope,type TxScope } from './scope'
import { logger } from '../log'
import { checkRecentQuery,type RecentChatMessagesQuery } from './recent-messages'
import { hanoiStart,checkOverviewQuery,overviewBounds,type AdminOverviewQuery,type AdminOverviewTotals } from './admin-overview'
import { ADMIN_BOOKING_COLUMNS,checkBookingPage,checkPeriod,COLLABORATION_STATUSES,hanoiEnd,STATUS_LIFECYCLE,TOP_PAIRS,type AdminBookingPageQuery,type AdminDashboardQuery,type AdminDashboardTotals,type AdminPairQuery,type AdminPairRow,type AdminPeriodQuery } from './admin-dashboard'
import { recordDbRead,type DbReadOp } from '../observability/metrics'
import { containsPattern,PROVIDER_LIST_COLUMNS,type ProviderBookingFilter,type ProviderBookingPageQuery } from './booking-list-query'

type Table={schema:string;name:string;columns:Array<{name:string;nullable:boolean}>;keys:string[]}
const quote=(name:string)=>{if(!/^[a-z][a-z0-9_]*$/.test(name))throw new Error('Invalid identifier');return `"${name}"`}
const qualified=(table:Table)=>`${quote(table.schema)}.${quote(table.name)}`

/** First stack frame outside this file: "file:line" only, never data. */
function callSite():string {
  for(const line of (new Error().stack??'').split('\n').slice(2)){
    if(line.includes('async-store'))continue
    const match=/\(?([^()\s]+:\d+):\d+\)?$/.exec(line.trim())
    if(match)return match[1].replace(/^.*\/(src|tests)\//,'$1/')
  }
  return 'unknown'
}
/** A write that still reads/locks a whole table (or locks a table name). Tests refuse it; production logs it and runs the old way. */
export function legacyWritePath(kind:string,table:string):void {
  const where=callSite()
  if(process.env.NODE_ENV==='test')throw new Error(`Full-table write path refused in tests: ${kind} ${table} at ${where}; declare a row scope or lock key`)
  logger.warn('legacy full-table write path', { kind, table, where })
}

/** Async compatibility contract for existing domain services, with SQL-enforced atomic writes. */
export class AsyncPostgresStore {
  private metadata?:Promise<Map<string,Table>>
  constructor(private readonly database:DbClient){}
  /** Every SELECT that returns rows goes through here: rows and an egress estimate are counted per table (db_rows_read_total). */
  private async read(op:DbReadOp,table:string,sql:string,values?:unknown[],executor:SqlExecutor=this.database):Promise<DemoRow[]> {
    const rows=(await executor.query(sql,values)).rows as Record<string,unknown>[]
    recordDbRead(table,op,rows)
    return rows.map(legacyRow)
  }
  /** Direct keyed SQL for read paths that must not load whole tables (media access, step 2A). */
  executor():SqlExecutor{return this.database}
  private tables() {
    return this.metadata??=this.database.query(`SELECT n.nspname AS schema,c.relname AS name,
      (SELECT json_agg(json_build_object('name',a.attname,'nullable',NOT a.attnotnull) ORDER BY a.attnum)
       FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS columns,
      (SELECT array_agg(a.attname::text ORDER BY key.ordinality) FROM pg_index i
       CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY AS key(attnum,ordinality)
       JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=key.attnum WHERE i.indrelid=c.oid AND i.indisprimary) AS keys
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE c.relkind='r' AND (n.nspname='public' OR n.nspname='hab_runtime')`)
      .then(result=>new Map(result.rows.map(row=>[row.name,{schema:row.schema,name:row.name,columns:row.columns,keys:row.keys||[]} as Table])))
  }
  private async table(name:string){const table=(await this.tables()).get(name);if(!table)throw new Error(`Unknown persisted table: ${name}`);return table}
  /** Advisory locks in the fixed order of lock-keys.ts. A key without ':' is a legacy table-name lock. */
  private async lock(tx:SqlExecutor,keys:readonly string[]) {
    for(const key of orderLockKeys(keys)){
      if(isLegacyLockKey(key))legacyWritePath('lock',key)
      await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`hab:${key}`])
    }
  }
  /** Lock keys (lock-keys.ts) held for the whole unit of work; nested store calls join the same transaction. */
  async atomic<T>(keys:readonly string[],work:()=>Promise<T>):Promise<T> {
    return this.database.transaction(async tx=>{
      await this.lock(tx,keys)
      await tx.query('SET CONSTRAINTS ALL DEFERRED')
      return work()
    })
  }
  /** WHERE clause of a RowScope; `start` is the first $ index. */
  private filter(table:Table,scope:RowScope,start=1):{sql:string;values:unknown[]} {
    assertScope(scope)
    const known=new Set(table.columns.map(column=>column.name)),parts:string[]=[],values:unknown[]=[]
    for(const [key,value] of Object.entries(scope)){
      const {column,lower}=scopeColumn(key)
      if(!known.has(column))throw new Error(`Unmapped persisted field: ${table.name}.${column}`)
      const sql=lower?`lower(${quote(column)})`:quote(column)
      if(value===EMPTY){parts.push(`${sql} IS NULL`);continue}
      values.push(typeof value==='string'?[value]:[...(value as readonly string[])]);parts.push(`${sql}=ANY($${start+values.length-1})`)
    }
    return {sql:parts.join(' AND '),values}
  }
  /** Rows of one declared table matching its scope, locked as declared, ordered by primary key (stable lock order). */
  private async loadScoped(tx:SqlExecutor,table:Table,scope:TableScope):Promise<DemoRow[]> {
    if(!table.keys.length)throw new Error(`Missing primary key for ${table.name}`)
    const known=new Set(table.columns.map(column=>column.name))
    for(const column of scope.columns??[])if(!known.has(column))throw new Error(`Unmapped persisted field: ${table.name}.${column}`)
    const selected=scope.columns?[...new Set([...table.keys,...scope.columns])].map(quote).join(','):'*'
    const lock=scope.lock??'update',suffix=lock==='update'?' FOR UPDATE':lock==='share'?' FOR SHARE':''
    const order=table.keys.map(quote).join(',')
    const byId=new Map<string,DemoRow>()
    for(const one of scopeList(scope.where)){
      const {sql,values}=this.filter(table,one)
      for(const row of await this.read('scoped_tx',table.name,`SELECT ${selected} FROM ${qualified(table)} WHERE ${sql} ORDER BY ${order}${suffix}`,values,tx))byId.set(JSON.stringify(table.keys.map(key=>row[key])),row)
    }
    return [...byId.values()]
  }
  /** Aggregate unit of work: only the declared rows are read, locked and diffed; changed rows only are written back. */
  private async scopedTransaction<T>(spec:TxScope,work:(tables:Record<string,DemoRow[]>)=>T):Promise<T> {
    const names=lockOrderOf(Object.keys(spec.tables))
    const definitions=await Promise.all(names.map(name=>this.table(name)))
    return this.database.transaction(async tx=>{
      await this.lock(tx,spec.locks??[])
      await tx.query('SET CONSTRAINTS ALL DEFERRED')
      const before:Record<string,DemoRow[]>={}
      for(const table of definitions)before[table.name]=await this.loadScoped(tx,table,spec.tables[table.name])
      const tables=structuredClone(before)
      const result=work(tables)
      if(result instanceof Promise)throw new Error('Aggregate callbacks must be synchronous; use the SQL transaction API for async work')
      if(Object.keys(tables).some(name=>!names.includes(name)))throw new Error('Undeclared aggregate table')
      await this.writeBack(tx,definitions,before,tables,spec.tables)
      return result
    })
  }
  /** Transitional whole-table aggregate (legacy): every declared table is read and locked completely. */
  private async legacyTransaction<T>(names:readonly string[],work:(tables:Record<string,DemoRow[]>)=>T):Promise<T> {
    for(const name of new Set(names))legacyWritePath('transaction',name)
    const definitions=await Promise.all([...new Set(names)].sort().map(name=>this.table(name)))
    return this.database.transaction(async tx=>{
      await this.lock(tx,names)
      await tx.query('SET CONSTRAINTS ALL DEFERRED')
      const before:Record<string,DemoRow[]>={}
      for(const table of definitions)before[table.name]=await this.read('legacy_tx',table.name,`SELECT * FROM ${qualified(table)} FOR UPDATE`,undefined,tx)
      const tables=structuredClone(before)
      const result=work(tables)
      if(result instanceof Promise)throw new Error('Aggregate callbacks must be synchronous; use the SQL transaction API for async work')
      if(Object.keys(tables).some(name=>!names.includes(name)))throw new Error('Undeclared aggregate table')
      await this.writeBack(tx,definitions,before,tables)
      return result
    })
  }
  private async writeBack(tx:SqlExecutor,definitions:Table[],before:Record<string,DemoRow[]>,tables:Record<string,DemoRow[]>,scopes?:Readonly<Record<string,TableScope>>) {
    const identity=(table:Table,row:DemoRow)=>JSON.stringify(table.keys.map(key=>row[key]))
    for(const table of definitions){
      const columns=scopes?.[table.name]?.columns
      const original=new Map(before[table.name].map(row=>[identity(table,row),row]))
      const remaining=new Set<string>()
      for(const row of tables[table.name]){
        if(table.schema==='hab_runtime'&&!row.runtime_id)row.runtime_id=randomUUID()
        const id=identity(table,row),old=original.get(id)
        remaining.add(id)
        if(!old)await this.insertInto(tx,table,row)
        else {
          const changes=Object.fromEntries(Object.entries(row).filter(([key,value])=>old[key]!==value&&(!columns||key in old)))
          if(Object.keys(changes).length)await this.updateRow(tx,table,old,changes)
        }
      }
      for(const [id,row] of original)if(!remaining.has(id)){const key=this.key(table,row);await tx.query(`DELETE FROM ${qualified(table)} WHERE ${key.sql}`,key.values)}
    }
  }
  async all(name:string):Promise<DemoRow[]> {const table=await this.table(name);return this.read('all',name,`SELECT * FROM ${qualified(table)}`)}
  // Writes drop the in-process read cache for the tables they touch (see read-cache.ts), even when they fail.
  async transaction<T>(spec:readonly string[]|TxScope,work:(tables:Record<string,DemoRow[]>)=>T):Promise<T>{
    const names=Array.isArray(spec)?spec as readonly string[]:Object.keys((spec as TxScope).tables)
    try{return Array.isArray(spec)?await this.legacyTransaction(spec as readonly string[],work):await this.scopedTransaction(spec as TxScope,work)}finally{invalidateReadCache(names)}
  }
  async insert(name:string,row:DemoRow){try{return await this.insertRaw(name,row)}finally{invalidateReadCache([name])}}
  /** Keyed update: every row matching `where` changes in one UPDATE; returns the first updated row. */
  async updateWhere(name:string,where:RowScope,changes:Partial<DemoRow>){try{return await this.updateWhereRaw(name,where,changes)}finally{invalidateReadCache([name])}}
  async removeWhere(name:string,where:RowScope){try{return await this.removeWhereRaw(name,where)}finally{invalidateReadCache([name])}}
  /** Legacy: reads and locks the whole table, applies the predicate in JS. */
  async update(name:string,predicate:(row:DemoRow)=>boolean,changes:Partial<DemoRow>){try{return await this.updateRaw(name,predicate,changes)}finally{invalidateReadCache([name])}}
  async remove(name:string,predicate:(row:DemoRow)=>boolean){try{return await this.removeRaw(name,predicate)}finally{invalidateReadCache([name])}}
  async applyBatch(operations:readonly BatchOperation[]){try{return await this.applyBatchRaw(operations)}finally{invalidateReadCache(operations.map(operation=>operation.table))}}
  async where(name:string,criteria:Readonly<Record<string,string|readonly string[]>>):Promise<DemoRow[]> {
    const table=await this.table(name),entries=Object.entries(criteria)
    if(!entries.length||entries.some(([,value])=>value===''||(typeof value!=='string'&&value.length===0)))throw new Error('where() needs non-empty criteria')
    const {sql,values}=this.filter(table,criteria) // keys may be 'lower(col)' for case-insensitive lookups
    try{return await this.read('where',name,`SELECT * FROM ${qualified(table)} WHERE ${sql}`,values)}
    catch(error){if((error as {code?:string})?.code==='22P02')return[];throw error} // a malformed uuid from a request matches nothing
  }
  /** Only the named columns of every row. */
  async project(name:string,columns:readonly string[]):Promise<DemoRow[]> {
    const table=await this.table(name),known=new Set(table.columns.map(column=>column.name))
    for(const column of columns)if(!known.has(column))throw new Error(`Unmapped persisted field: ${name}.${column}`)
    return this.read('project',name,`SELECT ${columns.map(quote).join(',')} FROM ${qualified(table)}`)
  }
  /** Egress round 4: rows matching `where` (several scopes are ORed; all rows when omitted), only the named columns (all when omitted). One query. */
  async select(name:string,query:{where?:RowScope|readonly RowScope[];columns?:readonly string[]}):Promise<DemoRow[]> {
    const table=await this.table(name),known=new Set(table.columns.map(column=>column.name))
    for(const column of query.columns??[])if(!known.has(column))throw new Error(`Unmapped persisted field: ${name}.${column}`)
    const columns=query.columns?query.columns.map(quote).join(','):'*'
    let filter:{sql:string;values:unknown[]}|undefined
    if(query.where){
      const scopes=scopeList(query.where),values:unknown[]=[],parts:string[]=[]
      if(!scopes.length)throw new Error('select() needs at least one scope')
      for(const one of scopes){const part=this.filter(table,one,values.length+1);values.push(...part.values);parts.push(`(${part.sql})`)}
      filter={sql:parts.join(' OR '),values}
    }
    try{return await this.read(query.where?'select':'project',name,`SELECT ${columns} FROM ${qualified(table)}${filter?` WHERE ${filter.sql}`:''}`,filter?.values)}
    catch(error){if((error as {code?:string})?.code==='22P02')return[];throw error} // a malformed uuid from a request matches nothing
  }
  /** Egress round 7: the first row matching `where`, ordered by primary key, LIMIT 1; only `columns` (all when omitted). '' matches nothing (no query). */
  async findBy(name:string,where:RowScope,columns?:readonly string[]):Promise<DemoRow|undefined> {
    if(Object.values(where).some(value=>value===''||(Array.isArray(value)&&value.length===0)))return undefined
    const table=await this.table(name),known=new Set(table.columns.map(column=>column.name))
    for(const column of columns??[])if(!known.has(column))throw new Error(`Unmapped persisted field: ${name}.${column}`)
    const {sql,values}=this.filter(table,where)
    const order=table.keys.length?` ORDER BY ${table.keys.map(quote).join(',')}`:''
    try{return(await this.read('find_by',name,`SELECT ${columns?columns.map(quote).join(','):'*'} FROM ${qualified(table)} WHERE ${sql}${order} LIMIT 1`,values))[0]}
    catch(error){if((error as {code?:string})?.code==='22P02')return undefined;throw error} // a malformed uuid from a request matches nothing
  }
  /** Egress round 4: one count per value of `column` among the rows matching `where` (GROUP BY in SQL); NULL values are skipped. */
  async countBy(name:string,column:string,where?:RowScope):Promise<Record<string,number>> {
    const table=await this.table(name)
    if(!table.columns.some(item=>item.name===column))throw new Error(`Unmapped persisted field: ${name}.${column}`)
    const filter=where?this.filter(table,where):undefined
    const rows=await this.read('aggregate',name,`SELECT ${quote(column)} AS value,count(*)::int AS n FROM ${qualified(table)} WHERE ${quote(column)} IS NOT NULL${filter?` AND ${filter.sql}`:''} GROUP BY ${quote(column)}`,filter?.values)
    return Object.fromEntries(rows.map(row=>[row.value,Number(row.n)]))
  }
  /** Egress round 4: Explore popularity points per experience (the weights of explorePoints in explore/quality.ts),
   *  summed in SQL over the interactions of tracked sessions; at most one row per experience leaves the database. */
  async exploreQuality():Promise<DemoRow[]> {
    const [interactions,sessions]=await Promise.all([this.table('explore_interactions'),this.table('explore_sessions')])
    return this.read('aggregate','explore_interactions',`SELECT i.experience_id,sum(CASE WHEN i.action_type IN ('request_quote','open_chat') THEN 3 WHEN i.action_type='click_card' THEN 2 WHEN i.action_type='view_detail' THEN 1 ELSE 0 END)::int AS points
      FROM ${qualified(interactions)} i JOIN ${qualified(sessions)} s ON s.session_id=i.session_id
      WHERE i.experience_id IS NOT NULL AND (s.tracking_scope='Personalized' OR (s.tracking_scope='Anonymous Analytics' AND s.analytics_consent::text='true'))
      GROUP BY i.experience_id`)
  }
  /** Egress round 5: newest messages per Chat (row_number() per chat_session_id) and/or those sent after a time; only those rows
   *  leave the database. Index: chat_messages (chat_session_id, sent_at) if present, else the chat_session_id lookup. */
  async recentChatMessages(query:RecentChatMessagesQuery):Promise<DemoRow[]> {
    checkRecentQuery(query)
    const table=await this.table('chat_messages'),values:unknown[]=[[...query.chatIds]]
    let where='chat_session_id = ANY($1::uuid[])'
    if(query.after!==undefined){values.push(new Date(query.after).toISOString());where+=` AND sent_at > $${values.length}`}
    let sql=`SELECT * FROM ${qualified(table)} WHERE ${where}`
    if(query.limit!==undefined){values.push(query.limit);sql=`SELECT * FROM (SELECT m.*,row_number() OVER (PARTITION BY chat_session_id ORDER BY sent_at DESC, message_id DESC) AS rn FROM ${qualified(table)} m WHERE ${where}) ranked WHERE rn <= $${values.length}`}
    try{return (await this.read('list','chat_messages',sql,values)).map(({rn:_rank,...row})=>row as DemoRow)}
    catch(error){if((error as {code?:string})?.code==='22P02')return[];throw error} // a malformed uuid from a request matches nothing
  }
  /** Egress round 6: the admin overview totals in six aggregate statements (Hanoi days and months: AT TIME ZONE
   *  'Asia/Ho_Chi_Minh'); each returns a handful of rows (months × statuses, one per workshop / company, one count row).
   *  The range filter on created_at uses bookings_created_status_idx; "latest move to Booked" uses booking_status_history_asof_idx. */
  async adminOverview(query:AdminOverviewQuery):Promise<AdminOverviewTotals> {
    checkOverviewQuery(query)
    const [bookings,chats,history]=await Promise.all([this.table('bookings'),this.table('chat_sessions'),this.table('booking_status_history')])
    const b=qualified(bookings),c=qualified(chats),h=qualified(history),bounds=overviewBounds(query)
    const scoped=query.providerIds!==null,ids=[...(query.providerIds??[])]
    // Range statements: $1 range start, $2 range end (exclusive), $3 the workshops of the village when scoped.
    const scope=(alias:string,at:number)=>scoped?` AND ${alias}.provider_id = ANY($${at}::uuid[])`:''
    const range=[bounds.rangeStart,bounds.rangeEnd,...(scoped?[ids]:[])]
    const inRange=`b.created_at >= $1::timestamptz AND b.created_at < $2::timestamptz${scope('b',3)}`
    const number=(value:unknown)=>Number(value??0)
    const [monthly,providers,agencies,funnel,money,scopeAgencies]=await Promise.all([
      this.read('aggregate','bookings',`SELECT to_char(b.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM') AS month,b.status,count(*)::int AS n FROM ${b} b WHERE ${inRange} GROUP BY 1,2`,range),
      this.read('aggregate','bookings',`SELECT b.provider_id,count(*)::int AS bookings,sum(b.group_size)::int AS guests FROM ${b} b WHERE ${inRange} AND b.status <> 'Cancelled' GROUP BY b.provider_id`,range),
      this.read('aggregate','bookings',`SELECT b.agency_id,count(*)::int AS bookings,sum(b.group_size)::int AS guests FROM ${b} b WHERE ${inRange} AND b.status <> 'Cancelled' GROUP BY b.agency_id`,range),
      this.read('aggregate','chat_sessions',`WITH c AS (SELECT s.chat_session_id FROM ${c} s WHERE s.started_at >= $1::timestamptz AND s.started_at < $2::timestamptz${scope('s',3)}),
        f AS (SELECT b.source_chat_session_id AS chat,b.status FROM ${b} b WHERE ${inRange} AND b.source_chat_session_id IN (SELECT chat_session_id FROM c))
        SELECT (SELECT count(*) FROM c)::int AS chats,count(DISTINCT chat)::int AS with_booking,
          count(DISTINCT chat) FILTER (WHERE status IN ('Booked','Completed'))::int AS paid,count(DISTINCT chat) FILTER (WHERE status = 'Completed')::int AS completed FROM f`,range),
      // $1/$2 month of `to`, $3/$4 month of today, $5 the workshops when scoped.
      this.read('aggregate','bookings',`WITH paid AS (SELECT b.booking_id,b.agreed_price_total FROM ${b} b WHERE b.status = 'Booked'${scope('b',5)}),
        latest AS (SELECT x.booking_id,max(x.changed_at) AS at FROM ${h} x WHERE x.to_status = 'Booked' AND x.booking_id IN (SELECT booking_id FROM paid) GROUP BY x.booking_id),
        month AS (SELECT p.agreed_price_total FROM paid p JOIN latest l USING (booking_id) WHERE l.at >= $1::timestamptz AND l.at < $2::timestamptz)
        SELECT (SELECT count(*) FROM month)::int AS tx_count,(SELECT coalesce(sum(agreed_price_total),0) FROM month)::text AS tx_total,
          (SELECT count(*) FROM ${b} b WHERE b.created_at >= $3::timestamptz AND b.created_at < $4::timestamptz${scope('b',5)})::int AS this_month`,
        [bounds.txStart,bounds.txEnd,bounds.monthStart,bounds.monthEnd,...(scoped?[ids]:[])]),
      scoped?this.read('aggregate','bookings',`SELECT b.agency_id FROM ${b} b WHERE b.provider_id = ANY($1::uuid[]) UNION SELECT s.agency_id FROM ${c} s WHERE s.provider_id = ANY($1::uuid[])`,[ids]):Promise.resolve([] as DemoRow[]),
    ])
    const f:DemoRow=funnel[0]??{},m:DemoRow=money[0]??{}
    return {
      monthly:monthly.map(row=>({month:String(row.month),status:String(row.status),count:number(row.n)})),
      funnel:{chats:number(f.chats),withBooking:number(f.with_booking),paid:number(f.paid),completed:number(f.completed)},
      providerTotals:providers.map(row=>({provider_id:String(row.provider_id),bookings:number(row.bookings),guests:number(row.guests)})),
      agencyTotals:agencies.map(row=>({agency_id:String(row.agency_id),bookings:number(row.bookings),guests:number(row.guests)})),
      transactions:{count:number(m.tx_count),total:parseFloat(String(m.tx_total??'0'))},
      bookingsThisMonth:number(m.this_month),
      scopeAgencyIds:scoped?scopeAgencies.map(row=>String(row.agency_id)):null,
    }
  }
  /** Bookings (alias b) created in the period, inside the scope: $1 start, $2 end (exclusive), $3 the workshops when scoped. */
  private adminPeriod(query:AdminPeriodQuery):{sql:string;values:unknown[]} {
    checkPeriod(query)
    const scoped=query.providerIds!==null
    return {sql:`b.created_at >= $1::timestamptz AND b.created_at < $2::timestamptz${scoped?' AND b.provider_id = ANY($3::uuid[])':''}`,values:[hanoiStart(query.from),hanoiEnd(query.to),...(scoped?[[...query.providerIds!]]:[])]}
  }
  /** Admin dashboard totals (admin-dashboard.ts): at most 31 days x 4 statuses, three counts and the companies of a village leave the database. */
  async adminDashboardTotals(query:AdminDashboardQuery):Promise<AdminDashboardTotals> {
    const period=this.adminPeriod(query),before=this.adminPeriod({...query,from:query.prevFrom,to:query.prevTo})
    const [bookings,history,chats,quotes,experiences]=(await Promise.all(['bookings','booking_status_history','chat_sessions','quote_requests','experiences'].map(name=>this.table(name)))).map(qualified)
    const ids=query.providerIds===null?null:[...query.providerIds]
    // Status at the end of a period = the latest change before it (BR-017); $1 end, $2 the workshops when scoped.
    const active=(to:string)=>this.read('aggregate','bookings',`WITH latest AS (SELECT DISTINCT ON (h.booking_id) h.booking_id,h.to_status FROM ${history} h WHERE h.changed_at < $1::timestamptz ORDER BY h.booking_id,h.changed_at DESC,h.history_id DESC)
      SELECT count(DISTINCT (b.agency_id,b.provider_id))::int AS n FROM ${bookings} b JOIN latest l ON l.booking_id=b.booking_id AND l.to_status IN ('On hold','Booked')
      WHERE b.created_at < $1::timestamptz${ids?' AND b.provider_id = ANY($2::uuid[])':''}`,[hanoiEnd(to),...(ids?[ids]:[])])
    const [daily,previous,now,then,agencies]=await Promise.all([
      this.read('aggregate','bookings',`SELECT to_char(b.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh','YYYY-MM-DD') AS day,b.status,count(*)::int AS n FROM ${bookings} b WHERE ${period.sql} GROUP BY 1,2`,period.values),
      this.read('aggregate','bookings',`SELECT count(*)::int AS n FROM ${bookings} b WHERE ${before.sql}`,before.values),
      active(query.to),active(query.prevTo),
      ids?this.read('aggregate','bookings',`SELECT b.agency_id FROM ${bookings} b WHERE b.provider_id = ANY($1::uuid[]) UNION SELECT c.agency_id FROM ${chats} c WHERE c.provider_id = ANY($1::uuid[])
        UNION SELECT q.agency_id FROM ${quotes} q JOIN ${experiences} e ON e.experience_id=q.experience_id WHERE e.provider_id = ANY($1::uuid[])`,[ids]):Promise.resolve([] as DemoRow[]),
    ])
    const count=(rows:DemoRow[])=>Number((rows[0] as DemoRow|undefined)?.n??0)
    return {daily:daily.map(row=>({day:String(row.day),status:String(row.status),count:Number(row.n)})),previousBookings:count(previous),activePairs:count(now),previousActivePairs:count(then),scopeAgencyIds:ids?agencies.map(row=>String(row.agency_id)):null}
  }
  /** FR-010: the ten pairs with most Booked/Completed Bookings, or the latest tour date first. */
  async adminTopPairs(query:AdminPairQuery):Promise<AdminPairRow[]> {
    const {sql,values}=this.adminPeriod(query),table=await this.table('bookings')
    values.push([...COLLABORATION_STATUSES])
    const rows=await this.read('aggregate','bookings',`SELECT b.agency_id,b.provider_id,count(*)::int AS bookings,max(b.start_at) AS last_at FROM ${qualified(table)} b WHERE ${sql} AND b.status::text = ANY($${values.length}::text[])
      GROUP BY b.agency_id,b.provider_id ORDER BY ${query.sort==='Recency'?'last_at DESC,bookings DESC':'bookings DESC,last_at DESC'},b.agency_id,b.provider_id LIMIT ${TOP_PAIRS}`,values)
    return rows.map(row=>({agency_id:String(row.agency_id),provider_id:String(row.provider_id),bookings:Number(row.bookings),last_at:String(row.last_at)}))
  }
  /** FR-009 (3): one page of the booking table; names are resolved by the caller, which also gives the name order as ranked ids. */
  async adminBookingPage(query:AdminBookingPageQuery):Promise<DemoRow[]> {
    checkBookingPage(query)
    const {sql,values}=this.adminPeriod(query),table=await this.table('bookings')
    let order=`b.${quote(query.by)}`
    if(query.by==='status'){values.push([...STATUS_LIFECYCLE]);order=`coalesce(array_position($${values.length}::text[],b.status::text),0)`}
    else if(query.by.endsWith('_id')){values.push([...query.ranked!]);order=`coalesce(array_position($${values.length}::uuid[],${order}),0)`}
    values.push(query.limit,query.offset)
    return this.read('list','bookings',`SELECT ${ADMIN_BOOKING_COLUMNS.map(column=>`b.${quote(column)}`).join(',')} FROM ${qualified(table)} b WHERE ${sql} ORDER BY ${order} ${query.dir==='asc'?'ASC':'DESC'},b.booking_id LIMIT $${values.length-1} OFFSET $${values.length}`,values)
  }
  /** Egress round 6 (screen 22 history): the first Agency message of each of these sessions, three columns. */
  async firstAgencyMessages(sessionIds:readonly string[]):Promise<DemoRow[]> {
    if(!sessionIds.length)return []
    const table=await this.table('matching_messages')
    try{return await this.read('list','matching_messages',`SELECT DISTINCT ON (matching_session_id) matching_session_id, sent_at, text FROM ${qualified(table)} WHERE matching_session_id = ANY($1::uuid[]) AND sender = 'Agency' ORDER BY matching_session_id, sent_at, message_id`,[[...sessionIds]])}
    catch(error){if((error as {code?:string})?.code==='22P02')return[];throw error} // a malformed uuid matches nothing
  }
  /** Sweeper query: only the due On hold rows without a payment report (a reported one waits for the workshop) leave the database (optionally one Provider's). Index: bookings_status_hold_expires_idx when the optional migration is applied. */
  async dueHolds(at:Date,providerId?:string):Promise<DemoRow[]> {
    const table=await this.table('bookings')
    return this.read('hold','bookings',`SELECT * FROM ${qualified(table)} WHERE status='On hold' AND hold_expires_at<=$1 AND paid_reported_at IS NULL${providerId?' AND provider_id=$2':''}`,providerId?[at.toISOString(),providerId]:[at.toISOString()])
  }
  /** H23 hold reminder: only the On hold rows whose hold ends in (from, to] leave the database: without a payment report, or only the reported ones when `reported`. Same index as dueHolds (bookings_status_hold_expires_idx). */
  async holdsEndingBetween(from:Date,to:Date,reported=false):Promise<DemoRow[]> {
    const table=await this.table('bookings')
    return this.read('hold','bookings',`SELECT * FROM ${qualified(table)} WHERE status='On hold' AND hold_expires_at>$1 AND hold_expires_at<=$2 AND paid_reported_at IS ${reported?'NOT NULL':'NULL'}`,[from.toISOString(),to.toISOString()])
  }
 /** Approved Tour Agencies by name: ILIKE (% _ \\ in the text are plain characters), ORDER BY name, LIMIT; only two columns leave the database. */
  async activeAgencies(text:string,limit:number):Promise<DemoRow[]> {
    if(!Number.isInteger(limit)||limit<1||limit>100)throw new Error('Invalid limit')
    const [agencies,accounts]=await Promise.all([this.table('agency_profiles'),this.table('user_accounts')])
    const pattern=`%${text.replace(/[\\%_]/g,'\\$&')}%`
    return this.read('list','agency_profiles',`SELECT a.agency_id,a.company_name FROM ${qualified(agencies)} a JOIN ${qualified(accounts)} u ON u.user_id=a.user_id WHERE u.account_status='Approved' AND a.company_name ILIKE $1 ORDER BY a.company_name LIMIT $2`,[pattern,limit])
  }
  /** WHERE of the workshop booking list (b = bookings, e = experiences, a = agency_profiles); `withStatus` false is the counts query. */
  private providerListWhere(filter:ProviderBookingFilter,withStatus:boolean):{sql:string;values:unknown[]} {
    const values:unknown[]=[filter.providerId],parts=['b."provider_id"=$1']
    const add=(sql:string,value:unknown)=>{values.push(value);parts.push(sql.replace('?',`$${values.length}`))}
    if(withStatus&&filter.status)add('b."status"=?',filter.status)
    if(filter.from)add('b."start_at">=?::timestamptz',filter.from.toISOString())
    if(filter.to)add('b."start_at"<?::timestamptz',filter.to.toISOString())
    if(filter.search){values.push(containsPattern(filter.search));parts.push(`(e."name" ILIKE $${values.length} OR a."company_name" ILIKE $${values.length})`)}
    return {sql:parts.join(' AND '),values}
  }
  private async providerListFrom():Promise<string> {
    const [bookings,experiences,agencies]=await Promise.all([this.table('bookings'),this.table('experiences'),this.table('agency_profiles')])
    return `${qualified(bookings)} b LEFT JOIN ${qualified(experiences)} e ON e."experience_id"=b."experience_id" LEFT JOIN ${qualified(agencies)} a ON a."agency_id"=b."agency_id"`
  }
  /** One Provider's Bookings: a single GROUP BY returns one count per status (the status filter is ignored here). */
  async providerBookingCounts(filter:ProviderBookingFilter):Promise<Record<string,number>> {
    const {sql,values}=this.providerListWhere(filter,false)
    const rows=await this.read('aggregate','bookings',`SELECT b."status" AS status,count(*)::int AS n FROM ${await this.providerListFrom()} WHERE ${sql} GROUP BY b."status"`,values)
    return Object.fromEntries(rows.map(row=>[row.status,Number(row.n)]))
  }
  /** One page of one Provider's Bookings: filter, search (ILIKE, escaped), ORDER BY, LIMIT and OFFSET all run in SQL; only the page leaves the database. */
  async providerBookingPage(query:ProviderBookingPageQuery):Promise<DemoRow[]> {
    if(!Number.isInteger(query.limit)||query.limit<1||query.limit>100||!Number.isInteger(query.offset)||query.offset<0)throw new Error('Invalid page')
    const {sql,values}=this.providerListWhere(query,true)
    let order='b."start_at"'
    if(query.order==='hold')order='b."hold_expires_at",b."start_at"'
    if(query.order==='group'){ // only this order uses the day boundary; a parameter that is never used has no type
      values.push(query.todayStart.toISOString());const today=`$${values.length}::timestamptz`
      order=`(b."start_at"<${today}),CASE WHEN b."start_at">=${today} THEN b."start_at" END ASC,CASE WHEN b."start_at"<${today} THEN b."start_at" END DESC`
    }
    values.push(query.limit,query.offset)
    const columns=PROVIDER_LIST_COLUMNS.map(column=>`b.${quote(column)}`).join(',')
    return this.read('list','bookings',`SELECT ${columns},e."name" AS experience_name,a."company_name" AS agency_name FROM ${await this.providerListFrom()} WHERE ${sql} ORDER BY ${order},b."booking_id" LIMIT $${values.length-1} OFFSET $${values.length}`,values)
  }
  async find(name:string,predicate:(row:DemoRow)=>boolean){return(await this.all(name)).find(predicate)}
  async snapshot(names:readonly string[]) {return Object.fromEntries(await Promise.all(names.map(async name=>[name,await this.all(name)])))}
  private values(table:Table,row:Partial<DemoRow>) {
    const byName=new Map(table.columns.map(column=>[column.name,column]))
    return Object.entries(row).map(([name,value])=>{
      const column=byName.get(name);if(!column)throw new Error(`Unmapped persisted field: ${table.name}.${name}`)
      return {name,value:value===''&&column.nullable?null:value}
    })
  }
  private async insertInto(tx:SqlExecutor,table:Table,input:DemoRow) {
    const row={...input}
    if(table.schema==='hab_runtime'&&table.keys.includes('runtime_id')&&!row.runtime_id)row.runtime_id=randomUUID()
    const fields=this.values(table,row)
    const result=await tx.query(`INSERT INTO ${qualified(table)} (${fields.map(field=>quote(field.name)).join(',')}) VALUES (${fields.map((_,index)=>`$${index+1}`).join(',')}) RETURNING *`,fields.map(field=>field.value))
    return legacyRow(result.rows[0])
  }
  // A single INSERT is atomic; uniqueness is the database's (unique indexes), and callers that need a
  // check-then-insert hold the lock keys of their invariant (lock-keys.ts) around it.
  private async insertRaw(name:string,row:DemoRow){const table=await this.table(name);return this.database.transaction(async tx=>this.insertInto(tx,table,row))}
  private key(table:Table,row:DemoRow,start=1) {
    if(!table.keys.length||table.keys.some(key=>row[key]===undefined))throw new Error(`Missing primary key for ${table.name}`)
    return {sql:table.keys.map((key,index)=>`${quote(key)}=$${start+index}`).join(' AND '),values:table.keys.map(key=>row[key])}
  }
  private async updateRow(tx:SqlExecutor,table:Table,row:DemoRow,changes:Partial<DemoRow>) {
    const fields=this.values(table,changes).filter(field=>!table.keys.includes(field.name))
    if(!fields.length)return row
    const key=this.key(table,row,fields.length+1)
    const result=await tx.query(`UPDATE ${qualified(table)} SET ${fields.map((field,index)=>`${quote(field.name)}=$${index+1}`).join(',')} WHERE ${key.sql} RETURNING *`,[...fields.map(field=>field.value),...key.values])
    return result.rows[0]?legacyRow(result.rows[0]):undefined
  }
  private async updateWhereIn(tx:SqlExecutor,table:Table,where:RowScope,changes:Partial<DemoRow>) {
    assertScope(where) // validated even when there is nothing to change
    const fields=this.values(table,changes).filter(field=>!table.keys.includes(field.name))
    if(!fields.length)return undefined
    const {sql,values}=this.filter(table,where,fields.length+1)
    const result=await tx.query(`UPDATE ${qualified(table)} SET ${fields.map((field,index)=>`${quote(field.name)}=$${index+1}`).join(',')} WHERE ${sql} RETURNING *`,[...fields.map(field=>field.value),...values])
    return result.rows[0]?legacyRow(result.rows[0]):undefined
  }
  private async updateWhereRaw(name:string,where:RowScope,changes:Partial<DemoRow>) {
    const table=await this.table(name)
    return this.database.transaction(async tx=>this.updateWhereIn(tx,table,where,changes))
  }
  private async removeWhereRaw(name:string,where:RowScope) {
    const table=await this.table(name)
    return this.database.transaction(async tx=>{const {sql,values}=this.filter(table,where);return(await tx.query(`DELETE FROM ${qualified(table)} WHERE ${sql}`,values)).rowCount??0})
  }
  private async updateRaw(name:string,predicate:(row:DemoRow)=>boolean,changes:Partial<DemoRow>) {
    legacyWritePath('update',name)
    const table=await this.table(name)
    return this.database.transaction(async tx=>{
      await this.lock(tx,[name])
      const row=(await this.read('legacy_write',name,`SELECT * FROM ${qualified(table)} FOR UPDATE`,undefined,tx)).find(predicate)
      return row?this.updateRow(tx,table,row,changes):undefined
    })
  }
  private async removeRaw(name:string,predicate:(row:DemoRow)=>boolean) {
    legacyWritePath('remove',name)
    const table=await this.table(name)
    return this.database.transaction(async tx=>{
      await this.lock(tx,[name])
      const rows=(await this.read('legacy_write',name,`SELECT * FROM ${qualified(table)} FOR UPDATE`,undefined,tx)).filter(predicate)
      for(const row of rows){const key=this.key(table,row);await tx.query(`DELETE FROM ${qualified(table)} WHERE ${key.sql}`,key.values)}
      return rows.length
    })
  }
  private async applyBatchRaw(operations:readonly BatchOperation[]) {
    const legacy=operations.filter(operation=>'match' in operation)
    for(const operation of legacy)legacyWritePath('applyBatch',operation.table)
    return this.database.transaction(async tx=>{
      await this.lock(tx,legacy.map(operation=>operation.table))
      await tx.query('SET CONSTRAINTS ALL DEFERRED')
      const results:DemoRow[]=[]
      for(const operation of operations){
        const table=await this.table(operation.table)
        if('row' in operation)results.push(await this.insertInto(tx,table,operation.row))
        else if('where' in operation) {
          const result=await this.updateWhereIn(tx,table,operation.where,operation.changes)
          if(!result){
            const {sql,values}=this.filter(table,operation.where)
            if(!(await tx.query(`SELECT 1 FROM ${qualified(table)} WHERE ${sql} LIMIT 1`,values)).rowCount)throw new Error(`No ${operation.table} row matches the update`)
          } else results.push(result)
        } else {
          const row=(await this.read('legacy_write',operation.table,`SELECT * FROM ${qualified(table)} FOR UPDATE`,undefined,tx)).find(operation.match)
          if(!row)throw new Error(`No ${operation.table} row matches the update`)
          const result=await this.updateRow(tx,table,row,operation.changes);if(result)results.push(result)
        }
      }
      return results
    })
  }
}
