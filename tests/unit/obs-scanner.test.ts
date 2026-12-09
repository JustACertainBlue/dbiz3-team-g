import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { demoRepository } from '@/lib/db/application-store'
import { demoRepository as json } from '@/lib/demo/json-repository'
import { runExpiryTick, startExpiryTimer } from '@/lib/booking/expire-holds'
import { getMetrics, resetMetricsForTests } from '@/lib/observability/metrics'

const ON_HOLD = '54d7a276-90a2-5c70-be22-cb59ea95ea14' // hold until 2026-10-01 08:00 +07:00
const BEFORE = new Date('2026-09-20T00:00:00+07:00'), AFTER = new Date('2026-10-02T00:00:00+07:00')
const text = () => getMetrics().registry.metrics()
const value = async (re: RegExp) => Number(re.exec(await text())?.[1] ?? NaN)

beforeEach(() => { json().reset(); resetMetricsForTests() })
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })

describe('observability | hold-expiry scanner', () => {
  it('a good tick counts ok, sets hab_db_up 1 and the last-success timestamp, and counts expired holds', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined)
    await runExpiryTick(BEFORE)
    expect(await value(/^hab_hold_expiry_runs_total\{result="ok"\} (\d+)/m)).toBe(1); expect(await value(/^hab_db_up (\d)/m)).toBe(1)
    expect(await value(/^hab_hold_expiry_last_success_timestamp_seconds (\d+)/m)).toBeGreaterThan(1_700_000_000)
    await runExpiryTick(AFTER)
    expect(await value(/^hab_hold_expiry_expired_total (\d+)/m)).toBeGreaterThanOrEqual(1)
    expect(demoRepository).toBeDefined(); expect(ON_HOLD).toBeTruthy()
  })
  it('a failing tick does not throw, counts an error, sets hab_db_up 0 and logs a redacted ERROR', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(demoRepository(), 'dueHolds').mockRejectedValue(new Error('connect ECONNREFUSED postgresql://hab_app.x:Pw9@db.example.com/postgres'))
    await expect(runExpiryTick(BEFORE)).resolves.toBeUndefined()
    expect(await value(/^hab_hold_expiry_runs_total\{result="error"\} (\d+)/m)).toBe(1); expect(await value(/^hab_db_up (\d)/m)).toBe(0)
    expect(await text()).not.toMatch(/^hab_hold_expiry_last_success_timestamp_seconds /m)
    expect(error).toHaveBeenCalledTimes(1); const line = JSON.parse(String(error.mock.calls[0][0]))
    expect(line.level).toBe('ERROR'); expect(line.message).toBe('hold-expiry tick failed'); expect(JSON.stringify(line)).not.toMatch(/Pw9|db\.example\.com/)
  })
  it('the timer keeps running after errors', async () => {
    vi.useFakeTimers(); vi.spyOn(console, 'info').mockImplementation(() => undefined); vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(demoRepository(), 'dueHolds').mockRejectedValue(new Error('down'))
    expect(startExpiryTimer({ NODE_ENV: 'production', RENDER: 'true' })).toBe(true)
    await vi.advanceTimersByTimeAsync(185_000)
    expect(await value(/^hab_hold_expiry_runs_total\{result="error"\} (\d+)/m)).toBe(3)
    clearInterval((globalThis as { __habBookingExpiryTimer?: ReturnType<typeof setInterval> }).__habBookingExpiryTimer); (globalThis as { __habBookingExpiryTimer?: unknown }).__habBookingExpiryTimer = undefined
  })
  it('hab_db_up has two sources: the scanner tick and /readyz', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const spy = vi.spyOn(demoRepository(), 'dueHolds').mockRejectedValue(new Error('down')); await runExpiryTick(BEFORE); expect(await value(/^hab_db_up (\d)/m)).toBe(0)
    spy.mockRestore(); await runExpiryTick(BEFORE); expect(await value(/^hab_db_up (\d)/m)).toBe(1)
    const { setDbUp } = await import('@/lib/observability/metrics'); setDbUp(false); expect(await value(/^hab_db_up (\d)/m)).toBe(0)
  })
  it('keeps the strings Render Logs and the deploy routine search for', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    startExpiryTimer({ NODE_ENV: 'production', RENDER: 'true' }); clearInterval((globalThis as { __habBookingExpiryTimer?: ReturnType<typeof setInterval> }).__habBookingExpiryTimer); (globalThis as { __habBookingExpiryTimer?: unknown }).__habBookingExpiryTimer = undefined
    expect(String(info.mock.calls[0][0])).toContain('hold-expiry scanner on')
  })
})
