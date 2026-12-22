// Small versions of private images (chat attachments, avatars). Showcase photos have stored variants instead (media-variants.mjs).
import sharp from 'sharp'

/** The chat thumbnail frame is 300 × 170 px: 600 px is enough for a 2x screen. */
export const CHAT_THUMB_WIDTH = 600
/** The avatar is shown at 72 px: 256 px is enough for a 3x screen. */
export const AVATAR_SHORT_SIDE = 256

/** WebP copy of an image, CHAT_THUMB_WIDTH wide at most; null when it is not a picture, cannot be read, or would not be lighter. */
export async function chatThumbnail(bytes: Uint8Array, mediaType: string): Promise<Buffer | null> {
  if (!mediaType.startsWith('image/')) return null
  try {
    const small = await sharp(bytes).rotate().resize({ width: CHAT_THUMB_WIDTH, withoutEnlargement: true }).webp({ quality: 72 }).toBuffer()
    return small.length < bytes.length ? small : null
  } catch { return null }
}

/** Same format, turned by EXIF, short side AVATAR_SHORT_SIDE at most; the original when it cannot be read or is already lighter. */
export async function avatarImage(bytes: Buffer): Promise<Buffer> {
  try {
    const small = await sharp(bytes).rotate().resize({ width: AVATAR_SHORT_SIDE, height: AVATAR_SHORT_SIDE, fit: 'outside', withoutEnlargement: true }).toBuffer()
    return small.length < bytes.length ? small : bytes
  } catch { return bytes }
}
