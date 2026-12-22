import { sessionContextFromRequest } from '@/lib/auth/session'
import { chatErrorResponse } from '@/lib/iac/chat-http'
import { readAttachment } from '@/lib/iac/chat-service'
import { chatThumbnail } from '@/lib/images/downscale'

export const dynamic = 'force-dynamic'

// F-CHAT-05 download (spec-IAC #40): always a download, never rendered inline.
// ?thumb=1: a light WebP of an image for the message list, same access check; any other file is sent unchanged.
export async function GET(request: Request, { params }: { params: { id: string; attachmentId: string } }) {
  try {
    const file = await readAttachment((await sessionContextFromRequest(request)), params.id, params.attachmentId)
    const thumb = new URL(request.url).searchParams.get('thumb') === '1' ? await chatThumbnail(file.bytes, file.file_type) : null
    const name = thumb ? file.file_name.replace(/\.[a-z0-9]+$/i, '') + '.webp' : file.file_name
    return new Response(new Uint8Array(thumb ?? file.bytes), {
      status: 200,
      headers: {
        'content-type': thumb ? 'image/webp' : file.file_type,
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
        'x-content-type-options': 'nosniff',
        // The bytes behind an attachment id never change; private so no shared cache keeps them (H6b, egress).
        'cache-control': 'private, max-age=86400',
      },
    })
  } catch (error) {
    return chatErrorResponse(error)
  }
}
