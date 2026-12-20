import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { LOCAL_PG_URL, localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'

// H26 (Khánh Linh 13/12): supabase/manual/h26_{rules,plan,survey,apply,restore}.sql + h26_backup.sh on a LOCAL throw-away
// PostgreSQL with the synthetic seed and planted leftovers of the H25 PROD survey:
//   1 "Dữ liệu mẫu:" prefix of cancellation_policy notes   2 public "[T-…]" tester experiences → archived_at (BR-019 kept)
//   4 "hab-demo-84 … simulated fixture" reasons / comments → neutral sentence   5a DEMO84-<n> → HKD-HN-<n>
//   5b demo84-* file names shown as text   5c "[DEMO]" registration names (current value when the rest is still a leftover)
// Run: HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_h26 npm run test:postgres:local -- h26-leftovers
const MANUAL = join(process.cwd(), 'supabase', 'manual')
const PSQL_DIR = process.env.HAB_PSQL_DIR ?? '/Applications/Postgres.app/Contents/Versions/17/bin'

const pgEnv = (extra: Record<string, string> = {}) => {
  const url = new URL(LOCAL_PG_URL!)
  return { ...process.env, PATH: `${PSQL_DIR}:${process.env.PATH}`, PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)), PGPASSWORD: '', HAB_H26_ANY_DB: '1', ...extra }
}
const psql = (file: string, vars: Record<string, string> = {}) =>
  spawnSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', ...Object.entries(vars).flatMap(([k, v]) => ['-v', `${k}=${v}`]), '-f', join(MANUAL, file)], { env: pgEnv(), encoding: 'utf8' })
const out = (r: { stdout: string; stderr: string }) => `${r.stdout}\n${r.stderr}`
const changedCount = (o: string) => Number(/rows_to_change\s*\n[-+\s]*\n\s*(\d+)/.exec(o)?.[1] ?? NaN)

const TABLES = ['experiences', 'account_status_history', 'agency_review_records', 'provider_verification_reviews', 'provider_profile_versions',
  'stored_files', 'registration_submission_versions', 'bookings', 'agency_profiles', 'user_accounts', 'chat_sessions', 'audit_logs']

describe.skipIf(!localPgEnabled())('H26 remaining leftovers: survey, apply, backup, restore', () => {
  let pg: LocalPg
  let dir: string
  const rows = async (sql: string, params: unknown[] = []) => (await pg.pool.query(sql, params)).rows
  const one = async (sql: string, params: unknown[] = []) => (await rows(sql, params))[0]
  const snapshot = async () => (await one(`SELECT md5(string_agg(t, '|' ORDER BY t)) AS h FROM (${TABLES.map(t => `SELECT '${t}:' || to_jsonb(x)::text AS t FROM ${t} x`).join(' UNION ALL ')}) s`)).h as string
  let original = ''
  const id: Record<string, string> = {}
  let expected = 0
  let brnVersions = 0

  beforeAll(async () => {
    pg = openLocalPg(4)
    await pg.reseed()
    // public experiences (catalog rule): T1 has no On hold / Booked booking, T2 is public and has one if the seed allows it
    const pub = await rows(`SELECT e.experience_id::text AS e,
        EXISTS (SELECT 1 FROM bookings b WHERE b.experience_id=e.experience_id AND b.status IN ('On hold','Booked')) AS busy FROM experiences e
      JOIN provider_profiles pp ON pp.provider_id=e.provider_id JOIN provider_profile_versions v ON v.provider_id=pp.provider_id AND v.version_no=pp.published_version_no
      JOIN villages vi ON vi.village_id=pp.village_id JOIN user_accounts u ON u.user_id=pp.user_id
      WHERE e.archived_at IS NULL AND pp.verification_status='Verified' AND v.version_status='Verified' AND vi.is_active AND u.account_status='Active'
      ORDER BY e.experience_id::text COLLATE "C"`)
    id.T1 = pub.find(r => !r.busy)!.e
    id.T2 = (pub.find(r => r.busy) ?? pub.find(r => r.e !== id.T1)!).e
    id.T2booked = String((await one(`SELECT count(*)::int AS n FROM bookings WHERE experience_id=$1 AND status IN ('On hold','Booked')`, [id.T2])).n)
    const others = await rows(`SELECT experience_id::text AS e FROM experiences WHERE experience_id <> ALL($1::uuid[]) ORDER BY 1`, [[id.T1, id.T2]])
    ;[id.E1, id.E2, id.E3] = others.map(r => r.e)
    // 1. notes
    await pg.pool.query(`UPDATE experiences SET cancellation_policy='{"rules":[{"threshold_hours":48,"fee_percentage":0}],"notes":"Dữ liệu mẫu: hủy trước 48 giờ hoàn 100%, sau đó phí 50%."}' WHERE experience_id=$1`, [id.E1])
    await pg.pool.query(`UPDATE experiences SET cancellation_policy='{"before_hours":24,"refund_percent":80,"notes":"Dữ liệu mẫu."}' WHERE experience_id=$1`, [id.E2])
    await pg.pool.query(`UPDATE experiences SET cancellation_policy='{"before_hours":24,"refund_percent":80,"notes":"Khách đan theo mẫu có sẵn."}' WHERE experience_id=$1`, [id.E3])
    id.B1 = (await one(`SELECT booking_id::text AS b FROM bookings ORDER BY booking_id::text COLLATE "C" LIMIT 1`)).b
    await pg.pool.query(`UPDATE bookings SET conditions_snapshot = jsonb_set(conditions_snapshot::jsonb, '{cancellation_policy,notes}', '"Dữ liệu mẫu: giữ"') WHERE booking_id=$1`, [id.B1])
    // 2. tester experiences: T1 public → hidden; T2 public with an On hold / Booked booking → kept, listed; T3 on a disabled workshop → counted
    await pg.pool.query(`UPDATE experiences SET name='[T-Hoang-20261108-215545] Gốm — fixture UI' WHERE experience_id=$1`, [id.T1])
    await pg.pool.query(`UPDATE experiences SET description='[T-Hoang-20261108-215546] Trải nghiệm giả lập chỉ để kiểm thử' WHERE experience_id=$1`, [id.T2])
    const hidden = await one(`SELECT e.experience_id::text AS e, u.user_id::text AS u FROM experiences e JOIN provider_profiles pp USING (provider_id)
      JOIN user_accounts u ON u.user_id=pp.user_id WHERE e.experience_id <> ALL($1::uuid[]) ORDER BY e.experience_id::text COLLATE "C" DESC LIMIT 1`, [[id.E1, id.E2, id.E3, id.T1, id.T2]])
    id.T3 = hidden.e
    await pg.pool.query(`UPDATE user_accounts SET account_status='Disabled' WHERE user_id=$1`, [hidden.u])
    await pg.pool.query(`UPDATE experiences SET name='[T-Hoang-20261108-215547] Thêu' WHERE experience_id=$1`, [id.T3])
    // 4. reasons / comments
    const ash = await rows(`SELECT history_id::text AS h FROM account_status_history ORDER BY history_id::text COLLATE "C" LIMIT 3`)
    ;[id.H1, id.H2, id.H3] = ash.map(r => r.h)
    await pg.pool.query(`UPDATE account_status_history SET to_status='Disabled', reason='hab-demo-84-20261108-v1: simulated fixture lock' WHERE history_id=$1`, [id.H1])
    await pg.pool.query(`UPDATE account_status_history SET to_status='Approved', reason='Synthetic test account created by db:set-test-passwords', changed_by=NULL WHERE history_id=$1`, [id.H2])
    id.H3reason = (await one(`SELECT reason FROM account_status_history WHERE history_id=$1`, [id.H3])).reason
    const arr = await rows(`SELECT review_id::text AS r FROM agency_review_records ORDER BY review_id::text COLLATE "C" LIMIT 2`)
    ;[id.A1, id.A2] = arr.map(r => r.r)
    await pg.pool.query(`UPDATE agency_review_records SET decision='Approve', comments='hab-demo-84-20261108-v1: simulated fixture approve' WHERE review_id=$1`, [id.A1])
    await pg.pool.query(`UPDATE agency_review_records SET decision='Request More Information', comments='hab-demo-84-20261108-v1: simulated fixture ask' WHERE review_id=$1`, [id.A2])
    id.V1 = (await one(`SELECT review_id::text AS r FROM provider_verification_reviews ORDER BY review_id::text COLLATE "C" LIMIT 1`)).r
    await pg.pool.query(`UPDATE provider_verification_reviews SET decision='Request Revision', revision_comments='hab-demo-84-20261108-v1: simulated fixture revision' WHERE review_id=$1`, [id.V1])
    // 5a. registration numbers: P2 → HKD-HN-00002; P3 clashes with a number already used; P4 has another DEMO format
    const provs = await rows(`SELECT DISTINCT provider_id::text AS p FROM provider_profile_versions ORDER BY 1 LIMIT 4`)
    ;[id.P1, id.P2, id.P3, id.P4] = provs.map(r => r.p)
    await pg.pool.query(`UPDATE provider_profile_versions SET business_registration_number='HKD-HN-00003' WHERE provider_id=$1`, [id.P1])
    await pg.pool.query(`UPDATE provider_profile_versions SET business_registration_number='DEMO84-00002' WHERE provider_id=$1`, [id.P2])
    await pg.pool.query(`UPDATE provider_profile_versions SET business_registration_number='DEMO84-00003' WHERE provider_id=$1`, [id.P3])
    await pg.pool.query(`UPDATE provider_profile_versions SET business_registration_number='DEMO-XYZ' WHERE provider_id=$1`, [id.P4])
    brnVersions = (await one(`SELECT count(*)::int AS n FROM provider_profile_versions WHERE provider_id=$1`, [id.P2])).n
    // 5b. file names: a workshop certificate and a company registration document are shown as text; a gallery image is not
    id.F1 = (await one(`SELECT file_id::text AS f FROM provider_version_documents ORDER BY file_id::text COLLATE "C" LIMIT 1`)).f
    id.F2 = (await one(`SELECT file_id::text AS f FROM registration_documents WHERE file_id::text<>$1 ORDER BY file_id::text COLLATE "C" LIMIT 1`, [id.F1])).f
    id.F3 = (await one(`SELECT f.file_id::text AS f FROM stored_files f WHERE f.file_id IN (SELECT file_id FROM profile_media)
      AND f.file_id NOT IN (SELECT file_id FROM provider_version_documents UNION SELECT file_id FROM registration_documents UNION SELECT file_id FROM chat_attachments)
      ORDER BY 1 LIMIT 1`)).f
    await pg.pool.query(`UPDATE stored_files SET file_name='demo84-illustration-7.pdf' WHERE file_id=$1`, [id.F1])
    await pg.pool.query(`UPDATE stored_files SET file_name='demo84-giay-phep.pdf' WHERE file_id=$1`, [id.F2])
    await pg.pool.query(`UPDATE stored_files SET file_name='demo84-illustration-9.jpg' WHERE file_id=$1`, [id.F3])
    // 5c. registration versions of companies that have a profile and an account
    const regs = await rows(`SELECT s.registration_request_id::text AS r, s.version_no AS v, a.agency_id::text AS a, q.agency_user_id::text AS u
      FROM registration_submission_versions s JOIN agency_registration_requests q USING (registration_request_id)
      JOIN agency_profiles a ON a.registration_request_id=s.registration_request_id WHERE q.agency_user_id IS NOT NULL
      ORDER BY 1 LIMIT 3`)
    expect(regs.length).toBe(3)
    ;[id.R1, id.R2, id.R3] = regs.map(r => `${r.r}:${r.v}`)
    id.R2company = (await one(`SELECT company_name FROM agency_profiles WHERE agency_id=$1`, [regs[1].a])).company_name
    await pg.pool.query(`UPDATE registration_submission_versions SET company_name='[DEMO] Du lịch Di sản 01' WHERE registration_request_id=$1 AND version_no=$2`, [regs[0].r, regs[0].v])
    await pg.pool.query(`UPDATE registration_submission_versions SET company_name='[DEMO] Điều hành tour mẫu 1' WHERE registration_request_id=$1 AND version_no=$2`, [regs[1].r, regs[1].v])
    await pg.pool.query(`UPDATE registration_submission_versions SET full_name='[DEMO] Nhân viên mẫu 2' WHERE registration_request_id=$1 AND version_no=$2`, [regs[2].r, regs[2].v])
    await pg.pool.query(`UPDATE user_accounts SET full_name='Tài khoản mẫu 2' WHERE user_id=$1`, [regs[2].u])
    // 2 notes + T1 + 2 history + 2 agency reviews + 1 workshop review + P2 versions + 2 files + 3 registration cells
    expected = 2 + 1 + 2 + 2 + 1 + brnVersions + 2 + 3
    original = await snapshot()
    dir = mkdtempSync(join(tmpdir(), 'h26-'))
  }, 120_000)

  afterAll(async () => { if (dir) rmSync(dir, { recursive: true, force: true }); await pg?.close() })

  it('the survey changes nothing and prints the plan, the report counts and the manual list, without text values', async () => {
    const r = psql('h26_survey.sql')
    expect(r.status, out(r)).toBe(0)
    const o = out(r)
    expect(await snapshot()).toBe(original)
    expect(changedCount(o)).toBe(expected)
    expect(o).toMatch(/1\s*\|\s*experiences\s*\|\s*cancellation_policy\s*\|\s*2/)
    expect(o).toMatch(/2\s*\|\s*experiences\s*\|\s*archived_at\s*\|\s*1/)
    expect(o).toMatch(/bookings_snapshot_co_du_lieu_mau \(khong sua\)\s*\|\s*1/)
    expect(o).toMatch(/trai_nghiem_tester: khong_cong_khai, chu_xuong=Disabled\s*\|\s*1/)
    expect(o).toMatch(/file_demo84_khong_hien_ten \(chi alt anh, khong sua\)\s*\|\s*1/)
    expect(o).toMatch(/ly_do_tai_khoan_dau_vet_dang_hien \(changed_by khong ro\)\s*\|\s*1/)
    expect(o).toContain(`${id.P3}:`) // clash → manual
    expect(o).toMatch(/ma_moi_trung_xuong_khac/)
    expect(o).toMatch(/ma_dang_ky_dau_vet_khac_dinh_dang/)
    expect(o).toMatch(/full_name_van_con_dau_vet_gia_tri_hien_tai_khong_sach/)
    expect(o).toMatch(/Khoá tài khoản\./)
    // no leftover text and no personal value is printed
    for (const text of ['simulated fixture', 'Dữ liệu mẫu:', 'Du lịch Di sản', 'Nhân viên mẫu', 'Tài khoản mẫu', 'demo84-giay', '@example.invalid']) expect(o).not.toContain(text)
  })

  it('the backup refuses a folder inside the repository and a database that is not the PROD ref', () => {
    const inside = spawnSync('bash', [join(MANUAL, 'h26_backup.sh'), join(process.cwd(), 'h26-backup-test')], { env: pgEnv(), encoding: 'utf8' })
    expect(inside.status).not.toBe(0)
    expect(existsSync(join(process.cwd(), 'h26-backup-test'))).toBe(false)
    const noRef = spawnSync('bash', [join(MANUAL, 'h26_backup.sh'), join(dir, 'x')], { env: pgEnv({ HAB_H26_ANY_DB: '0' }), encoding: 'utf8' })
    expect(noRef.status).not.toBe(0)
    expect(out(noRef)).toMatch(/PROD/)
  })

  it('the backup holds exactly the cells to change', () => {
    const r = spawnSync('bash', [join(MANUAL, 'h26_backup.sh'), join(dir, 'b')], { env: pgEnv(), encoding: 'utf8' })
    expect(r.status, out(r)).toBe(0)
    const lines = readFileSync(join(dir, 'b', 'h26_backup.csv'), 'utf8').trim().split('\n')
    expect(lines[0]).toBe('part,tbl,pk,col,old_json,new_json')
    expect(lines.length).toBe(1 + expected)
  })

  it('a dry run changes nothing; apply=1 needs -v expect equal to the survey', async () => {
    const dry = psql('h26_apply.sql')
    expect(dry.status, out(dry)).toBe(0)
    expect(out(dry)).toMatch(/DRY RUN: ROLLBACK/)
    expect(out(dry)).toMatch(new RegExp(`planned\\s*\\|\\s*changed[\\s\\S]*?\\b${expected}\\s*\\|\\s*${expected}\\b`))
    expect(psql('h26_apply.sql', { apply: '1' }).status).not.toBe(0)
    const wrong = psql('h26_apply.sql', { apply: '1', expect: String(expected - 1) })
    expect(wrong.status).not.toBe(0)
    expect(out(wrong)).toMatch(/expect/)
    expect(await snapshot()).toBe(original)
  })

  it('apply waits for the app lock of a workshop it changes and gives up after lock_timeout, changing nothing', async () => {
    const provider = (await one(`SELECT provider_id::text AS p FROM experiences WHERE experience_id=$1`, [id.E1])).p
    const client = await pg.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`hab:provider:${provider}`])
      const r = psql('h26_apply.sql', { apply: '1', expect: String(expected) })
      expect(r.status).not.toBe(0)
      expect(out(r)).toMatch(/lock timeout/i)
    } finally { await client.query('ROLLBACK'); client.release() }
    expect(await snapshot()).toBe(original)
  }, 30_000)

  it('the real run changes exactly the planned cells', async () => {
    const r = psql('h26_apply.sql', { apply: '1', expect: String(expected) })
    expect(r.status, out(r)).toBe(0)
    expect(out(r)).toMatch(/apply=1: COMMIT/)
    const policy = async (e: string) => (await one(`SELECT cancellation_policy AS c FROM experiences WHERE experience_id=$1`, [e])).c
    expect(await policy(id.E1)).toEqual({ rules: [{ threshold_hours: 48, fee_percentage: 0 }], notes: 'hủy trước 48 giờ hoàn 100%, sau đó phí 50%.' })
    expect(await policy(id.E2)).toEqual({ before_hours: 24, refund_percent: 80 })
    expect(await policy(id.E3)).toEqual({ before_hours: 24, refund_percent: 80, notes: 'Khách đan theo mẫu có sẵn.' })
    expect((await one(`SELECT conditions_snapshot::text AS s FROM bookings WHERE booking_id=$1`, [id.B1])).s).toContain('Dữ liệu mẫu: giữ')
    const archived = async (e: string) => (await one(`SELECT archived_at AS a FROM experiences WHERE experience_id=$1`, [e])).a
    expect(await archived(id.T1)).not.toBeNull()
    expect(await archived(id.T2) === null).toBe(id.T2booked !== '0') // public with a Booked booking: kept (BR-019)
    expect(await archived(id.T3)).toBeNull() // not public: report only
    const reason = async (h: string) => (await one(`SELECT reason FROM account_status_history WHERE history_id=$1`, [h])).reason
    expect(await reason(id.H1)).toBe('Khoá tài khoản.')
    expect(await reason(id.H2)).toBe('Duyệt hồ sơ.')
    expect(await reason(id.H3)).toBe(id.H3reason)
    const comment = async (r: string) => (await one(`SELECT comments FROM agency_review_records WHERE review_id=$1`, [r])).comments
    expect(await comment(id.A1)).toBe('Duyệt hồ sơ.')
    expect(await comment(id.A2)).toBe('Cần bổ sung hồ sơ.')
    expect((await one(`SELECT revision_comments AS c FROM provider_verification_reviews WHERE review_id=$1`, [id.V1])).c).toBe('Cần bổ sung hồ sơ.')
    const brn = async (p: string) => (await rows(`SELECT DISTINCT business_registration_number AS b FROM provider_profile_versions WHERE provider_id=$1`, [p])).map(r => r.b)
    expect(await brn(id.P2)).toEqual(['HKD-HN-00002'])
    expect(await brn(id.P3)).toEqual(['DEMO84-00003'])
    expect(await brn(id.P4)).toEqual(['DEMO-XYZ'])
    const file = async (f: string) => (await one(`SELECT file_name, storage_key FROM stored_files WHERE file_id=$1`, [f]))
    expect((await file(id.F1)).file_name).toBe('hinh-anh-7.pdf')
    expect((await file(id.F2)).file_name).toBe('giay-phep.pdf')
    expect((await file(id.F3)).file_name).toBe('demo84-illustration-9.jpg')
    const reg = async (key: string) => (await one(`SELECT full_name, company_name FROM registration_submission_versions WHERE registration_request_id::text || ':' || version_no = $1`, [key]))
    expect((await reg(id.R1)).company_name).toBe('Du lịch Di sản 01')
    expect((await reg(id.R2)).company_name).toBe(id.R2company)
    expect((await reg(id.R3)).full_name).toBe('Nhân viên mẫu 2') // prefix dropped; current value not clean → listed
  })

  it('a second run changes nothing (survey 0, apply expect=0)', async () => {
    expect(changedCount(out(psql('h26_survey.sql')))).toBe(0)
    const h = await snapshot()
    const r = psql('h26_apply.sql', { apply: '1', expect: '0' })
    expect(r.status, out(r)).toBe(0)
    expect(await snapshot()).toBe(h)
  })

  it('restore puts every old value back where it is still what H26 wrote, skips a cell changed since', async () => {
    await pg.pool.query(`UPDATE agency_review_records SET comments='Thiếu giấy phép kinh doanh.' WHERE review_id=$1`, [id.A2]) // edited after H26
    const h = await snapshot()
    const dry = psql('h26_restore.sql', { dir: join(dir, 'b') })
    expect(dry.status, out(dry)).toBe(0)
    expect(await snapshot()).toBe(h)
    const r = psql('h26_restore.sql', { dir: join(dir, 'b'), apply: '1' })
    expect(r.status, out(r)).toBe(0)
    expect(out(r)).toMatch(new RegExp(`restored\\s*\\|\\s*skipped[\\s\\S]*?\\b${expected - 1}\\s*\\|\\s*1\\b`))
    await pg.pool.query(`UPDATE agency_review_records SET comments='hab-demo-84-20261108-v1: simulated fixture ask' WHERE review_id=$1`, [id.A2])
    expect(await snapshot()).toBe(original)
  })
})
