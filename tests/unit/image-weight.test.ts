// Image weight (human request 2026-12-22): a small frame loads a small file. Public cards were done in steps 2A/2B; these are the rest.
import React from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import sharp from 'sharp'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({ written: [] as Array<{ key: string; bytes: Buffer; type: string }>, attachment: { bytes: Buffer.from('x') as Buffer, file_type: 'image/jpeg', file_name: 'ảnh.jpg' } }))
vi.mock('@/lib/auth/session', () => ({ sessionContextFromRequest: async () => ({ authenticated: true, userId: 'u1' }) }))
vi.mock('@/lib/iac/chat-service', () => ({ readAttachment: async () => store.attachment }))
vi.mock('@/lib/storage/object-store', () => ({
  writeObject: async (key: string, bytes: Buffer, type: string) => { store.written.push({ key, bytes, type }) },
  readObject: async () => null, removeObject: async () => {},
}))
vi.mock('@/lib/db/application-store', () => ({ demoRepository: () => ({ applyBatch: async () => {} }) }))

import MediaImage from '@/app/components/MediaImage'
import AuthSplit from '@/app/auth-v3/AuthSplit'
import AttachmentCard from '@/app/messages/AttachmentCard'
import ExperienceImagesField from '@/app/provider/[providerId]/experiences/ExperienceImagesField'
import { GET } from '@/app/api/iac/chats/[id]/attachments/[attachmentId]/route'
import { POST } from '@/app/api/auth/account/avatar/route'

// Client components compile to classic JSX under vitest (same line as v3-explore-hero.test.ts).
;(globalThis as unknown as { React: typeof React }).React = React

const photo = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#886644', noise: { type: 'gaussian', mean: 128, sigma: 30 } } }).jpeg({ quality: 90 }).toBuffer()
const html = (element: React.ReactElement) => renderToStaticMarkup(element)

describe('stored photos use the WebP variants', () => {
  it('MediaImage: grid tile and large image', () => {
    const small = html(React.createElement(MediaImage, { src: '/api/prf/media/f1?v=9', alt: 'a' }))
    expect(small).toContain('/api/prf/media/f1?w=400&amp;v=9 400w')
    expect(small).toContain('loading="lazy"')
    expect(html(React.createElement(MediaImage, { src: '/api/prf/media/f1?v=9', alt: 'a', large: true }))).toContain('sizes="(min-width: 960px) 960px, 100vw"')
  })
  it('MediaImage: an external URL has no srcset', () => {
    expect(html(React.createElement(MediaImage, { src: 'https://example.test/a.jpg', alt: 'a' }))).not.toMatch(/srcset/i)
  })
  it('experience form tile: variants for a stored photo, none for a local preview', () => {
    const field = (image: object) => html(React.createElement(ExperienceImagesField as never, { images: [image], onChange: () => {}, uploading: false, setUploading: () => {} } as never))
    const base = { file_id: 'f1', file_name: 'a.jpg', category: 'Activity', url: '/api/prf/media/f1?v=9' }
    expect(field(base)).toContain('/api/prf/media/f1?w=400&amp;v=9 400w')
    expect(field({ ...base, previewUrl: 'blob:x' })).not.toMatch(/srcset/i)
  })
  it('profile edit page: photo tiles and the 56 px experience thumbnail', () => {
    const source = readFileSync('src/app/provider/[providerId]/edit/page.tsx', 'utf8')
    expect(source).toMatch(/src=\{image\.url\} srcSet=\{variantSrcSet\(image\.url\) \?\? undefined\}/)
    expect(source).toMatch(/src=\{variantSrc\(item\.image_url, 400\)\}/)
  })
})

describe('static hero images have a phone version', () => {
  it('sign-in: phones take the 640/800 files', () => {
    const out = html(React.createElement(AuthSplit, null))
    expect(out).toMatch(/<picture><source media="\(max-width: 899px\)"/)
    expect(out).toContain('/auth/login-hero-640.webp 640w, /auth/login-hero-800.webp 800w')
  })
  it('/explore: phones take the 768 file', () => {
    expect(readFileSync('src/app/explore/page.tsx', 'utf8')).toContain('<source media="(max-width: 767px)" srcSet="/explore-hero-768.webp" />')
  })
  it('the phone files are at most half the weight of the desktop file', () => {
    const size = (file: string) => readFileSync(file).length
    expect(size('public/auth/login-hero-800.webp')).toBeLessThan(size('public/auth/login-hero.webp') / 2)
    expect(size('public/explore-hero-768.webp')).toBeLessThan(size('public/explore-hero.webp') / 2)
  })
})

describe('chat image thumbnail', () => {
  const get = (query: string) => GET(new Request(`http://localhost/x${query}`), { params: { id: 'c', attachmentId: 'a' } })
  beforeEach(async () => { store.attachment = { bytes: await photo(2400, 1800), file_type: 'image/jpeg', file_name: 'ảnh.jpg' } })
  it('the card asks for the thumbnail; the lightbox and the download keep the original', () => {
    const out = html(React.createElement(AttachmentCard, { chatId: 'c', file: { attachment_id: 'a', file_name: 'a.jpg', file_type: 'JPG', file_size: 9 }, onOpenImage: () => {} }))
    expect(out).toMatch(/srcset="\/api\/iac\/chats\/c\/attachments\/a\?thumb=1"/i)
    expect(out).toMatch(/<a href="\/api\/iac\/chats\/c\/attachments\/a"/)
  })
  it('?thumb=1 returns a 600 px WebP, much lighter, still a private download', async () => {
    const res = await get('?thumb=1')
    const bytes = Buffer.from(await res.arrayBuffer())
    expect(res.headers.get('content-type')).toBe('image/webp')
    expect((await sharp(bytes).metadata()).width).toBe(600)
    expect(bytes.length).toBeLessThan(store.attachment.bytes.length / 5)
    expect(res.headers.get('content-disposition')).toMatch(/^attachment;.*\.webp$/)
    expect(res.headers.get('cache-control')).toBe('private, max-age=86400')
  })
  it('without ?thumb the original bytes are sent', async () => {
    expect(Buffer.from(await (await get('')).arrayBuffer()).equals(store.attachment.bytes)).toBe(true)
  })
  it('a file that is not an image, or cannot be decoded, is sent unchanged', async () => {
    for (const file_type of ['application/pdf', 'image/png']) {
      store.attachment = { bytes: Buffer.from('not a picture'), file_type, file_name: 'a' }
      const res = await get('?thumb=1')
      expect(res.headers.get('content-type')).toBe(file_type)
      expect(await res.text()).toBe('not a picture')
    }
  })
})

describe('avatar (shown at 72 px)', () => {
  it('is stored with its short side at 256 px, in its own format', async () => {
    store.written.length = 0
    const original = await photo(1600, 1200)
    const body = new FormData(); body.set('avatar', new File([new Uint8Array(original)], 'me.jpg', { type: 'image/jpeg' }))
    expect((await POST(new Request('http://localhost/api/auth/account/avatar', { method: 'POST', body }))).status).toBe(200)
    const [saved] = store.written
    const meta = await sharp(saved.bytes).metadata()
    expect([meta.format, meta.width, meta.height, saved.type]).toEqual(['jpeg', 341, 256, 'image/jpeg'])
  })
})
