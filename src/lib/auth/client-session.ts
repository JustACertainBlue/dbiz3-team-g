'use client'

import { sharedGet } from '@/lib/client/shared-get'
import type { SessionContext } from './session'

let lastRead: SessionContext | null = null
/** The last session this page read, or null. A hint for skipping a request that would be refused, never an authorization. */
export const lastReadSession = () => lastRead

/** Read the canonical server session for client-side presentation and navigation guards. */
export async function readSessionContext(): Promise<SessionContext> {
  const { ok, body } = await sharedGet('/api/auth/session')
  if (!ok) throw new Error('Unable to read session')
  lastRead = (body as { data: { session: SessionContext } }).data.session
  return lastRead
}
