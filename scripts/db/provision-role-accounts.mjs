// Provision role accounts (<slug>@gmail.com) and disable tester accounts for Hanoi Artisan Bridge.
//
// Usage:
//   node scripts/db/provision-role-accounts.mjs [--dry-run] [--apply] [--target-prod] [--out-dir <dir>]
//   node scripts/db/provision-role-accounts.mjs --disable-testers [--dry-run] [--apply] [--target-prod] [--out-dir <dir>]
//   node scripts/db/provision-role-accounts.mjs --undo <file> [--dry-run] [--apply] [--target-prod]
//
// Safety:
// - Dry-run is default and performs no writes. --apply is required to commit database changes and write output files.
// - Never sends any email, never configures SMTP, never prints passwords or password hashes to terminal/logs.
// - Connects with DATABASE_APP_URL (restricted hab_app role) and enforces project ref & retired ref guards.
// - On --undo, only user_accounts fields changed by this script are restored; revoked sessions cannot be restored.
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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

const GMAIL_IDENTIFIER = /^[a-z0-9]+(?:-[a-z0-9]+)*@gmail\.com$/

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

export function isAlreadyProvisioned(account) {
  const email = String(account?.email ?? '').trim().toLowerCase()
  const hash = String(account?.password_hash ?? '')
  const mustChange = String(account?.must_change_password ?? 'false') === 'true'
  return GMAIL_IDENTIFIER.test(email) && Boolean(hash) && !hash.includes('seedhash') && !mustChange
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

function buildContextMaps(tables) {
  const villagesById = new Map((tables.villages ?? []).map(v => [v.village_id, v]))
  const ubndByUserId = new Map((tables.ubnd_village_assignments ?? []).map(a => [a.ubnd_user_id, a]))
  const providerByUserId = new Map((tables.provider_profiles ?? []).map(p => [p.user_id, p]))
  const agencyByUserId = new Map((tables.agency_profiles ?? []).map(a => [a.user_id, a]))
  const versionByKey = new Map(
    (tables.provider_profile_versions ?? []).map(v => [`${v.provider_id}:${v.version_no}`, v]),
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
  const [user_accounts, villages, ubnd_village_assignments, provider_profiles, provider_profile_versions, agency_profiles] =
    await Promise.all([
      port.findAll('user_accounts', {}),
      port.findAll('villages', {}),
      port.findAll('ubnd_village_assignments', {}),
      port.findAll('provider_profiles', {}),
      port.findAll('provider_profile_versions', {}),
      port.findAll('agency_profiles', {}),
    ])
  const maps = buildContextMaps({
    villages, ubnd_village_assignments, provider_profiles, provider_profile_versions, agency_profiles,
  })
  const usedEmails = new Set(user_accounts.map(u => String(u.email ?? '').trim().toLowerCase()).filter(Boolean))
  const items = []

  for (const account of deterministicSort(user_accounts)) {
    const testerOrg = orgNameForTesterCheck(account, maps)
    if (isTesterAccount(account, testerOrg)) {
      items.push({ action: 'excluded_tester', user_id: account.user_id, currentEmail: account.email, role: account.role_code })
      continue
    }
    const eligible = resolveEligibleRole(account, maps)
    if (!eligible) continue

    if (isAlreadyProvisioned(account)) {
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
      previous: {
        email: account.email,
        password_hash: account.password_hash,
        must_change_password: account.must_change_password,
        password_changed_at: account.password_changed_at ?? null,
        account_status: account.account_status,
        updated_at: account.updated_at,
      },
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
  const csvRows = []
  const undoAccounts = []

  await port.transaction(async () => {
    for (const item of toProvision) {
      const password = (deps.generatePassword ?? generateRolePassword)()
      const hash = await deps.hash(password)
      await port.update('user_accounts', { user_id: item.user_id }, {
        email: item.toEmail,
        password_hash: hash,
        must_change_password: false,
        password_changed_at: now,
        updated_at: now,
      })
      await port.update('sessions', { user_id: item.user_id, revoked_at: null }, { revoked_at: now })
      csvRows.push({
        role: item.role,
        organization: item.organization,
        email: item.toEmail,
        password,
      })
      undoAccounts.push({
        user_id: item.user_id,
        previous: item.previous,
        applied: {
          email: item.toEmail,
          must_change_password: false,
          password_changed_at: now,
          updated_at: now,
        },
      })
      deps.log.info(`[role-accounts] provisioned ${item.user_id} (${item.role}) -> ${item.toEmail}`)
    }
  })

  const undoDoc = {
    kind: 'hab-role-accounts-undo',
    version: 1,
    mode: 'provision',
    projectRef,
    createdAt: now,
    note: 'Revoked sessions are not restorable by --undo.',
    accounts: undoAccounts,
  }

  const targetDir = outDir ?? join(DEFAULT_OUT_BASE, now.replace(/[:.]/g, '-'))
  if (deps.writeFiles !== false) {
    const write = deps.writeFile ?? ((path, content) => {
      mkdirSync(targetDir, { recursive: true, mode: 0o700 })
      writeFileSync(path, content, { mode: 0o600 })
    })
    write(join(targetDir, 'accounts.csv'), formatAccountsCsv(csvRows))
    write(join(targetDir, 'undo.json'), JSON.stringify(undoDoc, null, 2) + '\n')
  }

  return { applied: true, toProvision, skipped, excludedTesters, csvRows, undoDoc, outDir: targetDir }
}

export async function planDisableTesters(port) {
  const [user_accounts, agency_profiles, provider_profiles, provider_profile_versions, bookings] = await Promise.all([
    port.findAll('user_accounts', {}),
    port.findAll('agency_profiles', {}),
    port.findAll('provider_profiles', {}),
    port.findAll('provider_profile_versions', {}),
    port.findAll('bookings', {}),
  ])
  const agencyByUserId = new Map(agency_profiles.map(a => [a.user_id, a]))
  const providerByUserId = new Map(provider_profiles.map(p => [p.user_id, p]))
  const versionByKey = new Map(provider_profile_versions.map(v => [`${v.provider_id}:${v.version_no}`, v]))

  const testers = []
  for (const account of deterministicSort(user_accounts)) {
    const agency = agencyByUserId.get(account.user_id)
    const provider = providerByUserId.get(account.user_id)
    const verNo = provider ? (provider.published_version_no || provider.current_version_no || '1') : ''
    const version = provider ? versionByKey.get(`${provider.provider_id}:${verNo}`) : undefined
    const orgName = agency?.company_name || version?.business_name || ''

    if (!isTesterAccount(account, orgName)) continue

    const bookingCount = bookings.filter(b =>
      (agency && b.agency_id === agency.agency_id) || (provider && b.provider_id === provider.provider_id),
    ).length

    testers.push({
      action: account.account_status === 'Disabled' ? 'already_disabled' : 'disable',
      user_id: account.user_id,
      email: account.email,
      full_name: account.full_name,
      role_code: account.role_code,
      account_status: account.account_status,
      bookingCount,
      previous: {
        email: account.email,
        password_hash: account.password_hash,
        must_change_password: account.must_change_password,
        password_changed_at: account.password_changed_at ?? null,
        account_status: account.account_status,
        updated_at: account.updated_at,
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
  const undoAccounts = []

  await port.transaction(async () => {
    for (const item of toDisable) {
      await port.update('user_accounts', { user_id: item.user_id }, {
        account_status: 'Disabled',
        updated_at: now,
      })
      await port.update('sessions', { user_id: item.user_id, revoked_at: null }, { revoked_at: now })
      await port.insert('account_status_history', {
        history_id: randomUUID(),
        user_id: item.user_id,
        from_status: item.account_status,
        to_status: 'Disabled',
        changed_by: null,
        changed_at: now,
        reason: 'Tester account disabled by db:provision-role-accounts --disable-testers',
      })
      await port.insert('audit_logs', {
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
          account_status: 'Disabled',
          updated_at: now,
        },
      })
      deps.log.info(`[role-accounts] disabled tester ${item.user_id} (${item.email}), bookings preserved: ${item.bookingCount}`)
    }
  })

  const undoDoc = {
    kind: 'hab-role-accounts-undo',
    version: 1,
    mode: 'disable-testers',
    projectRef,
    createdAt: now,
    note: 'Revoked sessions are not restorable by --undo.',
    accounts: undoAccounts,
  }

  const targetDir = outDir ?? join(DEFAULT_OUT_BASE, `disable-testers-${now.replace(/[:.]/g, '-')}`)
  if (deps.writeFiles !== false) {
    const write = deps.writeFile ?? ((path, content) => {
      mkdirSync(targetDir, { recursive: true, mode: 0o700 })
      writeFileSync(path, content, { mode: 0o600 })
    })
    write(join(targetDir, 'undo.json'), JSON.stringify(undoDoc, null, 2) + '\n')
  }

  return { applied: true, toDisable, alreadyDisabled, undoDoc, outDir: targetDir }
}

export async function runUndo(port, undoDoc, deps, { apply = false, projectRef = 'local' } = {}) {
  if (!undoDoc || undoDoc.kind !== 'hab-role-accounts-undo' || undoDoc.version !== 1 || !Array.isArray(undoDoc.accounts)) {
    throw new Error('Invalid role-accounts undo file. Nothing was changed.')
  }
  if (undoDoc.projectRef && projectRef && undoDoc.projectRef !== projectRef) {
    throw new Error(`Undo file belongs to project "${undoDoc.projectRef}", not "${projectRef}". Nothing was changed.`)
  }
  if (!apply) {
    return { applied: false, restorable: undoDoc.accounts.length }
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
            must_change_password: prev.must_change_password === true || String(prev.must_change_password) === 'true',
            password_changed_at: prev.password_changed_at || null,
            updated_at: prev.updated_at,
          }
      const count = await port.update('user_accounts', { user_id: entry.user_id }, changes)
      restored += count
    }
  })
  deps.log.info(`[role-accounts] undo restored ${restored} account(s). Note: previously revoked sessions cannot be restored.`)
  return { applied: true, restored }
}

const IDENTIFIER = /^[a-z][a-z0-9_]*$/
const quote = name => { if (!IDENTIFIER.test(name)) throw new Error('Invalid identifier'); return `"${name}"` }
const where = (criteria, start) => {
  const entries = Object.entries(criteria)
  if (!entries.length) return { sql: 'TRUE', values: [] }
  return {
    sql: entries.map(([key], index) => `${quote(key)} IS NOT DISTINCT FROM $${start + index}`).join(' AND '),
    values: entries.map(([, value]) => value),
  }
}
const sqlValue = value => value !== null && typeof value === 'object' ? JSON.stringify(value) : value

function postgresPort(client) {
  return {
    async findAll(table, criteria = {}) {
      const filter = where(criteria, 1)
      return (await client.query(`SELECT * FROM public.${quote(table)} WHERE ${filter.sql}`, filter.values)).rows
    },
    async findOne(table, criteria) {
      const filter = where(criteria, 1)
      return (await client.query(`SELECT * FROM public.${quote(table)} WHERE ${filter.sql} LIMIT 1`, filter.values)).rows[0]
    },
    async insert(table, row) {
      const entries = Object.entries(row)
      await client.query(
        `INSERT INTO public.${quote(table)} (${entries.map(([key]) => quote(key)).join(',')}) VALUES (${entries.map((_, index) => `$${index + 1}`).join(',')})`,
        entries.map(([, value]) => sqlValue(value)),
      )
    },
    async update(table, criteria, changes) {
      if (!Object.keys(criteria).length) throw new Error('Unscoped updates are forbidden')
      const entries = Object.entries(changes)
      const filter = where(criteria, entries.length + 1)
      return (await client.query(
        `UPDATE public.${quote(table)} SET ${entries.map(([key], index) => `${quote(key)}=$${index + 1}`).join(',')} WHERE ${filter.sql}`,
        [...entries.map(([, value]) => sqlValue(value)), ...filter.values],
      )).rowCount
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
