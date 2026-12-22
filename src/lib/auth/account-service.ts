import type { SessionContext } from './session'
import { demoRepository } from '../db/application-store'

export async function ownAccount(session: SessionContext) {
  if (!session.authenticated || !session.userId) throw new Error('UNAUTHENTICATED')
  // Egress round 7: every lookup is one row by key with only the columns shown (never the password hash).
  const row = (await demoRepository().findBy('user_accounts', { user_id: session.userId }, ['full_name', 'title', 'phone', 'email', 'account_status', 'created_at', 'avatar_file_id']))
  if (!row) throw new Error('UNAUTHENTICATED')
  const repo = demoRepository()
  const agency = session.agencyId ? (await repo.findBy('agency_profiles', { agency_id: session.agencyId }, ['company_name'])) : undefined
  const provider = session.providerId ? (await repo.findBy('provider_profiles', { provider_id: session.providerId }, ['provider_id', 'current_version_no'])) : undefined
  const version = provider ? (await repo.findBy('provider_profile_versions', { provider_id: provider.provider_id, version_no: provider.current_version_no }, ['business_name'])) : undefined
  // Admin header (UI v3, human decision 2026-11-18): a UBND admin's unit is "UBND xã <village>" from the village
  // assignment (read only). HDT and unassigned UBND accounts get no organisation.
  const assignment = session.adminType === 'UBND' ? (await repo.findBy('ubnd_village_assignments', { ubnd_user_id: session.userId }, ['village_id'])) : undefined
  const village = assignment ? (await repo.findBy('villages', { village_id: assignment.village_id }, ['name'])) : undefined
  const unit = village?.name ? `UBND xã ${village.name}` : ''
  // has_avatar only when there is one, so the page does not ask for a picture that does not exist (Grafana 21/12: 404).
  return { ...(row.avatar_file_id ? { has_avatar: true } : {}), full_name: row.full_name, title: row.title, phone: row.phone, email: row.email, account_status: row.account_status, created_at: row.created_at, role: session.role, admin_type: session.adminType, data_scope: session.dataScope, organization: agency?.company_name || version?.business_name || unit, business_href: session.agencyId ? `/agency/${session.agencyId}` : session.providerId ? `/provider/${session.providerId}` : null }
}

export async function updateOwnAccount(session: SessionContext, input: Record<string, unknown>) {
  ;(await ownAccount(session))
  const full_name = typeof input.full_name === 'string' ? input.full_name.trim() : ''
  const title = typeof input.title === 'string' ? input.title.trim() : ''
  const phone = typeof input.phone === 'string' ? input.phone.trim() : ''
  if (!full_name || full_name.length > 100 || !title || !/^\+?\d{10,15}$/.test(phone)) throw new Error('INVALID_ACCOUNT')
  ;(await demoRepository().updateWhere('user_accounts', { user_id: session.userId! }, { full_name, title, phone, updated_at: new Date().toISOString() }))
  return (await ownAccount(session))
}
