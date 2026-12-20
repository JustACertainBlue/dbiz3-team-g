import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// Guard: every branch that can answer HTTP 500 in src/app/api must go through the shared error logger, so a 500 always has
// a stack and a reference in the log. When this fails it prints file:line. Fix it by calling internalErrorBody(...) or
// logRouteError(...) from '@/lib/log/route-error' in that catch (or by routing through safe-error / chat-http).
const ROOT = join(__dirname, '..', '..')
const API = join(ROOT, 'src', 'app', 'api')
// Routes that never answer 500 on purpose (probes and the metrics endpoint have their own contract). Add new exceptions here with a reason.
const EXCEPTIONS: Record<string, string> = {
  'src/app/api/metrics/route.ts': 'Prometheus endpoint: 401/200 only, never counted as a user error',
  'src/app/livez/route.ts': 'liveness probe',
  'src/app/readyz/route.ts': 'readiness probe: 503, not 500',
}
// Shared helpers that build a 500 for several routes; they must call the logger themselves.
const SHARED = ['src/lib/ai/safe-error.ts', 'src/lib/iac/chat-http.ts']
const RAW_MESSAGE = /\b\w+\??\.message\s*\|\||instanceof Error\s*\?\s*\w+\??\.message\b/
const GUARD = /internalErrorBody\(|logRouteError\(|errorResponse\(|chatErrorResponse\(/

function routes(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? routes(full) : name === 'route.ts' ? [full] : []
  })
}
const isHttp500 = (line: string) =>
  /\bstatus(?:Code)?\s*:\s*500\b|\bstatus\s*=\s*500\b|[?:]\s*500\b/.test(line)
  && !/^\s*(\/\/|\*)/.test(line)

describe('route error logging | every 500 branch is logged', () => {
  it('finds the route files it is supposed to scan', () => { expect(routes(API).length).toBeGreaterThan(30) })
  it('distinguishes HTTP 500 statuses from ordinary numeric limits', () => {
    expect(isHttp500('return NextResponse.json(body, { status: 500 })')).toBe(true)
    expect(isHttp500('const status = error.statusCode ?? 500')).toBe(true)
    expect(isHttp500('excludedIdsValue.length > 500')).toBe(false)
    expect(isHttp500('shownIds.slice(-500)')).toBe(false)
  })
  it('no 500 branch in src/app/api escapes the shared logger', () => {
    const missing: string[] = []
    for (const file of routes(API)) {
      const rel = relative(ROOT, file)
      if (EXCEPTIONS[rel]) continue
      const lines = readFileSync(file, 'utf8').split('\n')
      lines.forEach((line, index) => {
        if (!isHttp500(line)) return
        const window = lines.slice(Math.max(0, index - 8), index + 5).join('\n')
        if (!GUARD.test(window)) missing.push(`${rel}:${index + 1}  ${line.trim().slice(0, 90)}`)
      })
    }
    expect(missing, `500 branches without logRouteError/internalErrorBody:\n${missing.join('\n')}`).toEqual([])
  })
  // M5 A: the 500 body must not carry the raw error message (it can hold a connection string, SQL or a path). These are the two
  // shapes that leaked: `err.message || 'fallback'` and `error instanceof Error ? error.message : ...` (any Error, not one typed
  // business error with its own status). Use INTERNAL_ERROR_MESSAGE from '@/lib/log/route-error' instead.
  it('no 500 branch in src/app/api hands the raw error message to the user', () => {
    const leaks: string[] = []
    for (const file of routes(API)) {
      const rel = relative(ROOT, file)
      if (EXCEPTIONS[rel]) continue
      const lines = readFileSync(file, 'utf8').split('\n')
      lines.forEach((line, index) => {
        if (!isHttp500(line)) return
        const window = lines.slice(Math.max(0, index - 8), index + 2).join('\n')
        if (RAW_MESSAGE.test(window)) leaks.push(`${rel}:${index + 1}  ${line.trim().slice(0, 90)}`)
      })
    }
    expect(leaks, `500 branches that return err.message:\n${leaks.join('\n')}`).toEqual([])
  })
  it('the raw-message rule tells the leaking shapes from typed business errors', () => {
    expect(RAW_MESSAGE.test("{ error: err.message || 'Internal error' }")).toBe(true)
    expect(RAW_MESSAGE.test("const message = err?.message || 'Internal Server Error'")).toBe(true)
    expect(RAW_MESSAGE.test("{ error: error instanceof Error ? error.message : 'Internal Server Error' }")).toBe(true)
    expect(RAW_MESSAGE.test("{ error: error instanceof MediaError ? error.message : 'Không thể đọc file.' }")).toBe(false)
    expect(RAW_MESSAGE.test('{ error: INTERNAL_ERROR_MESSAGE }')).toBe(false)
  })
  it('the shared 500 builders call the logger', () => {
    for (const file of SHARED) expect(readFileSync(join(ROOT, file), 'utf8'), file).toMatch(/internalErrorBody\(|logRouteError\(/)
  })
  it('the old-style routes that returned a raw 500 with no catch-all log are gone from the exception list', () => {
    expect(Object.keys(EXCEPTIONS).sort()).toEqual(['src/app/api/metrics/route.ts', 'src/app/livez/route.ts', 'src/app/readyz/route.ts'])
  })
})
