import { publicUrl } from './config'
import type { Email } from './send'

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escape = (value: string) => value.replace(/[&<>"']/g, char => ENTITIES[char])
const link = (path: string) => `${publicUrl()}${path}`

function compose(to: string, subject: string, lines: string[], action?: { label: string; url: string }): Email {
  const all = ['Xin chào,', ...lines], end = 'Hanoi Artisan Bridge'
  const text = [...all, ...(action ? [`${action.label}: ${action.url}`] : []), end].join('\n\n')
  const paragraph = (value: string) => `<p style="margin:0 0 16px">${escape(value).replace(/\n/g, '<br>')}</p>`
  const button = action ? `<p style="margin:0 0 16px"><a href="${escape(action.url)}">${escape(action.label)}</a></p>` : ''
  return { to, subject, text, html: `<div style="font:16px/24px Arial,sans-serif;color:#203229">${all.map(paragraph).join('')}${button}${paragraph(end)}</div>` }
}

export function renderOtpEmail({ to, otp }: { to: string; otp: string }): Email {
  return compose(to, 'Mã xác minh đăng ký Hanoi Artisan Bridge', [`Mã xác minh của bạn là: ${otp}`, 'Mã có hiệu lực trong 10 phút. Không chia sẻ mã này với người khác. Nếu bạn không đăng ký, hãy bỏ qua email này.'])
}

/** Messages of lib/auth (kind + fields) as emails in Vietnamese. */
export function renderAuthEmail(message: Record<string, string>): Email {
  const { kind, to } = message, login = { label: 'Đăng nhập', url: link('/login') }
  const comment = message.comment?.trim() ? [`Nhận xét của Sở Du lịch Hà Nội: ${message.comment.trim()}`] : []
  const password = (first: string) => [first, `Email đăng nhập: ${to}\nMật khẩu tạm: ${message.temporary_password}`, 'Bạn sẽ được yêu cầu đổi mật khẩu ở lần đăng nhập đầu tiên.']
  switch (kind) {
    case 'password-reset': return compose(to, 'Đặt lại mật khẩu Hanoi Artisan Bridge', ['Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn.', 'Đường dẫn dưới đây có hiệu lực trong 15 phút và chỉ dùng được một lần. Nếu bạn không yêu cầu, hãy bỏ qua email này.'], { label: 'Đặt lại mật khẩu', url: link(message.path) })
    case 'account-created': return compose(to, 'Tài khoản Hanoi Artisan Bridge của bạn', password('Tài khoản của bạn đã được tạo.'), login)
    case 'temporary-password': return compose(to, 'Mật khẩu tạm Hanoi Artisan Bridge', password('Quản trị viên đã đặt lại mật khẩu của bạn.'), login)
    case 'revise-registration': return compose(to, 'Hồ sơ đăng ký cần bổ sung', ['Sở Du lịch Hà Nội cần bạn bổ sung hồ sơ đăng ký.', ...comment, 'Đường dẫn dưới đây có hiệu lực trong 24 giờ và chỉ dùng được một lần.'], { label: 'Bổ sung hồ sơ', url: link(message.path) })
    case 'registration-approved': return compose(to, 'Hồ sơ đăng ký đã được duyệt', ['Hồ sơ đăng ký công ty lữ hành của bạn đã được duyệt. Bạn có thể đăng nhập và sử dụng ngay.', ...comment], login)
    case 'registration-rejected': return compose(to, 'Hồ sơ đăng ký không được duyệt', ['Hồ sơ đăng ký công ty lữ hành của bạn không được duyệt.', ...comment])
    case 'change-approved': return compose(to, 'Thay đổi thông tin công ty đã được duyệt', ['Thay đổi thông tin công ty của bạn đã được duyệt.', ...comment], login)
    case 'change-rejected': return compose(to, 'Thay đổi thông tin công ty không được duyệt', ['Thay đổi thông tin công ty của bạn không được duyệt. Tài khoản vẫn dùng bình thường với thông tin cũ.', ...comment], login)
    case 'change-needs-information': return compose(to, 'Thay đổi thông tin công ty cần bổ sung', ['Yêu cầu thay đổi này đã đóng. Vui lòng bổ sung theo góp ý và gửi thay đổi mới từ hồ sơ công ty.', ...comment], login)
    default: throw new Error('Unknown email kind')
  }
}
