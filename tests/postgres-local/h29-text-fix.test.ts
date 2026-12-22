import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { LOCAL_PG_URL, localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'

// H29 (Khánh Linh 20/12, Việc 2b + 3, decision Q3): supabase/manual/h29_{rules,load_csv,plan,survey,apply,restore}.sql +
// h29_backup.sh on a LOCAL throw-away PostgreSQL with the synthetic seed and planted leftovers like the H26 S3 ones:
//   A1 company profile: a "giả lập" sentence (with a phone number) in the description, "giả lập" in location.street
//   E1 public experience: a "minh họa" sentence in the middle of the description · E2: "Xưởng 12" in the name
//   T  tester-tagged experience: left out (H26 part 2) · E3 "đan theo mẫu": not a marker since H26
// The replacement sentences come from a CSV outside the repository (ma, cot, cau_so, cau_moi); empty cau_moi deletes the sentence.
// Run: HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_h29 npm run test:postgres:local -- h29-text-fix
const MANUAL = join(process.cwd(), 'supabase', 'manual')
const PSQL_DIR = process.env.HAB_PSQL_DIR ?? '/Applications/Postgres.app/Contents/Versions/17/bin'

const pgEnv = (extra: Record<string, string> = {}) => {
  const url = new URL(LOCAL_PG_URL!)
  return { ...process.env, PATH: `${PSQL_DIR}:${process.env.PATH}`, PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)), PGPASSWORD: '', HAB_H29_ANY_DB: '1', ...extra }
}
const psql = (file: string, vars: Record<string, string> = {}) =>
  spawnSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', ...Object.entries(vars).flatMap(([k, v]) => ['-v', `${k}=${v}`]), '-f', join(MANUAL, file)], { env: pgEnv(), encoding: 'utf8' })
const out = (r: { stdout: string; stderr: string }) => `${r.stdout}\n${r.stderr}`
const changedCount = (o: string) => Number(/rows_to_change\s*\n[-+\s]*\n\s*(\d+)/.exec(o)?.[1] ?? NaN)
const csvLine = (cells: string[]) => cells.map(cell => `"${cell.replace(/"/g, '""')}"`).join(',')

const TABLES = ['experiences', 'agency_profiles', 'user_accounts', 'provider_profiles', 'provider_profile_versions', 'bookings', 'audit_logs']

describe.skipIf(!localPgEnabled())('H29 leftover sentences: survey, apply, backup, restore', () => {
  let pg: LocalPg
  let dir: string
  const rows = async (sql: string, params: unknown[] = []) => (await pg.pool.query(sql, params)).rows
  const one = async (sql: string, params: unknown[] = []) => (await rows(sql, params))[0]
  const snapshot = async () => (await one(`SELECT md5(string_agg(t, '|' ORDER BY t)) AS h FROM (${TABLES.map(t => `SELECT '${t}:' || to_jsonb(x)::text AS t FROM ${t} x`).join(' UNION ALL ')}) s`)).h as string
  const id: Record<string, string> = {}
  const short = (key: string) => id[key].slice(0, 8)
  let original = ''
  let goodCsv = ''
  let badCsv = ''
  const A1_DESCRIPTION = 'Chuyên tour di sản cho đoàn học sinh. Đây là hồ sơ giả lập, gọi 0900 000 000 hoặc ops@congty.test. Đoàn từ 10 khách.'
  const E1_DESCRIPTION = 'Nặn gốm cùng nghệ nhân.\nNội dung minh họa cho đoàn! Mang sản phẩm về.'

  beforeAll(async () => {
    pg = openLocalPg(4)
    await pg.reseed()
    const agency = await one(`SELECT a.agency_id::text AS a, a.location FROM agency_profiles a JOIN user_accounts u ON u.user_id=a.user_id
      WHERE u.account_status='Approved' ORDER BY a.agency_id::text COLLATE "C" LIMIT 1`)
    id.A1 = agency.a
    id.A1street = String(agency.location.street ?? '')
    await pg.pool.query(`UPDATE agency_profiles SET description=$2, location = location || '{"street":"12 phố giả lập"}' WHERE agency_id=$1`, [id.A1, A1_DESCRIPTION])
    const pub = await rows(`SELECT e.experience_id::text AS e FROM experiences e
      JOIN provider_profiles pp ON pp.provider_id=e.provider_id JOIN provider_profile_versions v ON v.provider_id=pp.provider_id AND v.version_no=pp.published_version_no
      JOIN villages vi ON vi.village_id=pp.village_id JOIN user_accounts u ON u.user_id=pp.user_id
      WHERE e.archived_at IS NULL AND pp.verification_status='Verified' AND v.version_status='Verified' AND vi.is_active AND u.account_status='Active'
      ORDER BY e.experience_id::text COLLATE "C" LIMIT 4`)
    ;[id.E1, id.E2, id.E3, id.T] = pub.map(r => r.e)
    await pg.pool.query(`UPDATE experiences SET description=$2 WHERE experience_id=$1`, [id.E1, E1_DESCRIPTION])
    await pg.pool.query(`UPDATE experiences SET name='Xưởng 12 thêu tay' WHERE experience_id=$1`, [id.E2])
    await pg.pool.query(`UPDATE experiences SET description='Khách đan theo mẫu có sẵn.' WHERE experience_id=$1`, [id.E3])
    await pg.pool.query(`UPDATE experiences SET name='[T-An-20261201-101010] Gốm', description='Trải nghiệm giả lập.' WHERE experience_id=$1`, [id.T])
    original = await snapshot()
    dir = mkdtempSync(join(tmpdir(), 'h29-'))
    goodCsv = join(dir, 'cau-moi.csv')
    writeFileSync(goodCsv, ['ma,cot,cau_so,cau_moi',
      csvLine([short('A1'), 'agency_profiles.description', '2', '']),
      csvLine([short('A1'), 'agency_profiles.location.street', '1', '12 phố Hàng Bông']),
      csvLine([short('E1'), 'experiences.description', '2', 'Nghệ nhân hướng dẫn từng bước cho đoàn!']),
      csvLine([short('E2').toUpperCase(), 'experiences.name', '1', 'Thêu tay truyền thống'])].join('\n') + '\n')
    badCsv = join(dir, 'sai.csv')
    writeFileSync(badCsv, ['ma,cot,cau_so,cau_moi',
      csvLine(['ffffffff', 'experiences.name', '1', 'Tên mới']),
      csvLine([short('E1'), 'experiences.description', '1', 'Câu không có dấu vết']),
      csvLine([short('E1'), 'experiences.description', '2', 'Bản minh họa mới.']),
      csvLine([short('E2'), 'experiences.name', '1', 'Thêu']),
      csvLine([short('E2'), 'experiences.name', '1', 'Thêu lại']),
      csvLine([short('A1'), 'agency_profiles.contact_info', '1', 'x']),
      csvLine([short('T'), 'experiences.description', '1', 'Câu mới'])].join('\n') + '\n')
  }, 120_000)

  afterAll(async () => {
    if (dir) rmSync(dir, { recursive: true, force: true })
    await pg?.close()
  })

  it('survey: lists only the marker sentences (masked), leaves out tester experiences, changes nothing', async () => {
    const r = psql('h29_survey.sql')
    const o = out(r)
    expect(r.status, o).toBe(0)
    expect(o).toContain('Đây là hồ sơ giả lập, gọi [so] hoặc [email]')
    expect(o).not.toContain('0912')
    expect(o).not.toContain('ops@congty.test')
    expect(o).not.toContain('Chuyên tour di sản cho đoàn học sinh')
    expect(o).toContain('agency_profiles.location.street')
    expect(o).toContain('Nội dung minh họa cho đoàn!')
    expect(o).not.toContain('Nặn gốm cùng nghệ nhân')
    expect(o).toContain('Xưởng 12 thêu tay')
    expect(o).not.toContain(short('T'))
    expect(o).not.toContain('đan theo mẫu')
    expect(changedCount(o)).toBe(0)
    expect(await snapshot()).toBe(original)
  })

  it('survey with a bad CSV lists every problem; apply refuses it and changes nothing', async () => {
    const s = out(psql('h29_survey.sql', { csv: badCsv }))
    for (const loi of ['ma_khong_tim_thay', 'cau_khong_co_dau_vet', 'cau_moi_con_dau_vet', 'dong_lap_lai', 'cot_khong_hop_le']) expect(s).toContain(loi)
    const a = psql('h29_apply.sql', { csv: badCsv })
    expect(a.status).not.toBe(0)
    expect(out(a)).toContain('cannot be applied')
    expect(await snapshot()).toBe(original)
  })

  it('dry run plans the four columns and rolls back; apply=1 needs expect and refuses a wrong one', async () => {
    const s = out(psql('h29_survey.sql', { csv: goodCsv }))
    expect(changedCount(s)).toBe(4)
    expect(s).toContain('(xoa cau)')
    const dry = psql('h29_apply.sql', { csv: goodCsv })
    expect(dry.status, out(dry)).toBe(0)
    expect(out(dry)).toContain('DRY RUN: ROLLBACK')
    expect(psql('h29_apply.sql', { csv: goodCsv, apply: '1' }).status).not.toBe(0)
    const wrong = psql('h29_apply.sql', { csv: goodCsv, apply: '1', expect: '3' })
    expect(wrong.status).not.toBe(0)
    expect(out(wrong)).toContain('Run the survey again')
    expect(await snapshot()).toBe(original)
  })

  it('backup refuses a CSV inside the repository', () => {
    const r = spawnSync('bash', [join(MANUAL, 'h29_backup.sh'), join(dir, 'never'), join(process.cwd(), 'package.json')], { env: pgEnv(), encoding: 'utf8' })
    expect(r.status).not.toBe(0)
    expect(out(r)).toContain('inside the repository')
  })

  it('backup + apply=1 replace exactly the listed sentences; nothing else changes; restore puts everything back', async () => {
    const before = await one(`SELECT (SELECT count(*)::int FROM audit_logs) AS audits, (SELECT updated_at FROM experiences WHERE experience_id=$1)::text AS e1u,
      (SELECT location FROM agency_profiles WHERE agency_id=$2) AS loc`, [id.E1, id.A1])
    const backupDir = join(dir, 'backup')
    const b = spawnSync('bash', [join(MANUAL, 'h29_backup.sh'), backupDir, goodCsv], { env: pgEnv(), encoding: 'utf8' })
    expect(b.status, out(b)).toBe(0)
    expect(out(b)).toContain('(4 rows)')
    expect(readFileSync(join(backupDir, 'h29_backup.csv'), 'utf8').trim().split('\n')).toHaveLength(5)

    const a = psql('h29_apply.sql', { csv: goodCsv, apply: '1', expect: '4' })
    expect(a.status, out(a)).toBe(0)
    expect(out(a)).toContain('apply=1: COMMIT')

    const agency = await one(`SELECT description, location FROM agency_profiles WHERE agency_id=$1`, [id.A1])
    expect(agency.description).toBe('Chuyên tour di sản cho đoàn học sinh. Đoàn từ 10 khách.')
    expect(agency.location).toEqual({ ...before.loc, street: '12 phố Hàng Bông' })
    expect((await one(`SELECT description FROM experiences WHERE experience_id=$1`, [id.E1])).description)
      .toBe('Nặn gốm cùng nghệ nhân.\nNghệ nhân hướng dẫn từng bước cho đoàn! Mang sản phẩm về.')
    expect((await one(`SELECT name FROM experiences WHERE experience_id=$1`, [id.E2])).name).toBe('Thêu tay truyền thống')
    const after = await one(`SELECT (SELECT count(*)::int FROM audit_logs) AS audits, (SELECT updated_at FROM experiences WHERE experience_id=$1)::text AS e1u`, [id.E1])
    expect(after).toEqual({ audits: before.audits, e1u: before.e1u })
    // survey after the fix: those sentences are gone, tester experience still untouched
    const s = out(psql('h29_survey.sql'))
    expect(s).not.toContain('Nội dung minh họa')
    expect(s).not.toContain('Xưởng 12')

    const dryRestore = psql('h29_restore.sql', { dir: backupDir })
    expect(dryRestore.status, out(dryRestore)).toBe(0)
    expect(out(dryRestore)).toContain('DRY RUN: ROLLBACK')
    const restore = psql('h29_restore.sql', { dir: backupDir, apply: '1' })
    expect(restore.status, out(restore)).toBe(0)
    expect(out(restore)).toMatch(/restored \| skipped\s*\n[-+]+\n\s*4 \|\s*0/)
    expect(await snapshot()).toBe(original)
  })
})
