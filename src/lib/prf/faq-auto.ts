// Xưởng H15: the questions the public pages generate while faq is NULL. Pure functions: ONE source for the public pages
// (explore/v3-provider.ts, explore/v3-detail.ts) and for the forms, which open filled with exactly this text (public guest context,
// not the owner's). Nothing here depends on who is looking.
import type { FaqItem } from './faq'
import { HOLD_CUTOFF_HOURS, HOLD_HOURS } from '../provider/hold-hours'

export interface WorkshopFaqInput {
  /** Largest max_participants of the workshop's experiences, 0 when none. */
  max: number
  /** Value of the "Đỗ xe" item of the workshop's "Thông tin thêm" ('' when none). */
  parking: string
  /** First "Trẻ em" item among the experiences ('' when none). */
  child: string
  /** Closed weekdays as names; null when the workshop has no opening hours. */
  hours: { closed: readonly string[] } | null
  payments: boolean
}

export function workshopAutoFaq({ max, parking, child, hours, payments }: WorkshopFaqInput): FaqItem[] {
  return [
    ...(max > 0 ? [{ q: 'Xưởng nhận đoàn bao nhiêu khách?', a: `Mỗi ca tối đa ${max} khách. Đoàn đông hơn có thể chia thành nhiều ca liên tiếp, bạn nhắn xưởng để sắp xếp.` }] : []),
    ...(parking ? [{ q: 'Xe đoàn đỗ ở đâu?', a: parking }] : []),
    ...(child ? [{ q: 'Trẻ nhỏ tham gia được không?', a: child }] : []),
    { q: 'Làm sao liên hệ với xưởng?', a: 'Công ty lữ hành đã đăng nhập nhắn tin trực tiếp với xưởng ở mục Tin nhắn. Số điện thoại và email hiện trên trang này sau khi đăng nhập.' },
    ...(hours ? [{ q: 'Xưởng có nhận đoàn cuối tuần?', a: `${hours.closed.length ? `Hiện xưởng nghỉ ${hours.closed.join(' và ')}.` : 'Xưởng nhận đoàn cả tuần.'} Lịch trống luôn cập nhật theo lịch của xưởng.` }] : []),
    ...(payments ? [{ q: 'Thanh toán cho xưởng thế nào?', a: 'Sau khi xưởng giữ chỗ, bạn thanh toán bằng mã QR trong trang chi tiết đặt chỗ. Tiền vào thẳng tài khoản của xưởng.' }] : []),
  ]
}

export interface ExperienceFaqInput {
  max: number
  /** Distance of the village from central Hà Nội in km, null when unknown. */
  km: number | null
  /** Value of the workshop's "Đỗ xe" item ('' when none). */
  parking: string
  payments: boolean
}

export function experienceAutoFaq({ max, km, parking, payments }: ExperienceFaqInput): FaqItem[] {
  return [
    { q: 'Giá đã niêm yết, sao còn phải gửi yêu cầu?', a: 'Giá là cố định, nhưng xưởng cần xác nhận ngày, giờ và số khách của đoàn trước khi giữ chỗ. Gửi yêu cầu không mất phí và chưa tạo đặt chỗ.' },
    ...(payments ? [{ q: 'Đã thanh toán mà xưởng chưa xác nhận thì sao?', a: 'Sau 48 giờ chưa được xác nhận, bạn sẽ thấy nút “Yêu cầu hoàn tiền” và được hoàn đủ 100%.' }] : []),
    { q: 'Tôi muốn đổi ngày hoặc số khách?', a: 'Nhắn xưởng qua mục Tin nhắn. Chỉ xưởng mới cập nhật được đặt chỗ.' },
    ...(payments ? [{ q: 'Khi nào tôi phải thanh toán?', a: `Sau khi xưởng giữ chỗ, bạn có tối đa ${HOLD_HOURS} giờ để thanh toán, chậm nhất ${HOLD_CUTOFF_HOURS} giờ trước giờ trải nghiệm, theo mã QR trong trang chi tiết đặt chỗ. Tiền vào thẳng tài khoản xưởng; xưởng bấm xác nhận là đặt chỗ hoàn tất. Quá hạn, chỗ giữ tự huỷ.` }] : []),
    { q: `Đoàn đông hơn ${max} khách thì sao?`, a: 'Nhắn xưởng để hỏi cách chia nhóm hoặc chọn thêm ngày.' },
    ...(km !== null ? [{ q: 'Xưởng cách trung tâm Hà Nội bao xa?', a: [`Khoảng ${km.toLocaleString('vi-VN')} km.`, parking].filter(Boolean).join(' ') }] : []),
  ]
}
