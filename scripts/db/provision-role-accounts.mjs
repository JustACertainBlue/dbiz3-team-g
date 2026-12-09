// Provision role accounts (<slug>@gmail.com) and disable tester accounts for Hanoi Artisan Bridge.
//
// Usage:
//   node scripts/db/provision-role-accounts.mjs [--dry-run] [--apply] [--target-prod] [--out-dir <dir>]
//   node scripts/db/provision-role-accounts.mjs --disable-testers [--dry-run] [--apply] [--target-prod] [--out-dir <dir>]
//   node scripts/db/provision-role-accounts.mjs --undo <file> [--dry-run] [--apply] [--target-prod]
//
// Safety:
// - Dry-run is default and performs no writes. --apply is required to commit database changes and write output files.
// - Output files (accounts.csv, undo.json) are written INSIDE the database transaction before COMMIT, so any file write
//   failure rolls back all database changes.
// - On POSIX, files are written with mode 0600 (0700 dir). On Windows, NTFS ACLs are restricted to the current user via
//   icacls (/inheritance:r /grant:r <user>:F) because POSIX 0600 does not restrict NTFS read access.
// - Never sends any email, never configures SMTP, never prints passwords or password hashes to terminal/logs.
// - Connects with DATABASE_APP_URL (restricted hab_app role) and enforces project ref & retired ref guards.
// - On --undo, verifies current DB state matches the recorded `applied` snapshot before restoring; revoked sessions
//   cannot be restored.
import { execFileSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import bcrypt from 'bcryptjs'
import { assertNoRetiredRef, DEV_PROJECT_REF, PROD_PROJECT_REF } from './project-refs.mjs'
import { projectRefFromDatabaseUrl } from './lecturer-accounts.mjs'
import { meetsPasswordRule } from './test-accounts.mjs'
import { safeDatabaseError } from './config.mjs'
import { connection } from './shared.mjs'

export const PRODUCTION_BCRYPT_COST = 12
export const DEFAULT_OUT_BASE = '.demo-data/role-accounts'

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const LOWER = 'abcdefghijkmnopqrstuvwxyz'
const DIGITS = '23456789'
const SPECIAL = '!#$%*+-=?@_'
const ALL = UPPER + LOWER + DIGITS + SPECIAL

const TESTER_EMAIL_PATTERNS = [
  /^.*-tester@example\.invalid$/i,
  /^t-.*-agency@example\.invalid$/i,
  /^t-.*-hdt@example\.invalid$/i,
]

export function isTesterDisplayName(value) {
  const text = String(value ?? '').trimStart()
  return text.startsWith('[T-') || text.startsWith('[Tester]')
}

export function isTesterAccount(account, orgName = '') {
  const email = String(account?.email ?? '').trim()
  if (TESTER_EMAIL_PATTERNS.some(pattern => pattern.test(email))) return true
  if (isTesterDisplayName(account?.full_name)) return true
  if (isTesterDisplayName(orgName)) return true
  return false
}

export function slugifyVietnamese(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
}

export function baseSlugForRole(roleLabel, orgName) {
  const orgSlug = slugifyVietnamese(orgName)
  if (roleLabel === 'HDT') {
    return 'so-du-lich'
  }
  if (roleLabel === 'UBND') {
    const clean = orgSlug.replace(/^ubnd-/, '')
    return clean ? `ubnd-${clean}` : 'ubnd'
  }
  if (roleLabel === 'Local_Provider') {
    if (!orgSlug) return 'xuong'
    return orgSlug.startsWith('xuong-') ? orgSlug : `xuong-${orgSlug}`
  }
  if (roleLabel === 'Tour_Agency') {
    if (!orgSlug) return 'congty'
    if (orgSlug.startsWith('congty-')) return orgSlug
    if (orgSlug.startsWith('cong-ty-')) return `congty-${orgSlug.slice('cong-ty-'.length)}`
    return `congty-${orgSlug}`
  }
  return orgSlug || 'account'
}

export function resolveUniqueGmail(baseSlug, usedEmails) {
  const cleanBase = baseSlug || 'account'
  let candidate = `${cleanBase}@gmail.com`
  if (!usedEmails.has(candidate)) {
    usedEmails.add(candidate)
    return candidate
  }
  let suffix = 2
  while (usedEmails.has(`${cleanBase}-${suffix}@gmail.com`)) {
    suffix += 1
  }
  candidate = `${cleanBase}-${suffix}@gmail.com`
  usedEmails.add(candidate)
  return candidate
}

/** Cryptographically random 14-character password meeting the AUT password rule. */
export function generateRolePassword(random = randomBytes) {
  const bytes = random(32)
  const chars = [UPPER, LOWER, DIGITS, SPECIAL].map((set, index) => set[bytes[index] % set.length])
  for (let index = 4; index < 14; index += 1) {
    chars.push(ALL[bytes[index] % ALL.length])
  }
  for (let index = chars.length - 1; index > 0; index -= 1) {
    const other = bytes[14 + index] % (index + 1)
    ;[chars[index], chars[other]] = [chars[other], chars[index]]
  }
  const password = chars.join('')
  if (password.length !== 14 || !meetsPasswordRule(password)) {
    throw new Error('Generated password does not meet the 14-character password rule')
  }
  return password
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Only treat an account as already provisioned when its email matches the deterministic role slug
 * (<baseSlug>@gmail.com or <baseSlug>-<n>@gmail.com with n >= 2), it has a non-seed password hash,
 * and must_change_password is false. A real personal/company Gmail (e.g. owner@gmail.com) is NOT skipped.
 */
export function isAlreadyProvisioned(account, roleLabel, organization) {
  const email = String(account?.email ?? '').trim().toLowerCase()
  const expectedBase = baseSlugForRole(roleLabel, organization)
  const slugPattern = new RegExp(`^${escapeRegExp(expectedBase)}(?:-(?:[2-9]|[1-9][0-9]+))?@gmail\\.com$`)
  if (!slugPattern.test(email)) return false
  const mustChange = account?.must_change_password === true || String(account?.must_change_password ?? 'false') === 'true'
  if (mustChange) return false
  if (typeof account?.has_real_password === 'boolean') return account.has_real_password
  const hash = String(account?.password_hash ?? '')
  return Boolean(hash) && !hash.includes('seedhash')
}

function csvCell(value) {
  const text = String(value ?? '')
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function formatAccountsCsv(rows) {
  const header = 'role,organization,email,password'
  const lines = rows.map(row => [row.role, row.organization, row.email, row.password].map(csvCell).join(','))
  return [header, ...lines].join('\n') + '\n'
}

export function verifyWindowsAclOutput(targetPath, output, principal) {
  const lines = String(output ?? '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !/^Successfully processed \d+ files/i.test(line))

  const escapedPath = targetPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pathPrefix = new RegExp(`^${escapedPath}\\s+`, 'i')
  const aceLines = lines.map(line => line.replace(pathPrefix, '').trim()).filter(Boolean)

  if (!aceLines.length) {
    throw new Error(`NTFS ACL verification failed on ${targetPath}: no ACL entries returned`)
  }
  const expectedPrefix = `${principal.toLowerCase()}:`
  for (const ace of aceLines) {
    const lower = ace.toLowerCase()
    if (!lower.startsWith(expectedPrefix) || !ace.includes('(F)')) {
      throw new Error(`NTFS ACL verification failed on ${targetPath}: unexpected ACL entry "${ace}"`)
    }
  }
}

/** @param {string} targetPath @param {boolean} isDir @param {{ env?: Record<string, string | undefined>, exec?: any }} [deps] */
export function restrictWindowsAcl(targetPath, isDir, { env = process.env, exec = execFileSync } = {}) {
  const username = env.USERNAME
  if (!username) {
    throw new Error(`Cannot determine Windows USERNAME to restrict NTFS ACL on ${targetPath}`)
  }
  const principal = env.USERDOMAIN ? `${env.USERDOMAIN}\\${username}` : username
  const grant = isDir ? `${principal}:(OI)(CI)F` : `${principal}:F`
  exec('icacls', [targetPath, '/inheritance:r', '/grant:r', grant], { encoding: 'utf8' })
  const aclOutput = exec('icacls', [targetPath], { encoding: 'utf8' })
  verifyWindowsAclOutput(targetPath, aclOutput, principal)
}

/**
 * Creates output dir (if new), applies & verifies ACL on dir BEFORE writing any sensitive file,
 * writes each file, applies & verifies ACL on each file, and returns a cleanup() function.
 * Any failure cleans up only the files/dir created by this run and throws (never warns and continues).
 * @param {string} targetDir
 * @param {Array<{ name: string, content: string }>} files
 * @param {{ platform?: string, env?: Record<string, string | undefined>, exec?: any, fs?: any }} [opts]
 */
export function writeRestrictedFiles(
  targetDir,
  files,
  {
    platform = process.platform,
    env = process.env,
    exec = execFileSync,
    fs = { existsSync, mkdirSync, writeFileSync, rmSync },
  } = {},
) {
  const dirExisted = fs.existsSync(targetDir)
  let createdDir = false
  const createdFiles = []

  const cleanup = () => {
    for (const filePath of [...createdFiles].reverse()) {
      try { fs.rmSync(filePath, { force: true }) } catch { /* best-effort cleanup */ }
    }
    if (createdDir) {
      try { fs.rmSync(targetDir, { recursive: true, force: true }) } catch { /* best-effort cleanup */ }
    }
  }

  try {
    if (!dirExisted) {
      fs.mkdirSync(targetDir, { recursive: true, mode: 0o700 })
      createdDir = true
    }
    if (platform === 'win32') {
      restrictWindowsAcl(targetDir, true, { env, exec })
    }
    for (const { name, content } of files) {
      const filePath = join(targetDir, name)
      fs.writeFileSync(filePath, content, { mode: 0o600 })
      createdFiles.push(filePath)
      if (platform === 'win32') {
        restrictWindowsAcl(filePath, false, { env, exec })
      }
    }
    return cleanup
  } catch (error) {
    cleanup()
    throw error
  }
}

export function parseArgs(argv) {
  const options = {
    apply: false,
    disableTesters: false,
    targetProd: false,
    undo: undefined,
    outDir: undefined,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--dry-run') options.apply = false
    else if (arg === '--apply') options.apply = true
    else if (arg === '--disable-testers') options.disableTesters = true
    else if (arg === '--target-prod') options.targetProd = true
    else if (arg === '--undo' || arg === '--out-dir') {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) throw new Error(`${arg} requires a value`)
      if (arg === '--undo') options.undo = value
      else options.outDir = value
      index += 1
    } else {
      throw new Error(`Unknown option: ${arg}`)
    }
  }
  if (options.disableTesters && options.undo) {
    throw new Error('--disable-testers and --undo cannot be combined')
  }
  return options
}

export function rolePreflight(env, options = {}) {
  assertNoRetiredRef('DATABASE_APP_URL', env.DATABASE_APP_URL)
  assertNoRetiredRef('CONFIRM_PROJECT_REF', env.CONFIRM_PROJECT_REF)
  if (!env.DATABASE_APP_URL) {
    throw new Error('DATABASE_APP_URL is not configured. Nothing was changed.')
  }
  const projectRef = projectRefFromDatabaseUrl(env.DATABASE_APP_URL)
  if (!projectRef) {
    throw new Error('Cannot read Supabase project ref from DATABASE_APP_URL. Nothing was changed.')
  }
  if (options.targetProd) {
    if (projectRef !== PROD_PROJECT_REF) {
      throw new Error(`--target-prod requires PROD project ref (${PROD_PROJECT_REF}), got "${projectRef}". Nothing was changed.`)
    }
    const confirm = String(env.CONFIRM_PROJECT_REF ?? '').trim()
    if (confirm !== PROD_PROJECT_REF) {
      throw new Error(`CONFIRM_PROJECT_REF must equal "${PROD_PROJECT_REF}" when using --target-prod. Nothing was changed.`)
    }
  } else if (projectRef !== DEV_PROJECT_REF) {
    throw new Error(`DATABASE_APP_URL points to "${projectRef}", not DEV (${DEV_PROJECT_REF}). Pass --target-prod with CONFIRM_PROJECT_REF for production. Nothing was changed.`)
  }
  return { projectRef }
}

function deterministicSort(accounts) {
  return [...accounts].sort((a, b) =>
    String(a.role_code ?? '').localeCompare(String(b.role_code ?? ''))
    || String(a.admin_type ?? '').localeCompare(String(b.admin_type ?? ''))
    || String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''))
    || String(a.user_id ?? '').localeCompare(String(b.user_id ?? ''))
  )
}

function buildContextMaps(context) {
  const villagesById = new Map((context.villages ?? []).map(v => [v.village_id, v]))
  const ubndByUserId = new Map((context.ubnd_village_assignments ?? []).map(a => [a.ubnd_user_id, a]))
  const providerByUserId = new Map((context.provider_profiles ?? []).map(p => [p.user_id, p]))
  const agencyByUserId = new Map((context.agency_profiles ?? []).map(a => [a.user_id, a]))
  const versionByKey = new Map(
    (context.provider_profile_versions ?? []).map(v => [`${v.provider_id}:${v.version_no}`, v]),
  )
  return { villagesById, ubndByUserId, providerByUserId, agencyByUserId, versionByKey }
}

function resolveEligibleRole(account, maps) {
  if (account.role_code === 'ADMIN' && account.admin_type === 'HDT' && account.account_status === 'Active') {
    return { roleLabel: 'HDT', organization: 'Sở Du lịch' }
  }
  if (account.role_code === 'ADMIN' && account.admin_type === 'UBND' && account.account_status === 'Active') {
    const assignment = maps.ubndByUserId.get(account.user_id)
    const village = assignment ? maps.villagesById.get(assignment.village_id) : undefined
    if (!assignment || !village) return null
    return { roleLabel: 'UBND', organization: `UBND ${village.name}` }
  }
  if (account.role_code === 'Local_Provider' && account.account_status === 'Active') {
    const profile = maps.providerByUserId.get(account.user_id)
    if (!profile) return null
    const verNo = profile.published_version_no || profile.current_version_no || '1'
    const version = maps.versionByKey.get(`${profile.provider_id}:${verNo}`)
    const org = version?.business_name || account.full_name || 'Xưởng thủ công'
    return { roleLabel: 'Local_Provider', organization: org }
  }
  if (account.role_code === 'Tour_Agency' && account.account_status === 'Approved') {
    const agency = maps.agencyByUserId.get(account.user_id)
    if (!agency) return null
    const org = agency.company_name || account.full_name || 'Công ty du lịch'
    return { roleLabel: 'Tour_Agency', organization: org }
  }
  return null
}

function orgNameForTesterCheck(account, maps) {
  const agency = maps.agencyByUserId.get(account.user_id)
  if (agency?.company_name) return agency.company_name
  const provider = maps.providerByUserId.get(account.user_id)
  if (provider) {
    const verNo = provider.published_version_no || provider.current_version_no || '1'
    const version = maps.versionByKey.get(`${provider.provider_id}:${verNo}`)
    if (version?.business_name) return version.business_name
  }
  return ''
}

export async function planProvisioning(port) {
  const [candidates, usedEmailList, context] = await Promise.all([
    port.fetchProvisionCandidates(),
    port.fetchAllUsedEmails(),
    port.fetchRoleContext(),
  ])
  const maps = buildContextMaps(context)
  const usedEmails = new Set(usedEmailList.map(e => String(e).trim().toLowerCase()).filter(Boolean))
  const items = []

  for (const account of deterministicSort(candidates)) {
    const testerOrg = orgNameForTesterCheck(account, maps)
    if (isTesterAccount(account, testerOrg)) {
      items.push({ action: 'excluded_tester', user_id: account.user_id, currentEmail: account.email, role: account.role_code })
      continue
    }
    const eligible = resolveEligibleRole(account, maps)
    if (!eligible) continue

    if (isAlreadyProvisioned(account, eligible.roleLabel, eligible.organization)) {
      items.push({
        action: 'skip',
        reason: 'already_provisioned',
        user_id: account.user_id,
        role: eligible.roleLabel,
        organization: eligible.organization,
        email: String(account.email).trim().toLowerCase(),
      })
      continue
    }

    const baseSlug = baseSlugForRole(eligible.roleLabel, eligible.organization)
    const targetEmail = resolveUniqueGmail(baseSlug, usedEmails)
    items.push({
      action: 'provision',
      user_id: account.user_id,
      role: eligible.roleLabel,
      organization: eligible.organization,
      fromEmail: account.email,
      toEmail: targetEmail,
      account_status: account.account_status,
    })
  }
  return items
}

/** @param {any} port @param {any} deps @param {{ apply?: boolean, projectRef?: string, outDir?: string }} [options] */
export async function runProvision(port, deps, { apply = false, projectRef = 'local', outDir = undefined } = {}) {
  const items = await planProvisioning(port)
  const toProvision = items.filter(item => item.action === 'provision')
  const skipped = items.filter(item => item.action === 'skip')
  const excludedTesters = items.filter(item => item.action === 'excluded_tester')

  if (!apply) {
    return { applied: false, toProvision, skipped, excludedTesters, csvRows: [], undoDoc: null, outDir: null }
  }

  const now = deps.now().toISOString()
  const targetDir = outDir ?? join(DEFAULT_OUT_BASE, now.replace(/[:.]/g, '-'))
  const csvRows = []
  const undoAccounts = []
  let undoDoc = null

  let cleanupFiles = null
  try {
    await port.transaction(async () => {
      const prevByUserId = await port.fetchPreviousCredentials(toProvision.map(item => item.user_id))
      for (const item of toProvision) {
        const prev = prevByUserId.get(item.user_id)
        if (!prev) throw new Error(`Missing user_accounts row for ${item.user_id} during apply`)
        const password = (deps.generatePassword ?? generateRolePassword)()
        const hash = await deps.hash(password)
        await port.updateUserAccount(item.user_id, {
          email: item.toEmail,
          password_hash: hash,
          must_change_password: false,
          password_changed_at: now,
          updated_at: now,
        })
        await port.revokeUserSessions(item.user_id, now)
        csvRows.push({
          role: item.role,
          organization: item.organization,
          email: item.toEmail,
          password,
        })
        undoAccounts.push({
          user_id: item.user_id,
          previous: {
            email: prev.email,
            password_hash: prev.password_hash,
            must_change_password: prev.must_change_password,
            password_changed_at: prev.password_changed_at ?? null,
            account_status: prev.account_status,
            updated_at: prev.updated_at,
          },
          applied: {
            email: item.toEmail,
            password_hash: hash,
            must_change_password: false,
            password_changed_at: now,
            account_status: prev.account_status,
            updated_at: now,
          },
        })
        deps.log.info(`[role-accounts] provisioned ${item.user_id} (${item.role}) -> ${item.toEmail}`)
      }

      undoDoc = {
        kind: 'hab-role-accounts-undo',
        version: 1,
        mode: 'provision',
        projectRef,
        createdAt: now,
        note: 'Revoked sessions are not restorable by --undo.',
        accounts: undoAccounts,
      }

      // Write files INSIDE the transaction before COMMIT so any write/ACL failure rolls back DB changes.
      if (deps.writeFiles !== false) {
        const files = [
          { name: 'accounts.csv', content: formatAccountsCsv(csvRows) },
          { name: 'undo.json', content: JSON.stringify(undoDoc, null, 2) + '\n' },
        ]
        if (deps.writeFile) {
          for (const file of files) deps.writeFile(join(targetDir, file.name), file.content)
        } else {
          cleanupFiles = writeRestrictedFiles(targetDir, files, deps.fileOpts)
        }
      }
    })
  } catch (error) {
    cleanupFiles?.()
    throw error
  }

  return { applied: true, toProvision, skipped, excludedTesters, csvRows, undoDoc, outDir: targetDir }
}

export async function planDisableTesters(port) {
  const candidates = await port.fetchTesterCandidates()
  const testers = []
  for (const row of deterministicSort(candidates)) {
    if (!isTesterAccount(row, row.org_name ?? '')) continue
    testers.push({
      action: row.account_status === 'Disabled' ? 'already_disabled' : 'disable',
      user_id: row.user_id,
      email: row.email,
      full_name: row.full_name,
      role_code: row.role_code,
      account_status: row.account_status,
      bookingCount: Number(row.booking_count ?? 0),
      previous: {
        email: row.email,
        account_status: row.account_status,
        updated_at: row.updated_at,
      },
    })
  }
  return testers
}

/** @param {any} port @param {any} deps @param {{ apply?: boolean, projectRef?: string, outDir?: string }} [options] */
export async function runDisableTesters(port, deps, { apply = false, projectRef = 'local', outDir = undefined } = {}) {
  const testers = await planDisableTesters(port)
  const toDisable = testers.filter(t => t.action === 'disable')
  const alreadyDisabled = testers.filter(t => t.action === 'already_disabled')

  if (!apply) {
    return { applied: false, toDisable, alreadyDisabled, undoDoc: null, outDir: null }
  }

  const now = deps.now().toISOString()
  const targetDir = outDir ?? join(DEFAULT_OUT_BASE, `disable-testers-${now.replace(/[:.]/g, '-')}`)
  const undoAccounts = []
  let undoDoc = null

  let cleanupFiles = null
  try {
    await port.transaction(async () => {
      for (const item of toDisable) {
        await port.updateUserAccount(item.user_id, {
          account_status: 'Disabled',
          updated_at: now,
        })
        await port.revokeUserSessions(item.user_id, now)
        await port.insertStatusHistory({
          history_id: randomUUID(),
          user_id: item.user_id,
          from_status: item.account_status,
          to_status: 'Disabled',
          changed_by: null,
          changed_at: now,
          reason: 'Tester account disabled by db:provision-role-accounts --disable-testers',
        })
        await port.insertAuditLog({
          audit_id: randomUUID(),
          actor_user_id: null,
          action: 'DISABLE_TESTER_ACCOUNT',
          target_type: 'UserAccount',
          target_id: item.user_id,
          occurred_at: now,
          change_or_result: { previous_status: item.account_status, status: 'Disabled', email: item.email },
        })
        undoAccounts.push({
          user_id: item.user_id,
          previous: item.previous,
          applied: {
            email: item.email,
            account_status: 'Disabled',
            updated_at: now,
          },
        })
        deps.log.info(`[role-accounts] disabled tester ${item.user_id} (${item.email}), bookings preserved: ${item.bookingCount}`)
      }

      undoDoc = {
        kind: 'hab-role-accounts-undo',
        version: 1,
        mode: 'disable-testers',
        projectRef,
        createdAt: now,
        note: 'Revoked sessions are not restorable by --undo.',
        accounts: undoAccounts,
      }

      // Write undo.json INSIDE the transaction before COMMIT so any write/ACL failure rolls back DB changes.
      if (deps.writeFiles !== false) {
        const files = [{ name: 'undo.json', content: JSON.stringify(undoDoc, null, 2) + '\n' }]
        if (deps.writeFile) {
          for (const file of files) deps.writeFile(join(targetDir, file.name), file.content)
        } else {
          cleanupFiles = writeRestrictedFiles(targetDir, files, deps.fileOpts)
        }
      }
    })
  } catch (error) {
    cleanupFiles?.()
    throw error
  }

  return { applied: true, toDisable, alreadyDisabled, undoDoc, outDir: targetDir }
}

function sameTimestamp(a, b) {
  const da = Date.parse(String(a ?? ''))
  const db = Date.parse(String(b ?? ''))
  if (Number.isFinite(da) && Number.isFinite(db)) return da === db
  return String(a ?? '') === String(b ?? '')
}

function asBool(val) {
  return val === true || String(val) === 'true'
}

export async function runUndo(port, undoDoc, deps, { apply = false, projectRef = 'local' } = {}) {
  if (!undoDoc || undoDoc.kind !== 'hab-role-accounts-undo' || undoDoc.version !== 1 || !Array.isArray(undoDoc.accounts)) {
    throw new Error('Invalid role-accounts undo file. Nothing was changed.')
  }
  if (undoDoc.projectRef && projectRef && undoDoc.projectRef !== projectRef) {
    throw new Error(`Undo file belongs to project "${undoDoc.projectRef}", not "${projectRef}". Nothing was changed.`)
  }

  const userIds = undoDoc.accounts.map(entry => entry.user_id)
  const currentByUserId = await port.fetchUndoTargets(userIds)
  const conflicts = []

  for (const entry of undoDoc.accounts) {
    const current = currentByUserId.get(entry.user_id)
    if (!current) {
      conflicts.push(`user_accounts ${entry.user_id}: row not found`)
      continue
    }
    const applied = entry.applied ?? {}
    if (applied.updated_at && !sameTimestamp(current.updated_at, applied.updated_at)) {
      conflicts.push(`user_accounts ${entry.user_id}: updated_at changed since script ran`)
      continue
    }
    if (applied.account_status && current.account_status !== applied.account_status) {
      conflicts.push(`user_accounts ${entry.user_id}: account_status changed from "${applied.account_status}" to "${current.account_status}"`)
      continue
    }
    if (undoDoc.mode === 'provision') {
      if (String(current.email ?? '').toLowerCase() !== String(applied.email ?? '').toLowerCase()) {
        conflicts.push(`user_accounts ${entry.user_id}: email changed since provisioning`)
        continue
      }
      if (applied.password_hash && current.password_hash !== applied.password_hash) {
        conflicts.push(`user_accounts ${entry.user_id}: password_hash changed since provisioning`)
        continue
      }
      if (typeof applied.must_change_password === 'boolean' && asBool(current.must_change_password) !== applied.must_change_password) {
        conflicts.push(`user_accounts ${entry.user_id}: must_change_password changed since provisioning`)
      }
    }
  }

  if (conflicts.length) {
    throw new Error(`Undo aborted: ${conflicts.length} conflict(s) detected (${conflicts.slice(0, 5).join('; ')}). Nothing was changed.`)
  }

  if (!apply) {
    return { applied: false, restorable: undoDoc.accounts.length, conflicts: [] }
  }

  let restored = 0
  await port.transaction(async () => {
    for (const entry of undoDoc.accounts) {
      const prev = entry.previous
      const changes = undoDoc.mode === 'disable-testers'
        ? { account_status: prev.account_status, updated_at: prev.updated_at }
        : {
            email: prev.email,
            password_hash: prev.password_hash,
            must_change_password: asBool(prev.must_change_password),
            password_changed_at: prev.password_changed_at || null,
            updated_at: prev.updated_at,
          }
      restored += await port.updateUserAccount(entry.user_id, changes)
    }
  })
  deps.log.info(`[role-accounts] undo restored ${restored} account(s). Note: previously revoked sessions cannot be restored.`)
  return { applied: true, restored, conflicts: [] }
}

const IDENTIFIER = /^[a-z][a-z0-9_]*$/
const quote = name => { if (!IDENTIFIER.test(name)) throw new Error('Invalid identifier'); return `"${name}"` }
const sqlValue = value => value !== null && typeof value === 'object' ? JSON.stringify(value) : value

function postgresPort(client) {
  return {
    async fetchAllUsedEmails() {
      const { rows } = await client.query(
        `SELECT LOWER(TRIM(email)) AS email FROM public.user_accounts WHERE email IS NOT NULL AND TRIM(email) <> ''`,
      )
      return rows.map(r => r.email)
    },
    async fetchProvisionCandidates() {
      const { rows } = await client.query(
        `SELECT user_id, email, role_code, admin_type, account_status, full_name, must_change_password,
                created_at, updated_at, (password_hash NOT LIKE '%seedhash%') AS has_real_password
         FROM public.user_accounts
         WHERE (role_code = 'ADMIN' AND admin_type IN ('HDT', 'UBND') AND account_status = 'Active')
            OR (role_code = 'Local_Provider' AND account_status = 'Active')
            OR (role_code = 'Tour_Agency' AND account_status = 'Approved')`,
      )
      return rows
    },
    async fetchRoleContext() {
      const [villages, ubnd, providers, versions, agencies] = await Promise.all([
        client.query(`SELECT village_id, name FROM public.villages`),
        client.query(`SELECT ubnd_user_id, village_id FROM public.ubnd_village_assignments`),
        client.query(`SELECT provider_id, user_id, current_version_no, published_version_no FROM public.provider_profiles`),
        client.query(
          `SELECT pv.provider_id, pv.version_no, pv.business_name
           FROM public.provider_profile_versions pv
           JOIN public.provider_profiles p
             ON p.provider_id = pv.provider_id
            AND pv.version_no = COALESCE(p.published_version_no, p.current_version_no, 1)`,
        ),
        client.query(`SELECT agency_id, user_id, company_name FROM public.agency_profiles`),
      ])
      return {
        villages: villages.rows,
        ubnd_village_assignments: ubnd.rows,
        provider_profiles: providers.rows,
        provider_profile_versions: versions.rows,
        agency_profiles: agencies.rows,
      }
    },
    async fetchPreviousCredentials(userIds) {
      if (!userIds.length) return new Map()
      const { rows } = await client.query(
        `SELECT user_id, email, password_hash, must_change_password, password_changed_at, account_status, updated_at
         FROM public.user_accounts
         WHERE user_id = ANY($1::uuid[])`,
        [userIds],
      )
      return new Map(rows.map(r => [r.user_id, r]))
    },
    async fetchTesterCandidates() {
      const { rows } = await client.query(
        `SELECT u.user_id, u.email, u.full_name, u.role_code, u.account_status, u.created_at, u.updated_at,
                COALESCE(ap.company_name, pv.business_name, '') AS org_name,
                (
                  SELECT COUNT(*)::int
                  FROM public.bookings b
                  WHERE (ap.agency_id IS NOT NULL AND b.agency_id = ap.agency_id)
                     OR (pp.provider_id IS NOT NULL AND b.provider_id = pp.provider_id)
                ) AS booking_count
         FROM public.user_accounts u
         LEFT JOIN public.agency_profiles ap ON ap.user_id = u.user_id
         LEFT JOIN public.provider_profiles pp ON pp.user_id = u.user_id
         LEFT JOIN public.provider_profile_versions pv
           ON pv.provider_id = pp.provider_id
          AND pv.version_no = COALESCE(pp.published_version_no, pp.current_version_no, 1)
         WHERE u.email ~* '^(.*-tester|t-.*-agency|t-.*-hdt)@example\\.invalid$'
            OR LTRIM(u.full_name) LIKE '[T-%'
            OR LTRIM(u.full_name) LIKE '[Tester]%'
            OR LTRIM(COALESCE(ap.company_name, '')) LIKE '[T-%'
            OR LTRIM(COALESCE(ap.company_name, '')) LIKE '[Tester]%'
            OR LTRIM(COALESCE(pv.business_name, '')) LIKE '[T-%'
            OR LTRIM(COALESCE(pv.business_name, '')) LIKE '[Tester]%'`,
      )
      return rows
    },
    async fetchUndoTargets(userIds) {
      if (!userIds.length) return new Map()
      const { rows } = await client.query(
        `SELECT user_id, email, password_hash, must_change_password, password_changed_at, account_status, updated_at
         FROM public.user_accounts
         WHERE user_id = ANY($1::uuid[])`,
        [userIds],
      )
      return new Map(rows.map(r => [r.user_id, r]))
    },
    async updateUserAccount(userId, changes) {
      const entries = Object.entries(changes)
      const { rowCount } = await client.query(
        `UPDATE public.user_accounts SET ${entries.map(([key], i) => `${quote(key)}=$${i + 1}`).join(',')} WHERE user_id = $${entries.length + 1}`,
        [...entries.map(([, v]) => sqlValue(v)), userId],
      )
      return rowCount
    },
    async revokeUserSessions(userId, now) {
      await client.query(
        `UPDATE public.sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL`,
        [now, userId],
      )
    },
    async insertStatusHistory(row) {
      const entries = Object.entries(row)
      await client.query(
        `INSERT INTO public.account_status_history (${entries.map(([k]) => quote(k)).join(',')}) VALUES (${entries.map((_, i) => `$${i + 1}`).join(',')})`,
        entries.map(([, v]) => sqlValue(v)),
      )
    },
    async insertAuditLog(row) {
      const entries = Object.entries(row)
      await client.query(
        `INSERT INTO public.audit_logs (${entries.map(([k]) => quote(k)).join(',')}) VALUES (${entries.map((_, i) => `$${i + 1}`).join(',')})`,
        entries.map(([, v]) => sqlValue(v)),
      )
    },
    async transaction(work) {
      await client.query('BEGIN')
      try {
        const value = await work()
        await client.query('COMMIT')
        return value
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
    },
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const { projectRef } = rolePreflight(process.env, options)
  const client = connection('application')
  console.log(`[role-accounts] target database: ${client.host}/${client.database}, project ref: ${projectRef}`)
  await client.connect()
  const deps = {
    hash: plain => bcrypt.hash(plain, PRODUCTION_BCRYPT_COST),
    now: () => new Date(),
    log: console,
  }
  try {
    const port = postgresPort(client)
    if (options.undo) {
      const doc = JSON.parse(readFileSync(resolve(options.undo), 'utf8'))
      const res = await runUndo(port, doc, deps, { apply: options.apply, projectRef })
      console.log(JSON.stringify(res))
      return
    }
    if (options.disableTesters) {
      const res = await runDisableTesters(port, deps, { apply: options.apply, projectRef, outDir: options.outDir })
      if (!options.apply) {
        console.log(`[role-accounts] dry-run (--disable-testers): ${res.toDisable.length} to disable, ${res.alreadyDisabled.length} already disabled.`)
        for (const t of res.toDisable) {
          console.log(`  - ${t.email} (${t.role_code}, status=${t.account_status}, bookings=${t.bookingCount})`)
        }
      } else {
        console.log(`[role-accounts] disabled ${res.toDisable.length} tester(s). Undo file: ${join(res.outDir, 'undo.json')}`)
      }
      return
    }
    const res = await runProvision(port, deps, { apply: options.apply, projectRef, outDir: options.outDir })
    if (!options.apply) {
      console.log(`[role-accounts] dry-run: ${res.toProvision.length} to provision, ${res.skipped.length} skipped, ${res.excludedTesters.length} testers excluded.`)
      for (const item of res.toProvision) {
        console.log(`  - [${item.role}] ${item.organization}: ${item.fromEmail} -> ${item.toEmail}`)
      }
    } else {
      console.log(`[role-accounts] provisioned ${res.toProvision.length} account(s), skipped ${res.skipped.length}. Files written to ${res.outDir}`)
      console.log('[role-accounts] Security note: delete accounts.csv after controlled handover.')
    }
  } finally {
    await client.end().catch(() => undefined)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error?.code ? safeDatabaseError(error) : `[role-accounts] ${error?.message ?? error}`)
    process.exitCode = 1
  })
}
