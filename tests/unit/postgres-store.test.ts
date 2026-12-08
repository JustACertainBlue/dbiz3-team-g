import { describe,it,expect,vi } from 'vitest'
import { AsyncPostgresStore } from '../../src/lib/db/async-store'
import { orderLockKeys,bookingKey,chatKey,pairKey,providerKey,emailKey } from '../../src/lib/db/lock-keys'
import { EMPTY,INSERT_ONLY } from '../../src/lib/db/scope'

const sessionsTable={schema:'public',name:'sessions',columns:[{name:'session_id',nullable:false},{name:'user_id',nullable:false},{name:'revoked_at',nullable:true}],keys:['session_id']}
function mockStore(rowsFor:(sql:string)=>unknown[]=()=>[]) {
  const query=vi.fn(async(sql:string,_params?:unknown[])=>{
    if(sql.includes('pg_class'))return {rows:[sessionsTable],rowCount:1}
    if(sql.startsWith('SELECT'))return {rows:rowsFor(sql),rowCount:rowsFor(sql).length}
    return {rows:[{session_id:'one',revoked_at:'now'}],rowCount:1}
  })
  const transaction=vi.fn(async(work:any)=>work({query}))
  return {query,transaction,store:new AsyncPostgresStore({query:query as any,transaction,close:async()=>{}})}
}
const sqls=(query:ReturnType<typeof vi.fn>)=>query.mock.calls.map(([sql])=>String(sql))

describe('PostgreSQL aggregate transactions (scoped)',()=>{
  it('reads and locks only the declared rows and writes only the changed ones',async()=>{
    const {query,transaction,store}=mockStore(sql=>sql.includes('FROM "public"."sessions"')?[{session_id:'one',user_id:'u',revoked_at:null}]:[])
    await store.transaction({locks:[chatKey('c1'),providerKey('p1')],tables:{sessions:{where:{user_id:'u',revoked_at:EMPTY}}}},tables=>{tables.sessions[0].revoked_at='now'})
    const all=sqls(query)
    const select=all.find(sql=>sql.startsWith('SELECT')&&sql.includes('"sessions"'))!
    expect(select).toContain('WHERE "user_id"=ANY($1) AND "revoked_at" IS NULL')
    expect(select).toContain('ORDER BY "session_id" FOR UPDATE')
    expect(all.some(sql=>/FROM "public"."sessions" FOR UPDATE/.test(sql)),'whole-table FOR UPDATE').toBe(false)
    expect(all.filter(sql=>sql.startsWith('UPDATE'))).toHaveLength(1)
    expect(transaction).toHaveBeenCalledTimes(1)
  })

  it('takes advisory locks in the fixed order provider → booking → pair → chat, whatever order they are declared in',async()=>{
    const {query,store}=mockStore()
    await store.atomic([chatKey('c'),emailKey('A@x.vn'),pairKey('a','p'),bookingKey('b'),providerKey('p'),providerKey('p')],async()=>undefined)
    const locked=query.mock.calls.filter(([sql])=>String(sql).includes('pg_advisory_xact_lock')).map(([,params])=>(params as string[])[0])
    expect(locked).toEqual(['hab:provider:p','hab:booking:b','hab:pair:a:p','hab:chat:c','hab:email:a@x.vn'])
    expect(orderLockKeys(['chat:c','pair:a:p','booking:b','provider:p'])).toEqual(['provider:p','booking:b','pair:a:p','chat:c'])
  })

  it('INSERT_ONLY tables are not queried at all',async()=>{
    const {query,store}=mockStore()
    await store.transaction({tables:{sessions:{where:INSERT_ONLY}}},tables=>{tables.sessions.push({session_id:'n',user_id:'u',revoked_at:''})})
    expect(sqls(query).some(sql=>sql.startsWith('SELECT')&&sql.includes('"sessions"'))).toBe(false)
    expect(sqls(query).filter(sql=>sql.startsWith('INSERT'))).toHaveLength(1)
  })

  it('refuses the legacy whole-table APIs in tests (production only logs them)',async()=>{
    const {store}=mockStore()
    await expect(store.transaction(['sessions'],()=>undefined)).rejects.toThrow(/Full-table write path refused/)
    await expect(store.atomic(['sessions'],async()=>undefined)).rejects.toThrow(/Full-table write path refused/)
    await expect(store.update('sessions',()=>true,{revoked_at:'x'})).rejects.toThrow(/Full-table write path refused/)
    await expect(store.applyBatch([{table:'sessions',match:()=>true,changes:{}}])).rejects.toThrow(/Full-table write path refused/)
  })

  it('in production the legacy path logs table and call site (no data) and runs the old way',async()=>{
    const warn=vi.spyOn(console,'warn').mockImplementation(()=>undefined)
    vi.stubEnv('NODE_ENV','production')
    try{
      const {query,store}=mockStore(sql=>sql.includes('FROM "public"."sessions"')?[{session_id:'one',user_id:'secret-user',revoked_at:null}]:[])
      await store.transaction(['sessions'],tables=>{tables.sessions[0].revoked_at='now'})
      expect(sqls(query).some(sql=>/FROM "public"."sessions" FOR UPDATE/.test(sql))).toBe(true)
      expect(warn).toHaveBeenCalled()
      const text=warn.mock.calls.map(call=>call.join(' ')).join('\n')
      const line=JSON.parse(String(warn.mock.calls[0][0]))
      expect(line).toMatchObject({level:'WARN',message:'legacy full-table write path',kind:'transaction',table:'sessions'})
      expect(line.where).toMatch(/postgres-store\.test\.ts:\d+/)
      expect(text).not.toContain('secret-user')
    }finally{vi.unstubAllEnvs();warn.mockRestore()}
  })

  it('updateWhere and removeWhere are one statement each, filtered by key',async()=>{
    const {query,store}=mockStore()
    await store.updateWhere('sessions',{session_id:'one'},{revoked_at:'now'})
    await store.removeWhere('sessions',{user_id:['a','b']})
    const writes=sqls(query).filter(sql=>/^(UPDATE|DELETE)/.test(sql))
    expect(writes[0]).toMatch(/^UPDATE "public"."sessions" SET "revoked_at"=\$1 WHERE "session_id"=ANY\(\$2\)/)
    expect(writes[1]).toBe('DELETE FROM "public"."sessions" WHERE "user_id"=ANY($1)')
    await expect(store.updateWhere('sessions',{session_id:''},{})).rejects.toThrow(/non-empty/)
    await expect(store.removeWhere('sessions',{} as never)).rejects.toThrow(/at least one column/)
  })
})
