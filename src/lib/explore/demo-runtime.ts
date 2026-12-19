import { ExploreRuntime } from './runtime'
import { loadExploreRuntime, type ExploreLoadOptions } from './seed-repository'
import { demoRepository } from '../db/application-store'
import { INSERT_ONLY, isUuid, type TableScope } from '../db/scope'
import type { DemoRow } from '../demo/types'
import type { ExploreSeed, Viewer } from './catalog'

// Explore writes touch one session: its row, its interactions and (agencies) its own preference weights. The scope
// names exactly those rows; the in-memory snapshot is merged with what the write changed (egress round 3).
const identity: Record<string, string> = { explore_sessions: 'session_id', explore_interactions: 'interaction_id', agency_preference_profiles: 'agency_id' }
function merge(existing: readonly DemoRow[] | undefined, updated: readonly DemoRow[], key: string): DemoRow[] {
  const byKey = new Map((existing ?? []).map(row => [row[key], row]))
  for (const row of updated) byKey.set(row[key], row)
  return [...byKey.values()]
}
class PersistentExploreRuntime {
  constructor(private seed:ExploreSeed){}
  private read(){return new ExploreRuntime(this.seed,true)}
  private async write<T>(target:{sessionId?:string;agencyId?:string},work:(engine:ExploreRuntime)=>T):Promise<T>{
    const scope = (table: string, where?: Record<string, string>): TableScope => ({ where: where ?? INSERT_ONLY })
    const agencyId = target.agencyId || (target.sessionId && isUuid(target.sessionId)
      ? (await demoRepository().where('explore_sessions', { session_id: target.sessionId }))[0]?.agency_id : '')
    const bySession = target.sessionId && isUuid(target.sessionId) ? { session_id: target.sessionId } : undefined
    const tables = {
      explore_sessions: scope('explore_sessions', bySession),
      explore_interactions: scope('explore_interactions', bySession),
      agency_preference_profiles: scope('agency_preference_profiles', agencyId ? { agency_id: agencyId } : undefined),
    }
    return (await demoRepository().transaction({ tables },rows=>{
      const engine=new ExploreRuntime({...this.seed,...rows},true)
      const result=work(engine);engine.persistInto(rows)
      const next: Record<string, DemoRow[]> = {}
      for (const [name, key] of Object.entries(identity)) next[name] = merge((this.seed as unknown as Record<string, DemoRow[]>)[name], rows[name], key)
      this.seed=structuredClone({...this.seed,...next});return result
    }))
  }
  async sessionFor(id:string){return this.read().sessionFor(id)}
  async eventsFor(id:string){return this.read().eventsFor(id)}
  async resultsFor(id:string){return this.read().resultsFor(id)}
  /** Learning loop: re-ranks when the agency's weights changed since the last snapshot (writes only then). */
  async currentResultsFor(id:string){
    const engine=this.read(),last=engine.sessionFor(id)?.ranked_results.at(-1)?.results
    const now=engine.currentResultsFor(id)
    return now===last?now:this.write({sessionId:id},fresh=>fresh.currentResultsFor(id))
  }
  async startSession(viewer:Viewer,consent:boolean){return (await this.write({agencyId:(viewer as {agencyId?:string}).agencyId},engine=>engine.startSession(viewer,consent)))}
  async recordEvent(id:string,input:Parameters<ExploreRuntime['recordEvent']>[1]){return (await this.write({sessionId:id},engine=>engine.recordEvent(id,input)))}
}
// Pass the snapshot a page already loaded with loadExploreRuntime({ exploreSession }) to avoid reading it twice, or the
// session id the runtime will be asked about (egress round 4: no other session is loaded).
export async function demoRuntime(source:ExploreSeed|ExploreLoadOptions={}){
  const seed='experiences' in source?source as ExploreSeed:await loadExploreRuntime({...source as ExploreLoadOptions,ranking:true})
  // The ranking needs the popularity of every tracked session; a snapshot loaded without it would rank silently differently.
  if('explore_quality' in seed&&seed.explore_quality===undefined)throw new Error('The Explore ranking needs a snapshot loaded with loadExploreRuntime({ ranking: true })')
  return new PersistentExploreRuntime(seed)
}
