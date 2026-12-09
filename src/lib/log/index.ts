import { currentRequestId } from './context'
import { redactData, redactString } from './redact'

// One JSON object per event (RFC 5424 severities, UTC ISO 8601 timestamp). The sink is console.*: stdout for DEBUG/INFO,
// stderr for WARN/ERROR/FATAL, which is what Render collects. Never pass secrets, chat text or personal data; the
// redaction in ./redact is a second line of defence, not permission.
export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'FATAL'
const RANK: Record<LogLevel, number> = { DEBUG: 10, INFO: 20, WARN: 30, ERROR: 40, FATAL: 50 }
const SERVICE = 'hanoi-artisan-bridge'
const RESERVED = new Set(['timestamp', 'level', 'service', 'env', 'version', 'message', 'request_id', 'error'])

function threshold(): number {
  const wanted = (process.env.LOG_LEVEL ?? '').trim().toUpperCase()
  return wanted in RANK ? RANK[wanted as LogLevel] : RANK.INFO
}

function serializeError(error: unknown): { type: string; message: string; stack?: string } {
  if (error instanceof Error) {
    const stack = error.stack ? redactString(error.stack.replace(/file:\/\//g, '')).split('\n').slice(0, 8).join('\n').slice(0, 1500) : undefined
    return { type: error.name || 'Error', message: redactString(error.message).slice(0, 300), ...(stack ? { stack } : {}) }
  }
  return { type: 'NonError', message: redactString(String(error)).slice(0, 300) }
}

export function log(level: LogLevel, message: string, data?: Record<string, unknown>, error?: unknown): void {
  if (RANK[level] < threshold()) return
  const version = (process.env.RENDER_GIT_COMMIT ?? '').slice(0, 7)
  const requestId = currentRequestId()
  const fields = (redactData(data ?? {}) ?? {}) as Record<string, unknown>
  const record: Record<string, unknown> = {
    timestamp: new Date().toISOString(), level, service: SERVICE, env: process.env.NODE_ENV ?? 'unknown',
    ...(version ? { version } : {}), message: redactString(message).slice(0, 300), ...(requestId ? { request_id: requestId } : {}),
  }
  for (const [key, value] of Object.entries(fields)) if (!RESERVED.has(key)) record[key] = value
  if (error !== undefined) record.error = serializeError(error)
  let line: string
  try { line = JSON.stringify(record) } catch { line = JSON.stringify({ timestamp: record.timestamp, level, service: SERVICE, message: 'log record could not be serialised' }) }
  if (level === 'DEBUG') console.debug(line)
  else if (level === 'INFO') console.info(line)
  else if (level === 'WARN') console.warn(line)
  else console.error(line)
}

export const logger = {
  debug: (message: string, data?: Record<string, unknown>, error?: unknown) => log('DEBUG', message, data, error),
  info: (message: string, data?: Record<string, unknown>, error?: unknown) => log('INFO', message, data, error),
  warn: (message: string, data?: Record<string, unknown>, error?: unknown) => log('WARN', message, data, error),
  error: (message: string, data?: Record<string, unknown>, error?: unknown) => log('ERROR', message, data, error),
  fatal: (message: string, data?: Record<string, unknown>, error?: unknown) => log('FATAL', message, data, error),
}
