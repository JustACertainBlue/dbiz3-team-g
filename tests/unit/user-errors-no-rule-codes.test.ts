/**
 * jade 22/12: the workshop profile page showed "Image must be at least 1280 px wide (BR-008)". Nothing a person reads may
 * carry a rule, function, screen or document reference, and one refused photo must not drop the rest of the batch.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import ts from 'typescript'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEMO_IDENTITIES } from '@/lib/auth/demo-session'
import { toSessionContext } from '@/lib/auth/session'
import { demoRepository } from '@/lib/demo/json-repository'
import { imageMetadataError } from '@/lib/prf/experience-images'
import { uploadProfileMedia } from '@/lib/prf/media-store'
import { MAX_FILES_PER_UPLOAD, uploadBatch } from '@/lib/prf/upload-batch'
import { formError, userMessage } from '@/lib/prf/user-message'

vi.mock('@/lib/storage/object-store', () => ({ writeObject: vi.fn(async () => {}), removeObject: vi.fn(async () => {}), readObject: vi.fn(async () => null), readObjectStream: vi.fn(async () => null) }))

// BR-008, US-6, F-SCHED-04, SCH140, "spec-PRF #33", docs/spec/…, something.md
const REFERENCE = /\b(?:BR|FR|NFR|SR|SC|US|AC|ADR)-\d|\bF-[A-Z]+-\d|\b(?:COM|SCH|EXP|PRF|BKG|VER|ADM|AUT|IAC|AIT)\d{3}\b|\bspec-[A-Z]{3}\b|\bdocs\/(?:spec|build|adr)|\w\.md\b/

// Not error messages: the reason stored with a learning run; two components no page uses; the caption of the approved design (fixture v3-account-mockup-texts.json).
const NOT_CHECKED = ['learning.ts', 'RoleSwitcher.tsx', 'AdminSidebar.tsx', 'CompanyEditView.tsx']

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? sources(path) : /\.tsx?$/.test(entry.name) ? [path] : []
  })
}
/** Text of string literals, templates and JSX; comments are not part of the tree, so they may keep the codes. */
function texts(path: string): string[] {
  const found: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) return
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) found.push(node.text)
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, false, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS))
  return found
}

describe('no rule, function, screen or document reference in the text of the app', () => {
  it('every string and JSX text in src', () => {
    const files = sources('src')
    expect(files.length).toBeGreaterThan(300)
    const leaks = files.filter(path => !NOT_CHECKED.some(name => path.endsWith(name))).flatMap(path => texts(path).filter(text => REFERENCE.test(text)).map(text => `${path.replace(/\\/g, '/')}: ${text.trim()}`))
    expect(leaks).toEqual([])
  }, 60_000)

  it('userMessage also removes a reference that a new message brings along', () => {
    for (const code of ['(BR-008)', '(US-6 AC3)', '(spec-PRF #33)', '(F-SCHED-04)', '(SCH140)']) expect(userMessage(`Nội dung lạ ${code}`)).toBe('Nội dung lạ')
    expect(userMessage('Thời lượng (90 phút)')).toBe('Thời lượng (90 phút)')
  })
})

describe('a refused image is explained in Vietnamese', () => {
  const ok = { media_type: 'image/jpeg', file_size_bytes: 1000, width_px: 1280, height_px: 720 }
  it.each([
    ['narrow', { width_px: 800 }, 'Ảnh cần rộng ít nhất 1280 px.'],
    ['low', { height_px: 600 }, 'Ảnh cần cao ít nhất 720 px.'],
    ['too heavy', { file_size_bytes: 11 * 1024 * 1024 }, 'Ảnh lớn hơn 10 MB, bạn chọn ảnh nhỏ hơn nhé.'],
    ['empty', { file_size_bytes: 0 }, 'Tệp ảnh bị trống, bạn chọn ảnh khác nhé.'],
    ['other format', { media_type: 'image/gif' }, 'Ảnh phải có định dạng JPG, JPEG, PNG hoặc WEBP.'],
  ])('%s', (_label, change, message) => {
    const raw = imageMetadataError({ ...ok, ...change })
    expect(raw).not.toMatch(REFERENCE)
    expect(userMessage(raw)).toBe(message)
  })

  it('the review and permission messages of the profile are Vietnamese too', () => {
    expect(userMessage('Forbidden')).toBe('Bạn không có quyền thực hiện thao tác này.')
    expect(userMessage('Request Revision applies only to a profile version in Pending Verification')).toBe('Chỉ yêu cầu chỉnh sửa được hồ sơ đang chờ duyệt.')
  })
})

describe('"Validation Error" names the fields to correct', () => {
  it('known fields once each, unknown ones as a general sentence', () => {
    expect(formError('Validation Error', [{ path: ['phone_number'] }, { path: ['business_email'] }, { path: ['phone_number'] }], 'x')).toBe('Bạn kiểm tra lại: Số điện thoại, Email.')
    expect(formError('Validation Error', [{ path: ['something'] }], 'x')).toBe('Có thông tin chưa hợp lệ, bạn kiểm tra lại nhé.')
    expect(formError('Validation Error', undefined, 'x')).toBe('Có thông tin chưa hợp lệ, bạn kiểm tra lại nhé.')
    expect(formError(undefined, undefined, 'Lỗi khi lưu hồ sơ.')).toBe('Lỗi khi lưu hồ sơ.')
  })
})

describe('several photos in one go', () => {
  const owner = toSessionContext(DEMO_IDENTITIES.provider)
  const photo = async (name: string, width: number, height: number) =>
    new File([new Uint8Array(await sharp({ create: { width, height, channels: 3, background: '#557744' } }).jpeg().toBuffer())], name, { type: 'image/jpeg' })
  beforeEach(() => demoRepository().reset())

  it('keeps the good photos around a small one and says which failed and why (real upload service)', async () => {
    const files = await Promise.all([photo('a.jpg', 1280, 720), photo('nho.jpg', 800, 600), photo('c.jpg', 1600, 1200)])
    const saved: string[] = []
    const failures = await uploadBatch(files, async file => { saved.push((await uploadProfileMedia(await owner, (await owner).providerId!, file)).file_name) })
    expect(saved).toEqual(['a.jpg', 'c.jpg'])
    expect(failures).toEqual(['nho.jpg: Ảnh cần rộng ít nhất 1280 px.'])
  })

  it('all good: no failure, in the chosen order, with progress', async () => {
    const steps: number[] = [], saved: string[] = []
    const files = ['1.jpg', '2.jpg', '3.jpg'].map(name => new File(['x'], name))
    expect(await uploadBatch(files, async file => { saved.push(file.name) }, done => steps.push(done))).toEqual([])
    expect(saved).toEqual(['1.jpg', '2.jpg', '3.jpg'])
    expect(steps).toEqual([0, 1, 2])
  })

  it('a lost connection or an unreadable answer is not shown in English', async () => {
    for (const cause of [new TypeError('Failed to fetch'), new SyntaxError('Unexpected token <')])
      expect(await uploadBatch([new File(['x'], 'a.jpg')], async () => { throw cause })).toEqual(['a.jpg: Chưa tải lên được, bạn thử lại nhé.'])
  })

  it('photos over the limit of one go are reported, not dropped silently', async () => {
    let sent = 0
    const files = Array.from({ length: MAX_FILES_PER_UPLOAD + 3 }, (_, i) => new File(['x'], `${i}.jpg`))
    expect(await uploadBatch(files, async () => { sent++ }, undefined, MAX_FILES_PER_UPLOAD)).toEqual(['Mỗi lần tải tối đa 20 ảnh, còn 3 ảnh chưa được tải.'])
    expect(sent).toBe(20)
  })

  it('both photo forms use it', () => {
    for (const path of ['edit/page.tsx', 'experiences/ExperienceImagesField.tsx']) expect(readFileSync(`src/app/provider/[providerId]/${path}`, 'utf8')).toContain('uploadBatch(')
  })
})
