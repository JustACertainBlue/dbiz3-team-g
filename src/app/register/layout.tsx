import React from 'react'
import '../auth-v3/auth-v3.css'
import { emailAvailability } from '@/lib/email/availability'
import EmailAvailabilityProvider from '../auth-v3/EmailAvailability'

export const dynamic = 'force-dynamic' // the email settings are read when the page is served, not when it is built

const EMAIL_NOTE = {
  real: '',
  test: ' Chế độ kiểm thử cục bộ: email được ghi vào hộp thư thử nghiệm, không gửi đi.',
  none: ' Đăng ký tạm thời chưa dùng được vì email chưa được cấu hình. Bạn chưa cần điền thông tin hay tải giấy tờ lên.',
}
// The note keeps the earlier statement about registration scope and email delivery (not in the mockup).
export default function RegistrationLayout({ children }: { children: React.ReactNode }) {
  const email = emailAvailability()
  return <main className="av3-reg-shell"><p role="note" className="av3-note">Chỉ công ty lữ hành được tự đăng ký. Tài khoản xưởng nghề do UBND xã cấp.{EMAIL_NOTE[email]}</p><EmailAvailabilityProvider value={email}>{children}</EmailAvailabilityProvider></main>
}
