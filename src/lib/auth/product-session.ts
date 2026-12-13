import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { EMPTY, INSERT_ONLY } from '@/lib/db/scope'
import { prototypeLoginEnabled } from './prototype-login'
import type { NextRequest } from 'next/server'
import { DEMO_IDENTITIES, type DemoSession } from './demo-session'
import { demoRepository } from '../db/application-store'
import { verifyPassword } from './password'
import type { DemoRow } from '../demo/types'

export const PRODUCT_SESSION_COOKIE = 'hab_session'
export const PRODUCT_SESSION_TTL_SECONDS = 60 * 60 * 12
/** Screen 15 "Ghi nhớ đăng nhập": ticked = 30 days. */
export const PRODUCT_SESSION_REMEMBER_TTL_SECONDS = 60 * 60 * 24 * 30

export type LoginFailure = 'INVALID_CREDENTIALS' | 'ACCOUNT_INACTIVE'
export type LoginResult =
  | { ok: true; token: string; identity: DemoSession }
  | { ok: false; reason: LoginFailure }

export function hashProductSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

// H24: `loaded` is the account row the caller already read in this request (one user_accounts read instead of three).
async function identityForUser(userId: string, loaded?: DemoRow): Promise<DemoSession | undefined> {
  const repo = demoRepository()
  const account = loaded ?? (await repo.where('user_accounts', { user_id: userId }))[0]
  if (!account) return undefined
  const role = account.role_code
  if (role === 'Tour_Agency' && account.account_status !== 'Approved') return undefined
  if (role !== 'Tour_Agency' && account.account_status !== 'Active') return undefined
  const base = { authenticated: true, userId, displayName: account.full_name, agencyId: null, providerId: null, villageId: null, adminType: null }
  if (role === 'Tour_Agency') {
    const profile = (await repo.where('agency_profiles', { user_id: userId }))[0]
    return profile ? { ...base, accountKey: 'agency', role: 'TourAgency', agencyId: profile.agency_id } : undefined
  }
  if (role === 'Local_Provider') {
    const profile = (await repo.where('provider_profiles', { user_id: userId }))[0]
    return profile ? { ...base, accountKey: 'provider', role: 'LocalProvider', providerId: profile.provider_id, villageId: profile.village_id } : undefined
  }
  if (role === 'ADMIN' && account.admin_type === 'HDT') return { ...base, accountKey: 'hdt', role: 'HDT', adminType: 'HDT' }
  if (role === 'ADMIN' && account.admin_type === 'UBND') {
    const assignment = (await repo.where('ubnd_village_assignments', { ubnd_user_id: userId }))[0]
    return assignment ? { ...base, accountKey: 'ubnd', role: 'UBND', adminType: 'UBND', villageId: assignment.village_id } : undefined
  }
  return undefined
}

function cookieValue(request: NextRequest | Request, name: string): string | null {
  const cookie = request.headers.get('cookie')
  const encoded = cookie?.split(';').map(part => part.trim())
    .find(part => part.startsWith(`${name}=`))?.slice(name.length + 1)
  try { return encoded ? decodeURIComponent(encoded) : null } catch { return null }
}

/**
 * Prototype credential adapter. Seed hashes are fixtures, not usable password hashes. Until AUT
 * has a production identity provider, a seeded email plus any non-empty password enters the demo.
 * Role and organization IDs always come from stored account data, never client input.
 */
export async function authenticatePrototype(email: string, password: string, ttlSeconds?: number): Promise<LoginResult> {
  if (!prototypeLoginEnabled()) return { ok: false, reason: 'INVALID_CREDENTIALS' }
  const normalizedEmail = email.trim().toLowerCase()
  if (!normalizedEmail || !password) return { ok: false, reason: 'INVALID_CREDENTIALS' }

  const account = (await demoRepository().where('user_accounts', { 'lower(email)': normalizedEmail }))[0]
  if (!account) return { ok: false, reason: 'INVALID_CREDENTIALS' }
  // Compatibility is limited to the original four fixture identities and unusable seed hashes.
  if (!Object.values(DEMO_IDENTITIES).some(item => item.userId === account.user_id)
    || !account.password_hash.includes('seedhash')) return { ok: false, reason: 'INVALID_CREDENTIALS' }
  if (!['Active', 'Approved'].includes(account.account_status)) return { ok: false, reason: 'ACCOUNT_INACTIVE' }

  const identity = (await identityForUser(account.user_id))
  if (!identity) return { ok: false, reason: 'INVALID_CREDENTIALS' }

  return (await createSession(identity, ttlSeconds))
}

async function createSession(identity: DemoSession, ttlSeconds = PRODUCT_SESSION_TTL_SECONDS): Promise<LoginResult> {
  const token = randomBytes(32).toString('base64url')
  const now = new Date()
  const userId = identity.userId!, sessionId = randomUUID()
  // B15: the account row is held FOR SHARE while the session is inserted, and its status is checked again under that lock.
  // A lock / password reset takes the same row FOR UPDATE first (db/scope.ts lockOrderOf), then revokes the account's
  // sessions: it either sees this session (login committed first) or this login sees Disabled and refuses.
  const inserted = await demoRepository().transaction({
    tables: {
      user_accounts: { where: { user_id: userId }, columns: ['user_id', 'account_status'], lock: 'share' },
      sessions: { where: INSERT_ONLY },
    },
  }, tables => {
    const account = tables.user_accounts[0]
    if (!account || !['Active', 'Approved'].includes(account.account_status)) return false
    tables.sessions.push({
      session_id: sessionId, user_id: userId, role_context: identity.role === 'TourAgency' ? 'Tour_Agency' : identity.role === 'LocalProvider' ? 'Local_Provider' : 'ADMIN',
      token_hash: hashProductSessionToken(token),
      expires_at: new Date(now.getTime() + ttlSeconds * 1000).toISOString(),
      revoked_at: '', created_at: now.toISOString(),
    })
    return true
  })
  if (!inserted) return { ok: false, reason: 'ACCOUNT_INACTIVE' }
  // spec-AUT FR-021 §5.1 / F-AUTH-07 (#56): the account list shows the last successful login.
  ;(await demoRepository().updateWhere('user_accounts', { user_id: identity.userId! }, { last_login: now.toISOString() }))
  return { ok: true, token, identity }
}

/** spec-AUT FR-007 §5.1 (#55): which refusal an inactive account gets; call only after the password matched. */
export async function inactiveLoginMessage(email: string): Promise<'Account not approved' | 'Account disabled'> {
  const account = (await demoRepository().where('user_accounts', { 'lower(email)': email.trim().toLowerCase() }))[0]
  return account?.account_status === 'Disabled' ? 'Account disabled' : 'Account not approved'
}

/** Password verification reused from PR #11, adapted to the shared repository and session. */
export async function authenticateAccount(email: string, password: string, remember = false): Promise<LoginResult> {
  const ttlSeconds = remember ? PRODUCT_SESSION_REMEMBER_TTL_SECONDS : PRODUCT_SESSION_TTL_SECONDS
  if (!email.trim() || !password.trim()) return { ok: false, reason: 'INVALID_CREDENTIALS' }
  const account = (await demoRepository().where('user_accounts', { 'lower(email)': email.trim().toLowerCase() }))[0]
  if (!account) return { ok: false, reason: 'INVALID_CREDENTIALS' }
  if (prototypeLoginEnabled() && account.password_hash.includes('seedhash')) return (await authenticatePrototype(email, password, ttlSeconds))
  if (!await verifyPassword(password, account.password_hash)) return { ok: false, reason: 'INVALID_CREDENTIALS' }
  const identity = (await identityForUser(account.user_id))
  if (!identity) return { ok: false, reason: 'ACCOUNT_INACTIVE' }
  return (await createSession(identity, ttlSeconds))
}

export async function productSessionFromRequest(request: NextRequest | Request): Promise<DemoSession | null> {
  return (await productSessionAccountFromRequest(request))?.identity ?? null
}

/** The product session and the account row it was checked against (H24: callers reuse the row instead of reading it again). */
export async function productSessionAccountFromRequest(request: NextRequest | Request): Promise<{ identity: DemoSession; account: DemoRow } | null> {
  const token = cookieValue(request, PRODUCT_SESSION_COOKIE)
  if (!token) return null
  const session = (await demoRepository().where('sessions', { token_hash: hashProductSessionToken(token) }))
    .find(row => !row.revoked_at && Date.parse(row.expires_at) > Date.now())
  if (!session) return null
  const account = (await demoRepository().where('user_accounts', { user_id: session.user_id }))[0]
  if (!account || !['Active', 'Approved'].includes(account.account_status)) return null
  if (session.role_context !== account.role_code) return null
  const identity = await identityForUser(session.user_id, account)
  return identity ? { identity, account } : null
}

export async function revokeProductSession(request: NextRequest | Request): Promise<boolean> {
  const token = cookieValue(request, PRODUCT_SESSION_COOKIE)
  if (!token) return false
  return Boolean((await demoRepository().updateWhere('sessions', { token_hash: hashProductSessionToken(token), revoked_at: EMPTY },
    { revoked_at: new Date().toISOString() })))
}

export async function workspacePath(identity: DemoSession): Promise<string> {
  if ((await accountNeedsPasswordChange(identity.userId))) return '/account/change-password'
  if (identity.role === 'TourAgency') return '/explore'
  if (identity.role === 'LocalProvider') return `/provider/${identity.providerId}/dashboard`
  if (identity.role === 'UBND') return '/admin/providers'
  if (identity.role === 'HDT') return '/admin'
  return '/explore'
}

export async function accountNeedsPasswordChange(userId: string | null): Promise<boolean> {
  const row = userId && (await demoRepository().where('user_accounts', { user_id: userId }))[0]
  return needsPasswordChange(row || undefined)
}

/** The password-change gate on an account row already read. */
export function needsPasswordChange(row: DemoRow | undefined): boolean {
  return Boolean(row && row.must_change_password === 'true' && !row.password_hash.includes('seedhash'))
}
