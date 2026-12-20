import '../auth-v3/auth-v3.css'
import React from 'react'
import { registrationEmailAvailable } from '@/lib/auth/registration-availability'
import RegistrationAvailability from './RegistrationAvailability'

export const dynamic = 'force-dynamic'

export default function RegistrationLayout({ children }: { children: React.ReactNode }) {
  const available = registrationEmailAvailable()
  return <main className="av3-reg-shell"><p role="note" className="av3-note">Chỉ công ty lữ hành được tự đăng ký. Tài khoản xưởng nghề do UBND xã cấp. {available
    ? 'Chế độ kiểm thử cục bộ: mã xác minh được lưu trong hộp thư thử nghiệm, không gửi email thật.'
    : 'Đăng ký tạm thời chưa khả dụng vì dịch vụ email chưa được cấu hình. Bạn chưa cần điền hoặc tải giấy tờ lên; vẫn có thể khám phá trải nghiệm.'}</p><RegistrationAvailability available={available}>{children}</RegistrationAvailability></main>
}
