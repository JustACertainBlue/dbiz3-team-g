import { randomUUID } from 'node:crypto'
import type { DbClient,SqlExecutor } from './client'
import type { DemoRow,BatchOperation } from '../demo/types'
import { legacyRow } from './repository'
import { invalidateReadCache } from './read-cache'
import { isLegacyLockKey,orderLockKeys } from './lock-keys'
import { EMPTY,assertScope,lockOrderOf,scopeColumn,scopeList,type RowScope,type TableScope,type TxScope } from './scope'
import { logger } from '../log'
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
      for(const row of (await tx.query(`SELECT ${selected} FROM ${qualified(table)} WHERE ${sql} ORDER BY ${order}${suffix}`,values)).rows.map(legacyRow))byId.set(JSON.stringify(table.keys.map(key=>row[key])),row)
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
      for(const table of definitions)before[table.name]=(await tx.query(`SELECT * FROM ${qualified(table)} FOR UPDATE`)).rows.map(legacyRow)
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
  async all(name:string):Promise<DemoRow[]> {const table=await this.table(name);return(await this.database.query(`SELECT * FROM ${qualified(table)}`)).rows.map(legacyRow)}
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
    try{return(await this.database.query(`SELECT * FROM ${qualified(table)} WHERE ${sql}`,values)).rows.map(legacyRow)}
    catch(error){if((error as {code?:string})?.code==='22P02')return[];throw error} // a malformed uuid from a request matches nothing
  }
  /** Only the named columns of every row. */
  async project(name:string,columns:readonly string[]):Promise<DemoRow[]> {
    const table=await this.table(name),known=new Set(table.columns.map(column=>column.name))
    for(const column of columns)if(!known.has(column))throw new Error(`Unmapped persisted field: ${name}.${column}`)
    return(await this.database.query(`SELECT ${columns.map(quote).join(',')} FROM ${qualified(table)}`)).rows.map(legacyRow)
  }
  /** Sweeper query: only the due On hold rows leave the database (optionally one Provider's). Index: bookings_status_hold_expires_idx when the optional migration is applied. */
  async dueHolds(at:Date,providerId?:string):Promise<DemoRow[]> {
    const table=await this.table('bookings')
    return(await this.database.query(`SELECT * FROM ${qualified(table)} WHERE status='On hold' AND hold_expires_at<=$1${providerId?' AND provider_id=$2':''}`,providerId?[at.toISOString(),providerId]:[at.toISOString()])).rows.map(legacyRow)
  }
  /** H23 hold reminder: only the On hold rows whose hold ends in (from, to] and have no payment report leave the database. Same index as dueHolds (bookings_status_hold_expires_idx). */
  async holdsEndingBetween(from:Date,to:Date):Promise<DemoRow[]> {
    const table=await this.table('bookings')
    return(await this.database.query(`SELECT * FROM ${qualified(table)} WHERE status='On hold' AND hold_expires_at>$1 AND hold_expires_at<=$2 AND paid_reported_at IS NULL`,[from.toISOString(),to.toISOString()])).rows.map(legacyRow)
  }
 /** Approved Tour Agencies by name: ILIKE (% _ \\ in the text are plain characters), ORDER BY name, LIMIT; only two columns leave the database. */
  async activeAgencies(text:string,limit:number):Promise<DemoRow[]> {
    if(!Number.isInteger(limit)||limit<1||limit>100)throw new Error('Invalid limit')
    const [agencies,accounts]=await Promise.all([this.table('agency_profiles'),this.table('user_accounts')])
    const pattern=`%${text.replace(/[\\%_]/g,'\\$&')}%`
    return(await this.database.query(`SELECT a.agency_id,a.company_name FROM ${qualified(agencies)} a JOIN ${qualified(accounts)} u ON u.user_id=a.user_id WHERE u.account_status='Approved' AND a.company_name ILIKE $1 ORDER BY a.company_name LIMIT $2`,[pattern,limit])).rows.map(legacyRow)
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
    const rows=(await this.database.query(`SELECT b."status" AS status,count(*)::int AS n FROM ${await this.providerListFrom()} WHERE ${sql} GROUP BY b."status"`,values)).rows
    return Object.fromEntries(rows.map((row:Record<string,unknown>)=>[String(row.status),Number(row.n)]))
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
    return(await this.database.query(`SELECT ${columns},e."name" AS experience_name,a."company_name" AS agency_name FROM ${await this.providerListFrom()} WHERE ${sql} ORDER BY ${order},b."booking_id" LIMIT $${values.length-1} OFFSET $${values.length}`,values)).rows.map(legacyRow)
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
      const row=(await tx.query(`SELECT * FROM ${qualified(table)} FOR UPDATE`)).rows.map(legacyRow).find(predicate)
      return row?this.updateRow(tx,table,row,changes):undefined
    })
  }
  private async removeRaw(name:string,predicate:(row:DemoRow)=>boolean) {
    legacyWritePath('remove',name)
    const table=await this.table(name)
    return this.database.transaction(async tx=>{
      await this.lock(tx,[name])
      const rows=(await tx.query(`SELECT * FROM ${qualified(table)} FOR UPDATE`)).rows.map(legacyRow).filter(predicate)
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
          const row=(await tx.query(`SELECT * FROM ${qualified(table)} FOR UPDATE`)).rows.map(legacyRow).find(operation.match)
          if(!row)throw new Error(`No ${operation.table} row matches the update`)
          const result=await this.updateRow(tx,table,row,operation.changes);if(result)results.push(result)
        }
      }
      return results
    })
  }
}
