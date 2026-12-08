import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '@/lib/log'
import { runWithRequestId } from '@/lib/log/context'

const TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
function capture() {
  const lines: { level: string; json: Record<string, unknown>; raw: string }[] = []
  for (const [method, level] of [['debug', 'DEBUG'], ['info', 'INFO'], ['warn', 'WARN'], ['error', 'ERROR']] as const) {
    vi.spyOn(console, method).mockImplementation((raw?: unknown, ..._rest: unknown[]) => { lines.push({ level, raw: String(raw), json: JSON.parse(String(raw)) }) })
  }
  return lines
}
describe('observability | logger', () => {
  beforeEach(() => { vi.stubEnv('LOG_LEVEL', ''); vi.stubEnv('RENDER_GIT_COMMIT', '') })
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs() })

  it('writes one JSON line with the required fields and a UTC ISO 8601 timestamp ending in Z', () => {
    const lines = capture(); vi.stubEnv('RENDER_GIT_COMMIT', '0123456789abcdef')
    logger.info('something happened', { route: '/x', count: 2 })
    expect(lines).toHaveLength(1)
    const j = lines[0].json
    expect(j.timestamp).toMatch(TS); expect(j.level).toBe('INFO'); expect(j.service).toBe('hanoi-artisan-bridge')
    expect(j.env).toBe(process.env.NODE_ENV); expect(j.message).toBe('something happened'); expect(j.version).toBe('0123456')
    expect(j.route).toBe('/x'); expect(j.count).toBe(2)
    expect(lines[0].raw).not.toContain('\n')
  })
  it('maps levels to the right output and ignores reserved keys in the data', () => {
    const lines = capture(); vi.stubEnv('LOG_LEVEL', 'DEBUG')
    logger.debug('d'); logger.info('i'); logger.warn('w'); logger.error('e'); logger.fatal('f', { level: 'INFO', message: 'spoof', timestamp: 'x' })
    expect(lines.map(l => l.json.level)).toEqual(['DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL'])
    expect(lines.map(l => l.level)).toEqual(['DEBUG', 'INFO', 'WARN', 'ERROR', 'ERROR'])
    expect(lines[4].json.message).toBe('f'); expect(lines[4].json.timestamp).toMatch(TS)
  })
  it('LOG_LEVEL filters; INFO is the default', () => {
    const lines = capture()
    logger.debug('hidden'); logger.info('shown'); expect(lines).toHaveLength(1)
    vi.stubEnv('LOG_LEVEL', 'WARN'); logger.info('hidden too'); logger.warn('shown'); expect(lines).toHaveLength(2)
    vi.stubEnv('LOG_LEVEL', 'nonsense'); logger.info('default again'); expect(lines).toHaveLength(3)
  })
  it('adds request_id only inside a request context', () => {
    const lines = capture()
    logger.info('outside'); runWithRequestId('req-1', () => logger.info('inside'))
    expect(lines[0].json.request_id).toBeUndefined(); expect(lines[1].json.request_id).toBe('req-1')
  })
  it('serialises an error as {type, message, stack} with secrets, URLs and e-mail removed', () => {
    const lines = capture()
    const err = new TypeError('connect failed postgresql://hab_app.x:Pw123@db.example.com/postgres for a@b.co')
    logger.error('db failed', { attempt: 1 }, err)
    const e = lines[0].json.error as { type: string; message: string; stack: string }
    expect(e.type).toBe('TypeError'); expect(e.message).not.toMatch(/Pw123|db\.example\.com|a@b\.co/); expect(typeof e.stack).toBe('string')
    expect(lines[0].raw).not.toMatch(/Pw123|a@b\.co/)
    logger.error('weird', {}, 'plain string a@b.co'); expect((lines[1].json.error as { message: string }).message).not.toContain('a@b.co')
  })
  it('never writes secrets or chat content passed as data', () => {
    const lines = capture()
    logger.info('x', { password: 'p4ss', cookie: 'hab_session=zz', content: 'secret chat', email: 'a@b.co', note: 'call 0912345678', route: '/ok' })
    expect(lines[0].raw).not.toMatch(/p4ss|hab_session|secret chat|a@b\.co|0912345678/); expect(lines[0].json.route).toBe('/ok')
  })
  it('the message is redacted too', () => {
    const lines = capture(); logger.info('bearer Bearer abc123 leaked'); expect(lines[0].raw).not.toContain('abc123')
  })
})
