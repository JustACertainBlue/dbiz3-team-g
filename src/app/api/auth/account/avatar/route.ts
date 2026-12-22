import { readObject,writeObject,removeObject } from '@/lib/storage/object-store'
import { NextResponse } from 'next/server'
import { randomUUID } from 'node:crypto'
import { sessionContextFromRequest } from '@/lib/auth/session'
import { demoRepository } from '@/lib/db/application-store'
import { avatarImage } from '@/lib/images/downscale'

export const dynamic = 'force-dynamic'
export async function GET(request: Request) {
  const session = (await sessionContextFromRequest(request))
  if (!session.authenticated) return new NextResponse(null, { status: 401 })
  const repo = demoRepository()
  const account = session.userId ? (await repo.findBy('user_accounts', { user_id: session.userId }, ['avatar_file_id'])) : undefined
  const file = account?.avatar_file_id ? (await repo.where('stored_files', { file_id: account.avatar_file_id, uploaded_by: session.userId! }))[0] : undefined
  if (!file || !/^[0-9a-f-]{36}$/i.test(file.file_id) || !['image/png','image/jpeg'].includes(file.media_type)) return new NextResponse(null, { status: 404 })
  const bytes=await readObject(file.storage_key)
  if(!bytes)return new NextResponse(null,{status:404})
  return new NextResponse(new Uint8Array(bytes), { headers: { 'Content-Type': file.media_type, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } })
}
export async function POST(request: Request) {
  const session = (await sessionContextFromRequest(request))
  if (!session.authenticated) return NextResponse.json({ error: 'Vui lòng đăng nhập.' }, { status: 401 })
  try {
    const form = await request.formData()
    const file = form.get('avatar')
    if (!(file instanceof File) || file.size === 0 || file.size > 2 * 1024 * 1024) throw new Error('INVALID')
    const upload = Buffer.from(await file.arrayBuffer())
    const png = upload.length >= 24 && upload.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
    const jpeg = upload.length >= 4 && upload[0] === 255 && upload[1] === 216 && upload[2] === 255 && upload[upload.length-2] === 255 && upload[upload.length-1] === 217
    if (!png && !jpeg) throw new Error('INVALID')
    const bytes = await avatarImage(upload)
    const id = randomUUID()
    await writeObject(`account-avatars/${id}`,bytes,png?'image/png':'image/jpeg')
    try {
    const now = new Date().toISOString()
    ;(await demoRepository().applyBatch([
      { table: 'stored_files', row: { file_id: id, storage_key: `account-avatars/${id}`, file_name: file.name.slice(0,255), media_type: png ? 'image/png' : 'image/jpeg', file_size_bytes: String(bytes.length), width_px: '', height_px: '', uploaded_by: session.userId!, created_at: now } },
      { table: 'user_accounts', where: { user_id: session.userId! }, changes: { avatar_file_id: id, updated_at: now } },
    ]))
    }catch(error){await removeObject(`account-avatars/${id}`);throw error}
    return NextResponse.json({ success: true })
  } catch { return NextResponse.json({ error: 'Chọn ảnh JPG/PNG hợp lệ, tối đa 2 MB.' }, { status: 400 }) }
}
export async function DELETE(request: Request) {
  const session = (await sessionContextFromRequest(request))
  if (!session.authenticated) return new NextResponse(null, { status: 401 })
  ;(await demoRepository().updateWhere('user_accounts', { user_id: session.userId! }, { avatar_file_id: '', updated_at: new Date().toISOString() }))
  return NextResponse.json({ success: true })
}
