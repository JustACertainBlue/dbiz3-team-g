import { describe, expect, it, vi } from 'vitest'

// H6b (carried from H6a): the bytes behind an attachment id never change, so the browser may keep them for a day.
vi.mock('@/lib/auth/session', () => ({ sessionContextFromRequest: async () => ({}) }))
vi.mock('@/lib/iac/chat-service', () => ({
  readAttachment: async () => ({ bytes: Buffer.from('x'), file_type: 'image/png', file_name: 'a b.png' }),
}))
import { GET } from '@/app/api/iac/chats/[id]/attachments/[attachmentId]/route'

describe('attachment download headers', () => {
  it('is cacheable per user for one day, still a download, never sniffed', async () => {
    const res = await GET(new Request('http://localhost/x'), { params: { id: 'c', attachmentId: 'a' } })
    expect(res.headers.get('cache-control')).toBe('private, max-age=86400')
    expect(res.headers.get('content-disposition')).toMatch(/^attachment;/)
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
  })
})
