'use client'
// Screen 06 "Thông tin người đặt" + "Ghi chú cho xưởng" + "Hoàn tất thanh toán" (mockup ChiTietDatCho).
// Company name and email are read from the profile and shown only. "Ai dẫn đoàn", "Hoá đơn" and "Giờ xe đoàn đến" are not
// built (no column). "Yêu cầu riêng của đoàn" is the request note the Provider copied into bookings.note when creating
// the Booking (screen 35): shown disabled, the Agency cannot change it here (it can message the workshop instead).
// No payment gateway: the QR is a demo image, and "Hoàn tất thanh toán" saves the contact and records the first report
// time (bookings.paid_reported_at).
import React, { useState } from 'react'
import { useRouter } from 'next/navigation'
import AgencyCancel from './AgencyCancel'
import './agency-booking-v3.css'
import { useHydrated } from '@/app/auth-v3/useHydrated'
import CopyButton from '@/app/components/mobile/CopyButton'
import SaveQrButton from '@/app/components/mobile/SaveQrButton'

const vnd = (value: number) => `${value.toLocaleString('vi-VN')} ₫`

export default function BookerForm({ bookingId, companyName, email, contactName, contactPhone, note, saved, reported = false, conditions = '', amount, code, experienceName = '', dateLabel = '' }: {
  bookingId: string; companyName: string; email: string; contactName: string; contactPhone: string; note: string; saved: boolean; conditions?: string
  amount: number; code: string; reported?: boolean; experienceName?: string; dateLabel?: string
}) {
  const hydrated = useHydrated()
  const router = useRouter()
  const [name, setName] = useState(contactName)
  const [phone, setPhone] = useState(contactPhone)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(saved)
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setPending(true); setError('')
    try {
      const response = await fetch(`/api/bkg/bookings/${bookingId}/booker-info`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contact_name: name, contact_phone: phone }) })
      const json = await response.json() as { error?: { message: string } }
      if (!response.ok) { setError(json.error?.message ?? 'Chưa lưu được thông tin.'); return }
      setDone(true); router.refresh()
    } catch { setError('Không kết nối được máy chủ. Thử lại.') } finally { setPending(false) }
  }
  return <form method="post" id="hoan-tat-thanh-toan" onSubmit={submit} className="v3a-right" aria-label="Thông tin người đặt">
    {conditions && <section className="v3a-card" aria-labelledby="v3a-cond">
      <h2 id="v3a-cond" className="v3a-h2">Điều kiện đã thống nhất</h2>
      <p className="v3a-sm" style={{ whiteSpace: 'pre-line' }}>{conditions}</p>
    </section>}
    <section className="v3a-card" aria-labelledby="v3a-info">
      <h2 id="v3a-info" className="v3a-h2">Thông tin người đặt</h2>
      <p className="v3a-sm">Gần xong rồi! Chỉ cần kiểm tra phần thông tin <span className="v3a-req">*</span> bắt buộc.</p>
      <div className="v3a-fg" style={{ marginTop: 16 }}>
        <div className="v3a-f"><label htmlFor="v3a-cn">Tên công ty</label><input id="v3a-cn" value={companyName} readOnly /><p className="v3a-help">Lấy từ hồ sơ công ty.</p></div>
        <div className="v3a-f"><label htmlFor="v3a-em">Email</label><input id="v3a-em" type="email" value={email} readOnly /><p className="v3a-help">Lấy từ hồ sơ công ty.</p></div>
        <div className="v3a-f"><label htmlFor="v3a-ct">Người liên hệ <span className="v3a-req">*</span></label><input id="v3a-ct" value={name} maxLength={120} required onChange={event => setName(event.target.value)} /></div>
        <div className="v3a-f"><label htmlFor="v3a-ph">Số điện thoại <span className="v3a-req">*</span></label><input id="v3a-ph" type="tel" value={phone} maxLength={32} required onChange={event => setPhone(event.target.value)} /><p className="v3a-help">Để xưởng liên hệ khi cần, ví dụ đoàn đến muộn</p></div>
      </div>
    </section>
    <section className="v3a-card">
      <p className="v3a-ct">Ghi chú cho xưởng</p>
      <p className="v3a-sm">Xưởng sẽ cố gắng đáp ứng nhưng không đảm bảo. Bạn luôn có thể nhắn thêm cho xưởng sau khi thanh toán.</p>
      <div className="v3a-f" style={{ marginTop: 12 }}><label htmlFor="v3a-nt">Yêu cầu riêng của đoàn</label><textarea id="v3a-nt" rows={3} value={note} placeholder="Yêu cầu đặt chỗ không có ghi chú." disabled aria-describedby="v3a-nt-help" /><p id="v3a-nt-help" className="v3a-help">Ghi chú từ yêu cầu đặt chỗ, không sửa ở đây. Cần đổi thì nhắn xưởng.</p></div>
    </section>
    <section className="v3a-card v3a-card--pay">
      <p className="v3a-ct">Thanh toán</p>
      <div className="v3a-qr" data-testid="payment-qr">
        <img src="/payment/payment-qr-demo.svg" alt="Mã QR thanh toán" width={168} height={168} />
        <SaveQrButton src="/payment/payment-qr-demo.svg" code={code} />
        <dl>
          <dt>Số tiền</dt><dd>{vnd(amount)}</dd><dd className="m-only"><CopyButton value={String(amount)} label="số tiền" /></dd>
          <dt>Nội dung</dt><dd>{code}</dd><dd className="m-only"><CopyButton value={code} label="nội dung chuyển khoản" /></dd>
        </dl>
      </div>
      <p className="v3a-pay">Thanh toán xong, bấm Hoàn tất thanh toán. Xưởng sẽ xác nhận khi nhận được tiền.</p>
      {error && <p className="v3a-err" role="alert">{error}</p>}
      {done && <p className="v3a-ok" role="status">Đã gửi xưởng thông báo bạn đã thanh toán. Xưởng sẽ xác nhận khi nhận tiền.</p>}
      <div className="v3a-actions v3a-actions--pay">
        <button type="submit" className="v3a-btn v3a-btn--p" disabled={!hydrated || pending}>{pending ? 'Đang gửi…' : 'Hoàn tất thanh toán'}</button>
        <AgencyCancel bookingId={bookingId} reported={reported} experienceName={experienceName} dateLabel={dateLabel} />
      </div>
      <p className="v3a-cap" style={{ marginTop: 12 }}>{reported ? 'Nếu huỷ lúc này, số tiền hoàn tính theo chính sách huỷ đã thống nhất.' : 'Bạn chưa thanh toán nên báo huỷ lúc này không mất phí.'}</p>
    </section>
  </form>
}
