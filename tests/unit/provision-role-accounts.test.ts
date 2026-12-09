import { afterEach, describe, expect, it, vi } from 'vitest'
import bcrypt from 'bcryptjs'
import { withApplicationStore, type ApplicationStore } from '@/lib/db/application-store'
import { authenticateAccount, workspacePath } from '@/lib/auth/product-session'
import {
  PRODUCTION_BCRYPT_COST,
  baseSlugForRole,
  generateRolePassword,
  isAlreadyProvisioned,
  isTesterAccount,
  planDisableTesters,
  resolveUniqueGmail,
  restrictWindowsAcl,
  rolePreflight,
  runDisableTesters,
  runProvision,
  runUndo,
  slugifyVietnamese,
} from '../../scripts/db/provision-role-accounts.mjs'
import { DEV_PROJECT_REF, PROD_PROJECT_REF, RETIRED_PROJECT_REFS } from '../../scripts/db/project-refs.mjs'

type TableMap = Record<string, Record<string, unknown>[]>

function createFakeTables(): TableMap {
  return {
    villages: [
      { village_id: 'v-bat-trang', name: 'Bát Tràng', is_active: 'true' },
    ],
    user_accounts: [
      {
        user_id: 'u-hdt-1',
        email: 'hdt-old@example.invalid',
        password_hash: 'seedhash-hdt',
        role_code: 'ADMIN',
        admin_type: 'HDT',
        account_status: 'Active',
        full_name: 'Sở Du lịch Hà Nội',
        must_change_password: 'true',
        password_changed_at: '',
        created_at: '2026-11-01T00:00:00.000Z',
        updated_at: '2026-11-01T00:00:00.000Z',
      },
      {
        user_id: 'u-ubnd-1',
        email: 'ubnd-old@example.invalid',
        password_hash: 'seedhash-ubnd',
        role_code: 'ADMIN',
        admin_type: 'UBND',
        account_status: 'Active',
        full_name: 'UBND Bát Tràng',
        must_change_password: 'false',
        password_changed_at: '',
        created_at: '2026-11-02T00:00:00.000Z',
        updated_at: '2026-11-02T00:00:00.000Z',
      },
      {
        user_id: 'u-prov-1',
        email: 'prov-old@example.invalid',
        password_hash: 'seedhash-prov',
        role_code: 'Local_Provider',
        admin_type: '',
        account_status: 'Active',
        full_name: 'Chủ xưởng Hà Vân',
        must_change_password: 'true',
        password_changed_at: '',
        created_at: '2026-11-03T00:00:00.000Z',
        updated_at: '2026-11-03T00:00:00.000Z',
      },
      {
        user_id: 'u-agency-1',
        email: 'agency-old@example.invalid',
        password_hash: 'seedhash-agency',
        role_code: 'Tour_Agency',
        admin_type: '',
        account_status: 'Approved',
        full_name: 'Đại diện ABC',
        must_change_password: 'false',
        password_changed_at: '',
        created_at: '2026-11-04T00:00:00.000Z',
        updated_at: '2026-11-04T00:00:00.000Z',
      },
      {
        user_id: 'u-agency-2',
        email: 'agency2-old@example.invalid',
        password_hash: 'seedhash-agency2',
        role_code: 'Tour_Agency',
        admin_type: '',
        account_status: 'Approved',
        full_name: 'Đại diện ABC 2',
        must_change_password: 'false',
        password_changed_at: '',
        created_at: '2026-11-05T00:00:00.000Z',
        updated_at: '2026-11-05T00:00:00.000Z',
      },
      // Tester accounts matching exact handover patterns
      {
        user_id: 'u-test-1',
        email: 'agency-tester@example.invalid',
        password_hash: 'real-hash',
        role_code: 'Tour_Agency',
        admin_type: '',
        account_status: 'Approved',
        full_name: '[Tester] Người dùng',
        must_change_password: 'false',
        password_changed_at: '',
        created_at: '2026-11-06T00:00:00.000Z',
        updated_at: '2026-11-06T00:00:00.000Z',
      },
      {
        user_id: 'u-test-2',
        email: 't-thu-agency@example.invalid',
        password_hash: 'real-hash',
        role_code: 'Tour_Agency',
        admin_type: '',
        account_status: 'Approved',
        full_name: '[T-Thu] Người thử nghiệm',
        must_change_password: 'false',
        password_changed_at: '',
        created_at: '2026-11-07T00:00:00.000Z',
        updated_at: '2026-11-07T00:00:00.000Z',
      },
      {
        user_id: 'u-test-3',
        email: 't-linh-hdt@example.invalid',
        password_hash: 'real-hash',
        role_code: 'ADMIN',
        admin_type: 'HDT',
        account_status: 'Active',
        full_name: '[T-Linh] HDT thử nghiệm',
        must_change_password: 'false',
        password_changed_at: '',
        created_at: '2026-11-08T00:00:00.000Z',
        updated_at: '2026-11-08T00:00:00.000Z',
      },
      {
        user_id: 'u-test-4',
        email: 'custom-email@example.invalid',
        password_hash: 'real-hash',
        role_code: 'Tour_Agency',
        admin_type: '',
        account_status: 'Approved',
        full_name: 'Khách ngoài',
        must_change_password: 'false',
        password_changed_at: '',
        created_at: '2026-11-09T00:00:00.000Z',
        updated_at: '2026-11-09T00:00:00.000Z',
      },
    ],
    ubnd_village_assignments: [
      { ubnd_user_id: 'u-ubnd-1', village_id: 'v-bat-trang' },
    ],
    provider_profiles: [
      { provider_id: 'p-1', user_id: 'u-prov-1', village_id: 'v-bat-trang', current_version_no: '1', published_version_no: '1' },
    ],
    provider_profile_versions: [
      { provider_id: 'p-1', version_no: '1', business_name: 'Xưởng Hà Vân' },
    ],
    agency_profiles: [
      { agency_id: 'a-1', user_id: 'u-agency-1', company_name: 'Công ty ABC' },
      { agency_id: 'a-2', user_id: 'u-agency-2', company_name: 'Công ty ABC' },
      { agency_id: 'a-test-1', user_id: 'u-test-1', company_name: '[Tester] Công ty du lịch' },
      { agency_id: 'a-test-2', user_id: 'u-test-2', company_name: '[T-Thu] Công ty du lịch' },
      { agency_id: 'a-test-4', user_id: 'u-test-4', company_name: '[T-Khach] Công ty' },
    ],
    sessions: [
      { session_id: 's-1', user_id: 'u-hdt-1', role_context: 'ADMIN', token_hash: 'h1', expires_at: '2099-01-01T00:00:00.000Z', revoked_at: null },
      { session_id: 's-test-1', user_id: 'u-test-1', role_context: 'Tour_Agency', token_hash: 'h2', expires_at: '2099-01-01T00:00:00.000Z', revoked_at: null },
    ],
    bookings: [
      { booking_id: 'b-1', agency_id: 'a-test-1', provider_id: 'p-1', status: 'Confirmed' },
      { booking_id: 'b-2', agency_id: 'a-test-2', provider_id: 'p-1', status: 'Pending' },
      { booking_id: 'b-3', agency_id: 'a-1', provider_id: 'p-1', status: 'Confirmed' },
    ],
    role_permissions: [
      { role_code: 'ADMIN', admin_type: 'HDT', permission_code: 'manage_users' },
      { role_code: 'ADMIN', admin_type: 'UBND', permission_code: 'manage_users' },
    ],
    account_status_history: [],
    audit_logs: [],
  }
}

function createFakePort(tables: TableMap) {
  return {
    async fetchAllUsedEmails() {
      return (tables.user_accounts ?? []).map(u => String(u.email ?? '').trim().toLowerCase()).filter(Boolean)
    },
    async fetchProvisionCandidates() {
      return (tables.user_accounts ?? [])
        .filter(u =>
          (u.role_code === 'ADMIN' && ['HDT', 'UBND'].includes(String(u.admin_type)) && u.account_status === 'Active')
          || (u.role_code === 'Local_Provider' && u.account_status === 'Active')
          || (u.role_code === 'Tour_Agency' && u.account_status === 'Approved'),
        )
        .map(u => ({
          user_id: u.user_id,
          email: u.email,
          role_code: u.role_code,
          admin_type: u.admin_type,
          account_status: u.account_status,
          full_name: u.full_name,
          must_change_password: u.must_change_password,
          created_at: u.created_at,
          updated_at: u.updated_at,
          has_real_password: Boolean(u.password_hash) && !String(u.password_hash).includes('seedhash'),
        }))
    },
    async fetchRoleContext() {
      return {
        villages: (tables.villages ?? []).map(v => ({ village_id: v.village_id, name: v.name })),
        ubnd_village_assignments: (tables.ubnd_village_assignments ?? []).map(a => ({ ubnd_user_id: a.ubnd_user_id, village_id: a.village_id })),
        provider_profiles: (tables.provider_profiles ?? []).map(p => ({
          provider_id: p.provider_id, user_id: p.user_id, current_version_no: p.current_version_no, published_version_no: p.published_version_no,
        })),
        provider_profile_versions: (tables.provider_profile_versions ?? []).map(v => ({
          provider_id: v.provider_id, version_no: v.version_no, business_name: v.business_name,
        })),
        agency_profiles: (tables.agency_profiles ?? []).map(a => ({
          agency_id: a.agency_id, user_id: a.user_id, company_name: a.company_name,
        })),
      }
    },
    async fetchPreviousCredentials(userIds: string[]) {
      const idSet = new Set(userIds)
      const map = new Map<string, Record<string, unknown>>()
      for (const u of tables.user_accounts ?? []) {
        if (idSet.has(String(u.user_id))) map.set(String(u.user_id), { ...u })
      }
      return map
    },
    async fetchTesterCandidates() {
      const agencyByUser = new Map((tables.agency_profiles ?? []).map(a => [a.user_id, a]))
      const providerByUser = new Map((tables.provider_profiles ?? []).map(p => [p.user_id, p]))
      const versionByKey = new Map((tables.provider_profile_versions ?? []).map(v => [`${v.provider_id}:${v.version_no}`, v]))
      const rows = []
      for (const u of tables.user_accounts ?? []) {
        const ap = agencyByUser.get(u.user_id)
        const pp = providerByUser.get(u.user_id)
        const pv = pp ? versionByKey.get(`${pp.provider_id}:${pp.published_version_no || pp.current_version_no || '1'}`) : undefined
        const orgName = String(ap?.company_name || pv?.business_name || '')
        if (!isTesterAccount(u, orgName)) continue
        const bookingCount = (tables.bookings ?? []).filter(b =>
          (ap && b.agency_id === ap.agency_id) || (pp && b.provider_id === pp.provider_id),
        ).length
        rows.push({
          user_id: u.user_id,
          email: u.email,
          full_name: u.full_name,
          role_code: u.role_code,
          account_status: u.account_status,
          created_at: u.created_at,
          updated_at: u.updated_at,
          org_name: orgName,
          booking_count: bookingCount,
        })
      }
      return rows
    },
    async fetchUndoTargets(userIds: string[]) {
      const idSet = new Set(userIds)
      const map = new Map<string, Record<string, unknown>>()
      for (const u of tables.user_accounts ?? []) {
        if (idSet.has(String(u.user_id))) map.set(String(u.user_id), { ...u })
      }
      return map
    },
    async updateUserAccount(userId: string, changes: Record<string, unknown>) {
      const row = (tables.user_accounts ?? []).find(u => u.user_id === userId)
      if (!row) return 0
      Object.assign(row, changes)
      return 1
    },
    async revokeUserSessions(userId: string, now: string) {
      for (const s of tables.sessions ?? []) {
        if (s.user_id === userId && !s.revoked_at) s.revoked_at = now
      }
    },
    async insertStatusHistory(row: Record<string, unknown>) {
      ;(tables.account_status_history ??= []).push({ ...row })
    },
    async insertAuditLog(row: Record<string, unknown>) {
      ;(tables.audit_logs ??= []).push({ ...row })
    },
    async transaction<T>(work: () => Promise<T>) {
      // Simulate real PostgreSQL transaction rollback on error
      const snapshot = structuredClone(tables)
      try {
        return await work()
      } catch (error) {
        for (const key of Object.keys(tables)) delete tables[key]
        Object.assign(tables, snapshot)
        throw error
      }
    },
  }
}

function createFakeAppStore(tables: TableMap): ApplicationStore {
  const asStringRow = (row: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v === null || v === undefined ? '' : String(v)]))
  return {
    all: async name => (tables[name] ?? []).map(asStringRow),
    find: async (name, predicate) => (tables[name] ?? []).map(asStringRow).find(predicate),
    snapshot: async names => Object.fromEntries(names.map(n => [n, (tables[n] ?? []).map(asStringRow)])),
    insert: async (name, row) => {
      ;(tables[name] ??= []).push({ ...row })
      return row
    },
    update: async (name, predicate, changes) => {
      const list = tables[name] ?? []
      const idx = list.findIndex(r => predicate(asStringRow(r)))
      if (idx === -1) return undefined
      Object.assign(list[idx], changes)
      return asStringRow(list[idx])
    },
    remove: async () => 0,
    applyBatch: async () => [],
    transaction: async (_names, work) => work(Object.fromEntries(Object.keys(tables).map(k => [k, tables[k].map(asStringRow)]))),
    atomic: async (_names, work) => work(),
  }
}

const fastHash = (plain: string) => bcrypt.hash(plain, 4)

describe('db:provision-role-accounts (mocked, no DB)', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('normalizes Vietnamese slugs and maps each role to the expected <slug>@gmail.com format', () => {
    expect(slugifyVietnamese('Xưởng Hà Vân — Bát Tràng (Đông)')).toBe('xuong-ha-van-bat-trang-dong')
    expect(baseSlugForRole('HDT', 'Sở Du lịch Hà Nội')).toBe('so-du-lich')
    expect(baseSlugForRole('UBND', 'Bát Tràng')).toBe('ubnd-bat-trang')
    expect(baseSlugForRole('Local_Provider', 'Xưởng Hà Vân')).toBe('xuong-ha-van')
    expect(baseSlugForRole('Tour_Agency', 'Công ty ABC')).toBe('congty-abc')

    const used = new Set<string>()
    expect(resolveUniqueGmail('congty-abc', used)).toBe('congty-abc@gmail.com')
    expect(resolveUniqueGmail('congty-abc', used)).toBe('congty-abc-2@gmail.com')
    expect(resolveUniqueGmail('congty-abc', used)).toBe('congty-abc-3@gmail.com')
  })

  it('uses bcrypt cost 12 by default and generates 14-char compliant passwords', () => {
    expect(PRODUCTION_BCRYPT_COST).toBe(12)
    const pw = generateRolePassword()
    expect(pw).toHaveLength(14)
  })

  it('does NOT skip an unprovisioned account using a real @gmail.com address that does not match its role slug', async () => {
    const tables = createFakeTables()
    // Simulate an agency with a personal/real gmail.com address and a real hash
    tables.user_accounts[3].email = 'real.owner.travel@gmail.com'
    tables.user_accounts[3].password_hash = '$2b$12$realexistinghashvalue'
    tables.user_accounts[3].must_change_password = 'false'

    expect(isAlreadyProvisioned(tables.user_accounts[3], 'Tour_Agency', 'Công ty ABC')).toBe(false)
    expect(isAlreadyProvisioned({ email: 'congty-abc@gmail.com', password_hash: '$2b$12$real', must_change_password: false }, 'Tour_Agency', 'Công ty ABC')).toBe(true)
    expect(isAlreadyProvisioned({ email: 'congty-abc-2@gmail.com', password_hash: '$2b$12$real', must_change_password: false }, 'Tour_Agency', 'Công ty ABC')).toBe(true)

    const port = createFakePort(tables)
    const res = await runProvision(port, { hash: fastHash, now: () => new Date('2026-12-08T10:00:00.000Z'), log: { info: vi.fn(), warn: vi.fn() } }, { apply: false })
    const agencyItem = res.toProvision.find(i => i.user_id === 'u-agency-1')
    expect(agencyItem).toBeDefined()
    expect(agencyItem!.toEmail).toBe('congty-abc@gmail.com')
  })

  it('dry-run performs no writes and writes no output files', async () => {
    const tables = createFakeTables()
    const port = createFakePort(tables)
    const writeFile = vi.fn()
    const log = { info: vi.fn(), warn: vi.fn() }

    const res = await runProvision(port, { hash: fastHash, now: () => new Date('2026-12-08T10:00:00.000Z'), log, writeFile }, { apply: false })
    expect(res.applied).toBe(false)
    expect(res.toProvision.map(i => i.toEmail)).toEqual([
      'so-du-lich@gmail.com',
      'ubnd-bat-trang@gmail.com',
      'xuong-ha-van@gmail.com',
      'congty-abc@gmail.com',
      'congty-abc-2@gmail.com',
    ])
    expect(res.excludedTesters).toHaveLength(4)
    expect(tables.user_accounts.find(u => u.user_id === 'u-hdt-1')!.email).toBe('hdt-old@example.invalid')
    expect(tables.sessions[0].revoked_at).toBeNull()
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('rolls back all database changes if writing accounts.csv or undo.json fails', async () => {
    const tables = createFakeTables()
    const port = createFakePort(tables)
    const log = { info: vi.fn(), warn: vi.fn() }

    await expect(runProvision(port, {
      hash: fastHash,
      now: () => new Date('2026-12-08T10:00:00.000Z'),
      log,
      writeFile: () => { throw new Error('EACCES: disk write denied') },
    }, { apply: true, projectRef: DEV_PROJECT_REF })).rejects.toThrow(/EACCES/)

    // DB must remain completely unchanged after rollback
    expect(tables.user_accounts.find(u => u.user_id === 'u-hdt-1')!.email).toBe('hdt-old@example.invalid')
    expect(tables.user_accounts.find(u => u.user_id === 'u-hdt-1')!.must_change_password).toBe('true')
    expect(tables.sessions[0].revoked_at).toBeNull()

    await expect(runDisableTesters(port, {
      now: () => new Date('2026-12-08T10:00:00.000Z'),
      log,
      writeFile: () => { throw new Error('ENOSPC: no space left on device') },
    }, { apply: true, projectRef: DEV_PROJECT_REF })).rejects.toThrow(/ENOSPC/)

    expect(tables.user_accounts.find(u => u.user_id === 'u-test-1')!.account_status).toBe('Approved')
    expect(tables.account_status_history).toHaveLength(0)
    expect(tables.audit_logs).toHaveLength(0)
  })

  it('apply updates DB, revokes sessions, writes accounts.csv + undo.json, never logs passwords, and allows gmail login without email verification', async () => {
    const tables = createFakeTables()
    const port = createFakePort(tables)
    const written: Record<string, string> = {}
    const log = { info: vi.fn(), warn: vi.fn() }

    const res = await runProvision(port, {
      hash: fastHash,
      now: () => new Date('2026-12-08T10:00:00.000Z'),
      log,
      writeFile: (path: string, content: string) => { written[path] = content },
    }, { apply: true, projectRef: DEV_PROJECT_REF, outDir: '.demo-data/role-accounts/test-run' })

    expect(res.applied).toBe(true)
    expect(res.csvRows).toHaveLength(5)
    expect(Object.keys(written)).toEqual([
      expect.stringMatching(/accounts\.csv$/),
      expect.stringMatching(/undo\.json$/),
    ])
    const csv = Object.entries(written).find(([k]) => k.endsWith('accounts.csv'))![1]
    expect(csv).toContain('HDT,Sở Du lịch,so-du-lich@gmail.com,')
    expect(csv).toContain('Tour_Agency,Công ty ABC,congty-abc@gmail.com,')
    expect(csv).toContain('Tour_Agency,Công ty ABC,congty-abc-2@gmail.com,')

    const logged = log.info.mock.calls.flat().join('\n')
    for (const row of res.csvRows) {
      expect(logged).not.toContain(row.password)
    }
    expect(logged).not.toContain('$2b$')
    expect(logged).not.toContain('$2a$')

    expect(tables.sessions[0].revoked_at).toBe('2026-12-08T10:00:00.000Z')
    expect(tables.user_accounts.find(u => u.user_id === 'u-hdt-1')!.must_change_password).toBe(false)

    vi.stubEnv('NODE_ENV', 'production')
    const store = createFakeAppStore(tables)
    const hdtRow = res.csvRows.find(r => r.email === 'so-du-lich@gmail.com')!
    const loginResult = await withApplicationStore(store, async () => {
      const auth = await authenticateAccount(hdtRow.email, hdtRow.password)
      return auth.ok ? { ok: true, path: await workspacePath(auth.identity) } : auth
    })
    expect(loginResult).toEqual({ ok: true, path: '/admin' })

    const rerun = await runProvision(port, {
      hash: fastHash,
      now: () => new Date('2026-12-08T11:00:00.000Z'),
      log,
      writeFiles: false,
    }, { apply: true, projectRef: DEV_PROJECT_REF })
    expect(rerun.toProvision).toHaveLength(0)
    expect(rerun.skipped).toHaveLength(5)
    expect(tables.user_accounts.find(u => u.user_id === 'u-hdt-1')!.email).toBe('so-du-lich@gmail.com')

    const undoRes = await runUndo(port, res.undoDoc, { log }, { apply: true, projectRef: DEV_PROJECT_REF })
    expect(undoRes).toEqual({ applied: true, restored: 5, conflicts: [] })
    expect(tables.user_accounts.find(u => u.user_id === 'u-hdt-1')!.email).toBe('hdt-old@example.invalid')
    expect(tables.user_accounts.find(u => u.user_id === 'u-hdt-1')!.must_change_password).toBe(true)
  })

  it('aborts --undo when current DB state differs from the applied snapshot (conflict protection)', async () => {
    const tables = createFakeTables()
    const port = createFakePort(tables)
    const log = { info: vi.fn(), warn: vi.fn() }

    const res = await runProvision(port, {
      hash: fastHash,
      now: () => new Date('2026-12-08T10:00:00.000Z'),
      log,
      writeFiles: false,
    }, { apply: true, projectRef: DEV_PROJECT_REF })

    // Simulate someone changing password or email after provisioning
    await port.updateUserAccount('u-hdt-1', {
      password_hash: '$2b$12$userChangedPasswordAfterProvisioning',
      updated_at: '2026-12-08T12:00:00.000Z',
    })

    await expect(runUndo(port, res.undoDoc, { log }, { apply: true, projectRef: DEV_PROJECT_REF }))
      .rejects.toThrow(/conflict\(s\) detected/i)

    // Ensure no other accounts were rolled back either
    expect(tables.user_accounts.find(u => u.user_id === 'u-ubnd-1')!.email).toBe('ubnd-bat-trang@gmail.com')
  })

  it('disable-testers matches only exact handover patterns, counts bookings in dry-run, and never deletes bookings', async () => {
    const tables = createFakeTables()
    const port = createFakePort(tables)
    const log = { info: vi.fn(), warn: vi.fn() }

    expect(isTesterAccount({ email: 'normal@example.invalid', full_name: 'Normal User' }, 'Normal Co')).toBe(false)
    expect(isTesterAccount({ email: 'x-tester@example.invalid', full_name: 'X' }, '')).toBe(true)

    const dry = await planDisableTesters(port)
    expect(dry.map(d => [d.email, d.bookingCount])).toEqual([
      ['t-linh-hdt@example.invalid', 0],
      ['agency-tester@example.invalid', 1],
      ['t-thu-agency@example.invalid', 1],
      ['custom-email@example.invalid', 0],
    ])

    const bookingsBefore = tables.bookings.length
    const res = await runDisableTesters(port, {
      now: () => new Date('2026-12-08T10:00:00.000Z'),
      log,
      writeFiles: false,
    }, { apply: true, projectRef: DEV_PROJECT_REF })

    expect(res.toDisable).toHaveLength(4)
    expect(tables.bookings).toHaveLength(bookingsBefore)
    expect(tables.user_accounts.find(u => u.user_id === 'u-test-1')!.account_status).toBe('Disabled')
    expect(tables.user_accounts.find(u => u.user_id === 'u-agency-1')!.account_status).toBe('Approved')
    expect(tables.sessions.find(s => s.user_id === 'u-test-1')!.revoked_at).toBe('2026-12-08T10:00:00.000Z')
  })

  it('applies Windows NTFS ACLs via icacls for directory and output files', () => {
    const exec = vi.fn()
    restrictWindowsAcl('C:\\tmp\\accounts.csv', false, {
      env: { USERNAME: 'truc_linh', USERDOMAIN: 'DESKTOP' },
      exec,
    })
    restrictWindowsAcl('C:\\tmp', true, {
      env: { USERNAME: 'truc_linh', USERDOMAIN: 'DESKTOP' },
      exec,
    })
    expect(exec).toHaveBeenNthCalledWith(1, 'icacls', ['C:\\tmp\\accounts.csv', '/inheritance:r', '/grant:r', 'DESKTOP\\truc_linh:F'], { stdio: 'ignore' })
    expect(exec).toHaveBeenNthCalledWith(2, 'icacls', ['C:\\tmp', '/inheritance:r', '/grant:r', 'DESKTOP\\truc_linh:(OI)(CI)F'], { stdio: 'ignore' })
  })

  it('enforces DEV/PROD/retired project ref guards in rolePreflight', () => {
    expect(() => rolePreflight({ DATABASE_APP_URL: `postgresql://hab_app.${RETIRED_PROJECT_REFS[0]}:pw@aws.pooler.supabase.com:5432/postgres` }))
      .toThrow(/retired/i)
    expect(() => rolePreflight({ DATABASE_APP_URL: `postgresql://hab_app.${PROD_PROJECT_REF}:pw@aws.pooler.supabase.com:5432/postgres` }))
      .toThrow(/--target-prod/)
    expect(rolePreflight({
      DATABASE_APP_URL: `postgresql://hab_app.${PROD_PROJECT_REF}:pw@aws.pooler.supabase.com:5432/postgres`,
      CONFIRM_PROJECT_REF: PROD_PROJECT_REF,
    }, { targetProd: true })).toEqual({ projectRef: PROD_PROJECT_REF })
    expect(rolePreflight({ DATABASE_APP_URL: `postgresql://hab_app.${DEV_PROJECT_REF}:pw@aws.pooler.supabase.com:5432/postgres` }))
      .toEqual({ projectRef: DEV_PROJECT_REF })
  })
})
