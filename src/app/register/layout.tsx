import React from 'react'
import '../auth-v3/auth-v3.css'
import { emailAvailability } from '@/lib/email/availability'
import RegistrationAvailability from './RegistrationAvailability'

export const dynamic = 'force-dynamic'

const EMAIL_NOTE = {
  real: '',
  test: ' Chế độ kiểm thử cục bộ: mã xác minh được lưu trong hộp thư thử nghiệm, không gửi email thật.',
  none: ' Đăng ký tạm thời chưa khả dụng vì dịch vụ email chưa được cấu hình. Bạn chưa cần điền hoặc tải giấy tờ lên; vẫn có thể khám phá trải nghiệm.',
}

export default function RegistrationLayout({ children }: { children: React.ReactNode }) {
  const email = emailAvailability()
  return <main className="av3-reg-shell"><p role="note" className="av3-note">Chỉ công ty lữ hành được tự đăng ký. Tài khoản xưởng nghề do UBND xã cấp.{EMAIL_NOTE[email]}</p><RegistrationAvailability value={email}>{children}</RegistrationAvailability></main>
}
