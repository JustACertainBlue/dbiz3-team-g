import { logger } from './index'
import { currentRequestId } from './context'

// One ERROR line (with a redacted stack and the request id) for every UNEXPECTED failure of an API route, and the request id
// handed back as `reference` so a user can quote it and an operator can find the line in Render Logs.
// Expected business errors (BookingError, MediaError, RegistrationError, ChatError, AuthError, ...) are NOT logged here: an error
// that declares its own HTTP status other than 500 is a planned answer (4xx, or a deliberate 503 such as "e-mail not configured"),
// and so is bad input (ZodError, SyntaxError from request.json()). Only an error with no status, or a status of 500, is an incident.
// What goes in the log is decided by ./index and ./redact (message and stack are redacted there); `route` and `op` must be
// fixed strings written in the route file, never user input.
export interface RouteErrorContext { route: string; op: string }

/** What a user sees for an unexpected failure (HTTP 500): never the raw error message, which can hold a connection string, SQL
 * or a path. The detail stays in the log, found through `reference`. */
export const INTERNAL_ERROR_MESSAGE = 'Đã có lỗi hệ thống. Vui lòng thử lại.'

/** True when the error is a planned answer (it declares an HTTP status other than 500) or a rejected input, not a bug or an outage. */
export function isExpectedError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const { statusCode, status, name } = error as { statusCode?: unknown; status?: unknown; name?: unknown }
  for (const value of [statusCode, status]) if (typeof value === 'number') return value !== 500
  return name === 'ZodError' || name === 'SyntaxError'
}

/** Logs an unexpected error once, at ERROR, with its stack. Returns the request id (the `reference`), if there is one. */
export function logRouteError(error: unknown, context: RouteErrorContext): string | undefined {
  if (!isExpectedError(error)) logger.error('api route failed', { route: context.route, op: context.op }, error)
  return currentRequestId()
}

/** Response body for a failure: the original body, unchanged, plus `reference` when the error was unexpected and a request id exists. */
export function internalErrorBody<T extends object>(error: unknown, context: RouteErrorContext, body: T): T | (T & { reference: string }) {
  if (isExpectedError(error)) return body
  const reference = logRouteError(error, context)
  return reference ? { ...body, reference } : body
}
