'use client'
import { useEffect, useState } from 'react'
import CreateAccountFields from './CreateAccountFields'
import { createAccountPayload } from './create-payload'
import { useHydrated } from '@/app/auth-v3/useHydrated'
type Options = { kind: string; email_configured: boolean; villages: { village_id: string; name: string }[] }
export default function CreateAccountForm() {
  const hydrated = useHydrated()
  const [options, setOptions] = useState<Options | null>(null), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { fetch('/api/auth/users/create').then(async response => { const data = await response.json(); if (!response.ok) throw new Error(data.error_message); setOptions(data) }).catch(error => setError(error.message)) }, [])
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(''); setNotice('')
    const form = event.currentTarget
    try {
      const data = createAccountPayload(Object.fromEntries(new FormData(form)), options?.kind)
      const response = await fetch('/api/auth/users/create', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
      const body = await response.json(); if (!response.ok) throw new Error(body.error_message)
      setNotice(body.email_delivery_status === 'Success' ? `Đã tạo tài khoản và gửi mật khẩu tạm đến ${String(data.email)}.` : 'Đã tạo tài khoản. Thông tin đăng nhập được ghi vào hộp thư thử nghiệm (dev-outbox); chưa gửi email thật.'); form.reset()
      const updated = await fetch('/api/auth/users/create'); if (updated.ok) setOptions(await updated.json())
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Không thể tạo tài khoản.') } finally { setBusy(false) }
  }
  return <main className="auth-panel"><a href="/admin/users">← Quản lý tài khoản</a><h1>Tạo tài khoản {options?.kind === 'ubnd' ? 'UBND' : 'xưởng nghề'}</h1>{error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}{options && <><p>{options.kind === 'ubnd' ? 'HDT cấp tài khoản UBND và phân công một làng nghề.' : 'UBND cấp tài khoản cho xưởng trong làng nghề được phân công. Hồ sơ mới của xưởng ở trạng thái bản nháp.'}</p>{!options.email_configured && <p role="note">Email chưa được cấu hình nên chưa gửi được mật khẩu tạm. Tạm thời chưa tạo được tài khoản ở đây.</p>}<form method="post" onSubmit={submit}><CreateAccountFields options={options} /><button type="submit" disabled={!hydrated || busy || !options.email_configured || (options.kind === 'provider' && !options.villages.length)}>{busy ? 'Đang tạo…' : 'Tạo tài khoản'}</button><a href="/admin/users" className="auth-cancel">Huỷ</a></form></>}</main>
}
