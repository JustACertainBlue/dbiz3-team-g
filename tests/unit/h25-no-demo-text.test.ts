import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parse } from 'csv-parse/sync'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

// H25: no "DEMO" / sample-data wording may reach a user again. Two sources are scanned:
//   1. every value of data/seed/*.csv (what npm run demo:seed and the local / hosted loads insert);
//   2. every string literal, template part and JSX text of src/**/*.ts(x) that reads like prose (it holds a space or a
//      Vietnamese letter), read with the TypeScript parser: comments, identifiers and import paths are never checked, nor are
//      ids, cookie names and CSS class names (no space).
// The markers are the ones of supabase/manual/h25_demo_survey.sql (kept identical, see MARKERS_SQL below).
// H26 (Khánh Linh 13/12): the bare word "mẫu" is no longer a marker ("đan theo mẫu", "chọn mẫu thêu" are real Vietnamese); only the
// phrases that are leftovers are: "Dữ liệu mẫu", "mẫu <digit>", "Nghệ nhân / tour / Yêu cầu / Xưởng / Công ty / tài khoản mẫu", plus
// "dữ liệu giả", "simulated", and "kiểm thử" inside square brackets or at the start of a sentence.
const MARKERS = /DEMO|demo84|Dữ liệu mẫu|mẫu [0-9]|Nghệ nhân mẫu|tour mẫu|Yêu cầu mẫu|Xưởng mẫu|Công ty mẫu|tài khoản mẫu|dữ liệu giả|giả lập|minh họa|minh hoạ|không phải .{0,30}thật|Synthetic|simulated|fixture|Lorem|example\.invalid|Xưởng [0-9]+|\[[^\]]{0,40}kiểm thử|(^|[.!?]\s+)kiểm thử/i
const MARKERS_SQL = String.raw`DEMO|demo84|Dữ liệu mẫu|mẫu [0-9]|Nghệ nhân mẫu|tour mẫu|Yêu cầu mẫu|Xưởng mẫu|Công ty mẫu|tài khoản mẫu|dữ liệu giả|giả lập|minh họa|minh hoạ|không phải .{0,30}thật|Synthetic|simulated|fixture|Lorem|example\.invalid|Xưởng [0-9]+|\[[^\]]{0,40}kiểm thử|(^|[.!?]\s+)kiểm thử`

// Seed values that are allowed, with the reason. Matched on "<file>.<column>" and the value.
const SEED_EXCEPTIONS: Array<{ where: RegExp; value: RegExp; why: string }> = [
  { where: /^(user_accounts|agency_registration_requests|registration_otp_challenges)\.email$/, value: /^[a-z0-9.-]+@example\.invalid$/,
    why: 'Synthetic login e-mails: AGENTS.md rule 3 (no real personal data) and the reserved .invalid TLD so no mail can ever be sent. Never shown on a public page.' },
  { where: /^(agency_profiles\.contact_info|registration_submission_versions\.contact_information|provider_profile_versions\.contact_information)$/, value: /"business_email":"[a-z0-9.-]+@example\.invalid"/,
    why: 'Synthetic business e-mails (same reason). On PROD the workshop contacts were replaced by H21; the survey still counts these columns.' },
  { where: /^villages\.source_code$/, value: /^DEMO-HN-[A-Z-]+$/,
    why: 'Internal village code: returned by /api/demo/villages and provider-service as village_code but rendered on no page. Renaming it is a data/ owner decision (H25 report, "cần Khánh Linh chốt").' },
]

// Source strings that are allowed, with the reason. Matched on the file and the literal.
const SRC_EXCEPTIONS: Array<{ file: string; text: RegExp; why: string }> = [
  { file: 'src/app/image-credits/page.tsx', text: /^Ảnh được dùng để minh họa nghề truyền thống\. Ảnh không xác nhận danh tính, cơ sở hay dịch vụ của bất kỳ nhà cung cấp nào trên trang\. Ảnh tải lên bởi nhà cung cấp được xử lý riêng\.$/,
    why: '"minh họa" is the ordinary verb here ("photos illustrate the traditional crafts"), not sample data.' },
  { file: 'src/app/explore/ExploreHeader.tsx', text: /^Agency demo$/,
    why: 'Dead code: ExploreHeader is imported nowhere (old Explore header before UI v3).' },
  { file: 'src/lib/prf/client-session.ts', text: /^Unable to (read demo session|change demo account)$/,
    why: 'Only RoleSwitcher calls these, and RoleSwitcher is imported nowhere (demo role switch removed with AUT).' },
  { file: 'src/lib/demo/json-repository.ts', text: /[Dd]emo database/,
    why: 'Local JSON runtime used by tests and `npm run demo:*` only; live pages use PostgreSQL (AGENTS.md §2).' },
  { file: 'src/app/api/demo/session/route.ts', text: /^Unknown demo account$/,
    why: 'API error of the test-only demo-session route (hab_demo_account works only under NODE_ENV=test); no page calls it.' },
]

const walk = (dir: string): string[] => readdirSync(dir).flatMap(name => {
  const path = join(dir, name)
  return statSync(path).isDirectory() ? walk(path) : [path]
})

// string literals, template parts and JSX text, read with the TypeScript parser (comments and identifiers are never seen)
const literals = (fileName: string, source: string): string[] => {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, false, fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const found: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) found.push(node.text)
    else if (ts.isJsxText(node) && node.text.trim()) found.push(node.text)
    // module names of import / export / dynamic import are paths, not text
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return
    ts.forEachChild(node, visit)
  }
  visit(file)
  return found
}
const isProse = (text: string) => /\s/.test(text.trim()) || /[À-ỹ]/.test(text)

describe('H25: no demo / sample wording in the seed or in user-facing strings', () => {
  it('the marker list is the same as in supabase/manual/h25_demo_rules.sql', () => {
    expect(MARKERS.source).toBe(MARKERS_SQL)
    expect(readFileSync(join(process.cwd(), 'supabase', 'manual', 'h25_demo_rules.sql'), 'utf8')).toContain(`'${MARKERS_SQL}'`)
  })

  it.each([
    'Dữ liệu mẫu: hủy trước 48 giờ hoàn 100%', 'dữ liệu mẫu.', '[DEMO] Du lịch Di sản 01', 'Điều hành tour mẫu 1', 'Nghệ nhân mẫu 6', 'Yêu cầu mẫu',
    'Xưởng mẫu', 'Công ty mẫu', 'tài khoản mẫu', 'Dữ liệu giả để thử', 'Trải nghiệm giả lập', 'hab-demo-84-20261108-v1: simulated fixture review',
    'Synthetic test account created by db:set-test-passwords', 'ops@example.invalid', '[T-Hoang-20261108-215545] Gốm — fixture UI',
    '[Kiểm thử] Gốm', 'Kiểm thử luồng đặt chỗ', 'Đã xong. Kiểm thử lại sau.', 'mẫu 2',
  ])('H26: %j is a leftover', text => expect(MARKERS.test(text)).toBe(true))

  it.each([
    'Khách đan theo mẫu có sẵn', 'Chọn mẫu thêu yêu thích', 'Mẫu gốm men lam', 'Nhiều mẫu mã đẹp', 'Nghệ nhân hướng dẫn tô mẫu',
    'Sản phẩm đã qua kiểm thử chất lượng', 'Đồ gốm được kiểm thử độ bền',
  ])('H26: %j is ordinary Vietnamese, not a leftover', text => expect(MARKERS.test(text)).toBe(false))

  it('data/seed/*.csv holds no marker outside the explained exceptions', () => {
    const seedDir = join(process.cwd(), 'data', 'seed')
    const hits: string[] = []
    for (const file of readdirSync(seedDir).filter(name => name.endsWith('.csv')).sort()) {
      const table = file.slice(0, -4)
      const records = parse(readFileSync(join(seedDir, file), 'utf8'), { columns: true, skip_empty_lines: true, bom: true }) as Record<string, string>[]
      for (const [index, record] of records.entries()) for (const [column, value] of Object.entries(record)) {
        if (!value || !MARKERS.test(value)) continue
        const where = `${table}.${column}`
        if (SEED_EXCEPTIONS.some(rule => rule.where.test(where) && rule.value.test(value))) continue
        hits.push(`${file} row ${index + 2} ${column}: ${value.slice(0, 80)}`)
      }
    }
    expect(hits).toEqual([])
  })

  it('src/ has no user-facing string with a marker outside the explained exceptions', () => {
    const root = process.cwd()
    const hits: string[] = []
    for (const path of walk(join(root, 'src')).filter(name => /\.(ts|tsx)$/.test(name))) {
      const file = relative(root, path).split('\\').join('/')
      for (const text of literals(path, readFileSync(path, 'utf8'))) {
        if (!isProse(text) || !MARKERS.test(text)) continue
        if (SRC_EXCEPTIONS.some(rule => rule.file === file && rule.text.test(text))) continue
        hits.push(`${file}: ${text.trim().slice(0, 100)}`)
      }
    }
    expect(hits).toEqual([])
  })

  it('every exception is still needed (a fixed string must leave the list)', () => {
    const root = process.cwd()
    for (const rule of SRC_EXCEPTIONS) {
      const texts = literals(rule.file, readFileSync(join(root, rule.file), 'utf8'))
      expect(texts.some(text => rule.text.test(text) && MARKERS.test(text)), `${rule.file}: ${rule.why}`).toBe(true)
    }
  })
})
