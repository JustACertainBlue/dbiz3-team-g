import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { LOCAL_PG_URL, localPgEnabled, openLocalPg, type LocalPg } from '../helpers/local-pg'

// H21: supabase/manual/h21_contacts_{rules,load,plan,survey,backup,apply,restore} on a LOCAL throw-away PostgreSQL,
// with a SYNTHETIC CSV written to a temp folder (fake +84 9xx numbers, @example.test e-mails). The real CSV is never read here.
// Run: HAB_LOCAL_PG_URL=postgresql://me@localhost:5432/hab_tmp_h21 npm run test:postgres:local -- h21-contacts
const MANUAL = join(process.cwd(), 'supabase', 'manual')
const PSQL_DIR = process.env.HAB_PSQL_DIR ?? '/Applications/Postgres.app/Contents/Versions/17/bin'
const HEADER = 'provider_id,xuong,dien_thoai_hien_tai,email_hien_tai,du_lieu_gia,dien_thoai_moi,email_moi'

const pgEnv = (extra: Record<string, string> = {}) => {
  const url = new URL(LOCAL_PG_URL!)
  return { ...process.env, PATH: `${PSQL_DIR}:${process.env.PATH}`, PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)), PGPASSWORD: '', HAB_H21_ANY_DB: '1', ...extra }
}
const psql = (file: string, vars: Record<string, string> = {}) =>
  spawnSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', ...Object.entries(vars).flatMap(([k, v]) => ['-v', `${k}=${v}`]), '-f', join(MANUAL, file)], { env: pgEnv(), encoding: 'utf8' })
const out = (r: { stdout: string; stderr: string }) => `${r.stdout}\n${r.stderr}`
const csvLine = (cells: string[]) => cells.map(cell => /[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell).join(',')

describe.skipIf(!localPgEnabled())('H21 real workshop contacts from the team CSV', () => {
  let pg: LocalPg
  let dir: string
  const rows = async (sql: string, params: unknown[] = []) => (await pg.pool.query(sql, params)).rows
  const writeCsv = (name: string, lines: string[][], header = HEADER) => {
    const file = join(dir, name)
    writeFileSync(file, [header, ...lines.map(csvLine)].join('\n') + '\n', 'utf8')
    return file
  }
  const contact = async (providerId: string, versionNo: number) =>
    (await rows('SELECT contact_information AS c FROM provider_profile_versions WHERE provider_id=$1 AND version_no=$2', [providerId, versionNo]))[0].c as Record<string, string>
  const setContact = (providerId: string, versionNo: number, value: Record<string, string>) =>
    pg.pool.query('UPDATE provider_profile_versions SET contact_information=$3::jsonb WHERE provider_id=$1 AND version_no=$2', [providerId, versionNo, JSON.stringify(value)])
  const addVersion = (providerId: string, from: number, to: number, status: string, value: Record<string, string>) =>
    pg.pool.query(`INSERT INTO provider_profile_versions SELECT (jsonb_populate_record(NULL::provider_profile_versions, to_jsonb(v) || jsonb_build_object(
      'version_no', $3::int, 'version_status', $4::text, 'published_at', CASE WHEN $4 = 'Superseded' THEN to_jsonb(v.published_at) ELSE 'null'::jsonb END,
      'contact_information', $5::jsonb))).* FROM provider_profile_versions v WHERE v.provider_id=$1 AND v.version_no=$2`, [providerId, from, to, status, JSON.stringify(value)])
  const snapshot = async () => new Map((await rows(`SELECT provider_id::text || ':' || version_no AS k, contact_information::text AS c FROM provider_profile_versions`)).map(row => [row.k, row.c]))

  const FAKE = (n: number) => ({ contact_person_name: `Nghệ nhân thử ${n}`, phone_number: '+84900000000', business_email: `demo84-provider-${n}@example.invalid` })
  let P: Array<{ id: string; v: number; w: number }> = []
  let original: Map<string, string>
  let goodCsv: string

  beforeAll(async () => {
    pg = openLocalPg(4)
    await pg.reseed()
    P = (await rows(`SELECT p.provider_id::text AS id, p.published_version_no AS v FROM provider_profiles p
      JOIN provider_profile_versions v ON v.provider_id=p.provider_id AND v.version_no=p.published_version_no AND v.version_status='Verified'
      ORDER BY p.provider_id::text COLLATE "C" LIMIT 5`))
    expect(P.length).toBe(5)
    // P5 (outside the CSV): a workshop that is not published yet; its latest version gets fake values and must stay untouched.
    P.push((await rows(`SELECT provider_id::text AS id, max(version_no)::int AS v FROM provider_profile_versions WHERE provider_id::text <> ALL($1)
      GROUP BY provider_id ORDER BY provider_id::text COLLATE "C" LIMIT 1`, [P.map(p => p.id)]))[0])
    // P0–P4 must have no working version (P3, P4 get one below; one per workshop).
    expect((await rows(`SELECT count(*)::int AS n FROM provider_profile_versions WHERE provider_id::text = ANY($1) AND version_status IN ('Draft','Pending Verification','Revision Required')`,
      [P.slice(0, 5).map(p => p.id)]))[0].n).toBe(0)
    for (const p of P) p.w = (await rows('SELECT max(version_no)::int + 1 AS n FROM provider_profile_versions WHERE provider_id=$1', [p.id]))[0].n
    // P0: fake → CSV gives both new values (spaces, upper case).          P1: fake variants, CSV empty → both keys removed.
    // P2: real values, CSV empty → kept.                                   P3: fake + a working copy of it, new phone lost its leading 0, email empty.
    // P4: fake + a working version whose phone the workshop changed itself. P5: fake, NOT in the CSV → untouched. P0 also has a Superseded fake version.
    await setContact(P[0].id, P[0].v, FAKE(0))
    await setContact(P[1].id, P[1].v, { contact_person_name: 'Nghệ nhân thử 1', phone_number: '0900000000', business_email: 'Demo84-Provider-1@Example.Invalid', zalo: 'giu-nguyen' })
    await setContact(P[2].id, P[2].v, { contact_person_name: 'Nghệ nhân thử 2', phone_number: '+84963000002', business_email: 'xuong2@example.test' })
    await setContact(P[3].id, P[3].v, FAKE(3))
    await addVersion(P[3].id, P[3].v, P[3].w, 'Pending Verification', FAKE(3))
    await setContact(P[4].id, P[4].v, FAKE(4))
    await addVersion(P[4].id, P[4].v, P[4].w, 'Revision Required', { ...FAKE(4), phone_number: '+84987000004' })
    await setContact(P[5].id, P[5].v, FAKE(5))
    await addVersion(P[0].id, P[0].v, P[0].w, 'Superseded', FAKE(0))
    dir = mkdtempSync(join(tmpdir(), 'h21-'))
    goodCsv = writeCsv('lien-he.csv', [
      [P[0].id, 'Xưởng thử 0', '+84900000000', 'demo84-provider-0@example.invalid', 'có', '0912 345 670', ' Xuong0@Example.Test '],
      [P[1].id, 'Xưởng thử 1, "Cũ"', '0900000000', '', 'có', '', ''],
      [P[2].id.toUpperCase(), 'Xưởng thử 2', '+84963000002', '', 'không', '', ''],
      [P[3].id, 'Xưởng thử 3', '', '', 'có', '912345673', ''],
      [P[4].id, 'Xưởng thử 4', '', '', 'có', '84912345674', ''],
    ])
    original = await snapshot()
  })
  afterAll(async () => { if (dir) rmSync(dir, { recursive: true, force: true }); if (pg) await pg.close() })

  it('the ONE rule file: phone normalisation, fake phone / e-mail, e-mail normalisation', () => {
    const cases: Array<[string, string]> = [
      ['0912 345 678', '+84912345678|t'], ['+84 912.345-678', '+84912345678|t'], ['(091) 234-5678', '+84912345678|t'], ['84912345678', '+84912345678|t'],
      ['912345678', '+84912345678|t'], ['312345678', '+84312345678|t'], ['0243 826 1234', '+842438261234|t'], ['12345', '12345|f'], ['612345678', '612345678|f'],
      [' 0912 345 678 ', '+84912345678|t'], ['', '|f'],
      // decision 13/12: no 0 right after +84 (the regex is ^\+84[1-9][0-9]{8,9}$)
      ['+84 0912 345 678', '+840912345678|f'], ['+840912345678', '+840912345678|f'],
    ]
    const fakes: Array<[string, string]> = [['+84900000000', 't'], ['0900000000', 't'], ['+84 900 000 000', 't'], ['84900000000', 't'], ['+84900000001', 'f'], ['', 'f']]
    const emails: Array<[string, string]> = [[' Xuong@Example.Test ', 'xuong@example.test|t|f'], ['abc@', 'abc@|f|f'], ['demo84-provider-3@example.invalid', 'demo84-provider-3@example.invalid|t|t'],
      ['DEMO84-x@foo.test', 'demo84-x@foo.test|t|t'], ['a@example.invalid', 'a@example.invalid|t|t'], ['a@example.test', 'a@example.test|t|f']]
    const q = (s: string) => `'${s.replace(/'/g, "''")}'`
    const sql = [
      ...cases.map(([raw]) => `SELECT coalesce(pg_temp.h21_norm_phone(${q(raw)}),'') || '|' || CASE WHEN pg_temp.h21_phone_ok(pg_temp.h21_norm_phone(${q(raw)})) THEN 't' ELSE 'f' END;`),
      ...fakes.map(([raw]) => `SELECT CASE WHEN pg_temp.h21_is_fake('phone_number', ${q(raw)}) THEN 't' ELSE 'f' END;`),
      ...emails.map(([raw]) => `SELECT coalesce(pg_temp.h21_norm_email(${q(raw)}),'') || '|' || CASE WHEN pg_temp.h21_email_ok(pg_temp.h21_norm_email(${q(raw)})) THEN 't' ELSE 'f' END || '|' || CASE WHEN pg_temp.h21_is_fake('business_email', ${q(raw)}) THEN 't' ELSE 'f' END;`),
    ].join('\n')
    const r = spawnSync('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-f', join(MANUAL, 'h21_contacts_rules.sql'), '-c', sql], { env: pgEnv(), encoding: 'utf8' })
    expect(r.status, out(r)).toBe(0)
    expect(r.stdout.trim().split('\n')).toEqual([...cases, ...fakes, ...emails].map(([, want]) => want))
  })

  it('the survey changes nothing, prints labels and counts but no phone number or e-mail', async () => {
    const r = psql('h21_contacts_survey.sql', { csv: goodCsv })
    expect(r.status, out(r)).toBe(0)
    const text = out(r)
    expect(text).toMatch(/versions_to_change\s*\|?\s*\n[-+]+\n\s*6\b/)
    expect(text).toMatch(/phai_dien_lai_xuong/)
    for (const label of ['thay', 'xoa_gia', 'giu', 'giu_xuong_tu_doi']) expect(text).toContain(label)
    expect(text).not.toMatch(/\+84|@example|0912|demo84/i)
    expect(await snapshot()).toEqual(original)
  })

  it('needs-refill: workshops whose published version loses a fake value with no new one', () => {
    const r = spawnSync('psql', ['-X', '-At', '-v', 'ON_ERROR_STOP=1', '-v', `csv=${goodCsv}`, '-f', join(MANUAL, 'h21_contacts_survey.sql')], { env: pgEnv(), encoding: 'utf8' })
    expect(r.status, out(r)).toBe(0)
    // P1 loses phone and e-mail; P3 and P4 lose the e-mail (no new one) → 3 workshops, 1 phone, 3 e-mails
    expect(r.stdout).toMatch(/^phai_dien_lai\|1\|3\|3$/m)
  })

  const bad: Array<[string, string[][], string, string, string?]> = [
    ['invalid phone', [['@ID', 'X', '', '', '', '12345', '']], 'dien_thoai_moi', '12345'],
    ['invalid e-mail', [['@ID', 'X', '', '', '', '', 'abc@']], 'email_moi', 'abc@'],
    ['fake new e-mail', [['@ID', 'X', '', '', '', '', 'demo84-provider-9@example.invalid']], 'email_moi', 'demo84-provider-9'],
    ['fake new phone', [['@ID', 'X', '', '', '', '0900 000 000', '']], 'dien_thoai_moi', '0900 000 000'],
    ['+84 followed by 0', [['@ID', 'X', '', '', '', '+84 0912 345 678', '']], 'dien_thoai_moi', '0912 345 678'],
    ['duplicate provider_id', [['@ID', 'X', '', '', '', '', ''], ['@ID', 'Y', '', '', '', '', '']], 'provider_id', ''],
    ['provider not on the database', [['00000000-0000-4000-8000-000000000000', 'X', '', '', '', '', '']], 'provider_id', ''],
    ['wrong header', [['@ID', 'X', '', '', '', '', '']], 'tiêu đề', '', 'provider_id,xuong,dien_thoai_moi,email_moi,du_lieu_gia,dien_thoai_hien_tai,email_hien_tai'],
  ]
  for (const [name, lines, column, value, header] of bad) {
    it(`STOP on ${name}: names the provider and the column, never the value, changes nothing`, async () => {
      const file = writeCsv(`bad-${name.replace(/\W+/g, '-')}.csv`, lines.map(line => line.map(cell => cell === '@ID' ? P[0].id : cell)), header)
      for (const script of ['h21_contacts_survey.sql', 'h21_contacts_apply.sql']) {
        const r = psql(script, script.includes('apply') ? { csv: file, apply: '1', expect: '1' } : { csv: file })
        expect(r.status, `${script}\n${out(r)}`).not.toBe(0)
        expect(out(r)).toContain(column)
        if (!header && !name.includes('not on')) expect(out(r)).toContain(P[0].id)
        if (value) expect(out(r)).not.toContain(value)
      }
      expect(await snapshot()).toEqual(original)
    })
  }

  it('a CSV saved by Excel / Numbers (UTF-8 BOM, CRLF line ends) gives the same plan', () => {
    const file = join(dir, 'excel.csv')
    writeFileSync(file, '﻿' + readFileSync(goodCsv, 'utf8').replace(/\n/g, '\r\n'), 'utf8')
    const a = spawnSync('psql', ['-X', '-At', '-v', 'ON_ERROR_STOP=1', '-v', `csv=${goodCsv}`, '-f', join(MANUAL, 'h21_contacts_survey.sql')], { env: pgEnv(), encoding: 'utf8' })
    const b = spawnSync('psql', ['-X', '-At', '-v', 'ON_ERROR_STOP=1', '-v', `csv=${file}`, '-f', join(MANUAL, 'h21_contacts_survey.sql')], { env: pgEnv(), encoding: 'utf8' })
    expect(b.status, out(b)).toBe(0)
    expect(b.stdout).toBe(a.stdout)
  })

  it('STOP without -v csv', () => {
    const r = psql('h21_contacts_survey.sql')
    expect(r.status).not.toBe(0)
    expect(out(r)).toContain('-v csv=')
  })

  it('the backup refuses a folder inside the repository and without the PROD ref', () => {
    const inside = spawnSync('bash', [join(MANUAL, 'h21_contacts_backup.sh'), goodCsv, join(process.cwd(), 'h21-backup-test')], { env: pgEnv(), encoding: 'utf8' })
    expect(inside.status).not.toBe(0)
    expect(existsSync(join(process.cwd(), 'h21-backup-test'))).toBe(false)
    const noRef = spawnSync('bash', [join(MANUAL, 'h21_contacts_backup.sh'), goodCsv, join(dir, 'x')], { env: pgEnv({ HAB_H21_ANY_DB: '0' }), encoding: 'utf8' })
    expect(noRef.status).not.toBe(0)
    expect(out(noRef)).toContain('PROD')
  })

  it('the backup holds the old and the planned contact of exactly the versions to change', async () => {
    const r = spawnSync('bash', [join(MANUAL, 'h21_contacts_backup.sh'), goodCsv, join(dir, 'b')], { env: pgEnv(), encoding: 'utf8' })
    expect(r.status, out(r)).toBe(0)
    expect(r.stdout).toContain('6 rows')
    const lines = readFileSync(join(dir, 'b', 'h21_contacts_backup.csv'), 'utf8').trim().split('\n')
    expect(lines[0]).toBe('provider_id,version_no,kind,old_contact,new_contact')
    expect(lines.length).toBe(7)
    expect(await snapshot()).toEqual(original)
  })

  it('a dry run changes nothing; apply=1 needs -v expect equal to the survey', async () => {
    const dry = psql('h21_contacts_apply.sql', { csv: goodCsv })
    expect(dry.status, out(dry)).toBe(0)
    expect(out(dry)).toContain('DRY RUN: ROLLBACK')
    const noExpect = psql('h21_contacts_apply.sql', { csv: goodCsv, apply: '1' })
    expect(noExpect.status).not.toBe(0)
    expect(out(noExpect)).toContain('expect')
    const wrong = psql('h21_contacts_apply.sql', { csv: goodCsv, apply: '1', expect: '5' })
    expect(wrong.status).not.toBe(0)
    expect(await snapshot()).toEqual(original)
  })

  it('the real run changes only phone_number / business_email of the planned versions', async () => {
    const r = psql('h21_contacts_apply.sql', { csv: goodCsv, apply: '1', expect: '6' })
    expect(r.status, out(r)).toBe(0)
    expect(out(r)).toContain('apply=1: COMMIT')
    expect(out(r)).not.toMatch(/\+84|@example|demo84/i)
    expect(await contact(P[0].id, P[0].v)).toEqual({ contact_person_name: 'Nghệ nhân thử 0', phone_number: '+84912345670', business_email: 'xuong0@example.test' })
    expect(await contact(P[0].id, P[0].w)).toEqual(FAKE(0)) // Superseded: history, untouched
    expect(await contact(P[1].id, P[1].v)).toEqual({ contact_person_name: 'Nghệ nhân thử 1', zalo: 'giu-nguyen' })
    expect(await contact(P[2].id, P[2].v)).toEqual({ contact_person_name: 'Nghệ nhân thử 2', phone_number: '+84963000002', business_email: 'xuong2@example.test' })
    expect(await contact(P[3].id, P[3].v)).toEqual({ contact_person_name: 'Nghệ nhân thử 3', phone_number: '+84912345673' })
    expect(await contact(P[3].id, P[3].w)).toEqual({ contact_person_name: 'Nghệ nhân thử 3', phone_number: '+84912345673' })
    expect(await contact(P[4].id, P[4].v)).toEqual({ contact_person_name: 'Nghệ nhân thử 4', phone_number: '+84912345674' })
    expect(await contact(P[4].id, P[4].w)).toEqual({ contact_person_name: 'Nghệ nhân thử 4', phone_number: '+84987000004' }) // own phone kept, fake e-mail removed
    expect(await contact(P[5].id, P[5].v)).toEqual(FAKE(5))
    const now = await snapshot()
    const changed = [...now].filter(([k, c]) => original.get(k) !== c).map(([k]) => k).sort()
    expect(changed).toEqual([`${P[0].id}:${P[0].v}`, `${P[1].id}:${P[1].v}`, `${P[3].id}:${P[3].v}`, `${P[3].id}:${P[3].w}`, `${P[4].id}:${P[4].v}`, `${P[4].id}:${P[4].w}`].sort())
    const types = await rows(`SELECT DISTINCT jsonb_typeof(contact_information) AS t FROM provider_profile_versions WHERE contact_information IS NOT NULL`)
    expect(types).toEqual([{ t: 'object' }])
  })

  it('a second run changes nothing (expect=0)', async () => {
    const before = await snapshot()
    const r = psql('h21_contacts_apply.sql', { csv: goodCsv, apply: '1', expect: '0' })
    expect(r.status, out(r)).toBe(0)
    expect(await snapshot()).toEqual(before)
  })

  it('restore puts back phone / e-mail where they are still what H21 wrote, skips a version changed since', async () => {
    await setContact(P[0].id, P[0].v, { contact_person_name: 'Nghệ nhân thử 0', phone_number: '+84911000000', business_email: 'xuong0@example.test' })
    const dry = psql('h21_contacts_restore.sql', { dir: join(dir, 'b') })
    expect(dry.status, out(dry)).toBe(0)
    expect(out(dry)).toContain('DRY RUN: ROLLBACK')
    const r = psql('h21_contacts_restore.sql', { dir: join(dir, 'b'), apply: '1' })
    expect(r.status, out(r)).toBe(0)
    expect(out(r)).toMatch(/restored\s*\|\s*skipped[\s\S]*?\b5\s*\|\s*1\b/)
    expect(out(r)).toContain(P[0].id)
    const now = await snapshot()
    for (const [k, c] of original) {
      if (k === `${P[0].id}:${P[0].v}`) continue
      expect(JSON.parse(now.get(k)!), k).toEqual(JSON.parse(c))
    }
    expect((await contact(P[0].id, P[0].v)).phone_number).toBe('+84911000000')
  })
})
