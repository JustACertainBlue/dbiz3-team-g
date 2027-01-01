'use client'

// "Đăng xuất" at the end of /account on phones (approved mobile mockup, 01/01), where the shared header and its menu are not
// shown. Same confirmation, request and clean-up as the header. Hidden from 768 px by mobile-app.css.
import React, { useState } from 'react'
import { LogOut } from 'lucide-react'
import { submitLogout } from '@/app/components/header/AppHeader'
import { rememberLoggedOutHistory } from '@/app/components/header/logout-history'
import { buttonClass } from '@/app/components/ui/Button'
import Modal from '@/app/components/ui/Modal'

export default function LogoutButton() {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  async function logout() {
    setPending(true); setError('')
    try { await submitLogout(window, () => { setOpen(false); setPending(false); rememberLoggedOutHistory(window) }) }
    catch { setError('Không thể đăng xuất. Vui lòng thử lại.'); setPending(false) }
  }
  return <>
    <button type="button" className="m-logout" onClick={() => setOpen(true)}>Đăng xuất</button>
    <Modal open={open} onClose={() => setOpen(false)} closeDisabled={pending} tone="danger" width={460} title="Đăng xuất khỏi tài khoản?" icon={<LogOut size={28} />}
      actions={<button type="button" className={buttonClass('danger')} disabled={pending} onClick={logout} data-autofocus>{pending ? 'Đang đăng xuất…' : 'Đăng xuất'}</button>}>
      <p className="hab-modal__lead">Bạn sẽ cần đăng nhập lại để xem giá, tin nhắn và đặt chỗ.</p>
      {error && <p role="alert" className="hab-modal__error">{error}</p>}
    </Modal>
  </>
}
