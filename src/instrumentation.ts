// Runs once when the Next.js server starts. Installs the HTTP observability hook (request id, RED metrics, access log) and starts the hold-expiry scanner (HOLD_HOURS) (60 s interval) only where scheduler-flag.ts says so (Render production, or HAB_ENABLE_SCHEDULERS=1);
// reads still expire due holds as well (list-bookings, provider-schedule, change-status).
// The positive `=== 'nodejs'` check matters: Next removes this branch from the edge bundle, so `pg` is never compiled there.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { installHttpHook } = await import('@/lib/observability/http-hook')
    installHttpHook()
    const { startExpiryTimer } = await import('@/lib/booking/expire-holds')
    startExpiryTimer()
  }
}
