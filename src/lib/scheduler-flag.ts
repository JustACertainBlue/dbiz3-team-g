// In-process background jobs (the hold-expiry scanner) run only where they are meant to:
//   1. HAB_DISABLE_SCHEDULERS=1            -> always off (highest priority)
//   2. HAB_ENABLE_SCHEDULERS=1             -> on (to try hold-expiry on a local machine)
//   3. NODE_ENV=production and RENDER=true -> on (Render sets RENDER=true on its services)
//   4. anything else (npm run dev, a laptop's next start, a worktree) -> off
// Reads still expire due holds, so switching the scanner off never changes a result; it only stops an idle dev server
// from polling the shared database every minute. The reason names the switch that decided, never another env value.
export interface SchedulerDecision { enabled: boolean; reason: string }

export function schedulerDecision(env: Record<string, string | undefined> = process.env): SchedulerDecision {
  if (env.HAB_DISABLE_SCHEDULERS === '1') return { enabled: false, reason: 'HAB_DISABLE_SCHEDULERS=1' }
  if (env.HAB_ENABLE_SCHEDULERS === '1') return { enabled: true, reason: 'HAB_ENABLE_SCHEDULERS=1' }
  if (env.NODE_ENV === 'production' && env.RENDER === 'true') return { enabled: true, reason: 'NODE_ENV=production and RENDER=true' }
  return { enabled: false, reason: 'default off outside Render production (set HAB_ENABLE_SCHEDULERS=1 to turn on)' }
}

export function schedulersEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return schedulerDecision(env).enabled
}
