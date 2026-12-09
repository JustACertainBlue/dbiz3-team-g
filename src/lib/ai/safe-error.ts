import { NextResponse } from 'next/server'
import { internalErrorBody } from '../log/route-error'

export const GENERIC_ERROR_TEXT = 'Đã xảy ra lỗi kỹ thuật. Vui lòng thử lại sau.'
export const GENERIC_ERROR_TEXT_EN = 'A technical error occurred. Please try again later.'

/**
 * Error answer of an AIT route. An error the route expects (a handoff refusal, a text validation
 * error) keeps its own message and status; anything else is logged on the server and the browser only
 * gets a generic text, so database or host details never leave the server.
 */
export function errorResponse(
  err: unknown,
  label: string,
  expected?: (err: unknown) => { status: number } | null,
  language: 'English' | 'Vietnamese' = 'Vietnamese',
): NextResponse {
  const known = expected?.(err)
  if (known) {
    return NextResponse.json({ error: err instanceof Error ? err.message : GENERIC_ERROR_TEXT }, { status: known.status })
  }
  const body = internalErrorBody(
    err,
    { route: '/api/ait', op: label },
    {
      error: language === 'English' ? GENERIC_ERROR_TEXT_EN : GENERIC_ERROR_TEXT,
      error_code: 'INTERNAL_ERROR',
    },
  )
  return NextResponse.json(body, { status: 500 })
}
