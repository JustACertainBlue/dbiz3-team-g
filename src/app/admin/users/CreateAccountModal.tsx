'use client'
// Popup of "Tạo tài khoản" on the account list: HDT creates a UBND account, a UBND creates a Provider account (the server
// decides from the session). Posts to /api/auth/users/create, which saves the account and then emails the credentials.
import React, { useEffect, useState } from 'react'
import { Button, Modal } from '@/app/components/ui'
import { useHydrated } from '@/app/auth-v3/useHydrated'

export type CreateOptions = { kind: 'ubnd' | 'provider'; email_configured: boolean; villages: { village_id: string; name: string }[] }
const PASSWORD_RULE = 'Mật khẩu cần 8–64 ký tự, có chữ hoa, chữ thường, số và ký tự đặc biệt, không có khoảng trắng.'

const ERRORS: Record<string, string> = {
  'Email already exists': 'Email này đã được dùng cho một tài khoản khác.',
  'Village already has an assigned UBND': 'Làng nghề này đã có tài khoản UBND.',
  'Village is inactive': 'Làng nghề này đang ngừng hoạt động.',
  'Village not found or inactive': 'Làng nghề của bạn đang ngừng hoạt động.',
  'Provider must belong to your assigned village': 'Tài khoản của bạn chưa được gán làng nghề.',
  'Check name, email, phone and village name': 'Kiểm tra lại họ tên, email và tên làng nghề.',
  'Check name, email, phone and assigned village': 'Kiểm tra lại tên và email.',
  Forbidden: 'Bạn không có quyền tạo tài khoản này.',
}
export function createAccountError(message: string): string {
  if (message.startsWith('Password must contain')) return PASSWORD_RULE
  return ERRORS[message] ?? message
}
export function createAccountNotice(email: string, status: string): string {
  if (status === 'Success') return `Đã tạo tài khoản. Đã gửi thông tin đăng nhập tới ${email}.`
  if (status === 'Dev outbox') return 'Đã tạo tài khoản. Email được ghi vào hộp thư thử nghiệm trên máy, chưa gửi email thật.'
  return `Đã tạo tài khoản nhưng email tới ${email} chưa gửi được. Hãy báo trực tiếp mật khẩu cho người dùng.`
}

export function CreateAccountForm({ options, busy, error, onSubmit, onCancel }: {
  options: CreateOptions; busy: boolean; error?: string; onSubmit: (event: React.FormEvent<HTMLFormElement>) => void; onCancel?: () => void
}) {
  const hydrated = useHydrated()
  const [shown, setShown] = useState(false)
  const toggle = () => setShown(!shown)
  const ubnd = options.kind === 'ubnd'
  return <form method="post" onSubmit={onSubmit} className="adm-create">
    <p>{ubnd ? 'Tài khoản dành cho cán bộ UBND xã.' : 'Tài khoản dành cho xưởng nghề trong làng của bạn.'}</p>
    {!options.email_configured && <p className="adm-alert" role="note">Email chưa được cấu hình. Chưa thể tạo tài khoản cho đến khi hệ thống gửi được email.</p>}
    <label className="adm-field">{ubnd ? 'Họ tên' : 'Tên xưởng nghề'}<input name="name" required maxLength={100} autoComplete="off" autoFocus disabled={busy} /></label>
    <label className="adm-field">Email<input name="email" type="email" required maxLength={254} autoComplete="off" disabled={busy} /></label>
    {ubnd && <><label className="adm-field">Làng nghề phụ trách<input name="village_name" required maxLength={255} list="create-account-villages" autoComplete="off" aria-describedby="create-account-village-hint" disabled={busy} /></label>
      <small id="create-account-village-hint">Chọn làng trong gợi ý, hoặc nhập tên mới để thêm làng. Mỗi làng có một tài khoản UBND.</small>
      <datalist id="create-account-villages">{options.villages.map(item => <option key={item.village_id} value={item.name} />)}</datalist></>}
    <div className="adm-field"><label htmlFor="create-account-password">Mật khẩu</label>
      <span className="adm-create__password"><input id="create-account-password" name="password" type={shown ? 'text' : 'password'} required minLength={8} maxLength={64} autoComplete="new-password" aria-describedby="create-account-password-hint" disabled={busy} />
        <Button type="button" variant="secondary" size="sm" aria-pressed={shown} onClick={toggle}>{shown ? 'Ẩn' : 'Hiện'}</Button></span></div>
    <small id="create-account-password-hint">{PASSWORD_RULE} Người dùng sẽ đổi mật khẩu ở lần đăng nhập đầu tiên.</small>
    {error && <p className="adm-alert" role="alert">{error}</p>}
    <div className="hab-modal__actions"><Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>Huỷ</Button>
      <Button type="submit" disabled={!hydrated || busy || !options.email_configured}>{busy ? 'Đang tạo…' : 'Xác nhận và tạo'}</Button></div>
  </form>
}

export default function CreateAccountModal({ onClose, onCreated }: { onClose: () => void; onCreated: (notice: string) => void }) {
  const [options, setOptions] = useState<CreateOptions | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let open = true
    fetch('/api/auth/users/create').then(async response => {
      const data = await response.json()
      if (!response.ok) throw new Error(data.error_message)
      if (open) setOptions(data)
    }).catch(cause => { if (open) setError(createAccountError(cause instanceof Error ? cause.message : '') || 'Không tải được biểu mẫu.') })
    return () => { open = false }
  }, [])

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const input = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true); setError('')
    try {
      const response = await fetch('/api/auth/users/create', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error_message)
      onCreated(createAccountNotice(String(input.email).trim(), data.email_delivery_status))
    } catch (cause) { setError(createAccountError(cause instanceof Error ? cause.message : '') || 'Không thể tạo tài khoản.'); setBusy(false) }
  }

  return <Modal open onClose={onClose} closeDisabled={busy} width={520} title={options?.kind === 'ubnd' ? 'Tạo tài khoản UBND xã' : options ? 'Tạo tài khoản xưởng nghề' : 'Tạo tài khoản'}>
    {options ? <CreateAccountForm options={options} busy={busy} error={error} onSubmit={submit} onCancel={onClose} /> : error ? <p className="adm-alert" role="alert">{error}</p> : <p>Đang tải…</p>}
  </Modal>
}
