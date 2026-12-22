// Vietnamese text for the messages of the account APIs and the registration form. The API messages are contract values
// (spec-AUT §5.1) and stay in English; only the pages translate them.
import { BOTH_REFUSED, EMAIL_REFUSED, TAX_REFUSED } from '@/lib/auth/registration-refusal'

/** These say what to do, never that the email or the Tax ID is already registered. */
const EMAIL_REFUSED_VI = 'Không dùng được email này để đăng ký. Hãy nhập email khác, hoặc đăng nhập nếu đây là tài khoản của bạn.'
const TAX_REFUSED_VI = 'Không dùng được mã số thuế này để đăng ký. Hãy so lại từng số với giấy phép kinh doanh. Nếu số đã đúng, hãy liên hệ Sở Du lịch Hà Nội.'
const MESSAGES: Record<string, string> = {
  'Full name is required': 'Vui lòng nhập họ và tên.',
  'Full name must be at most 100 characters': 'Họ và tên tối đa 100 ký tự.',
  'Invalid email address': 'Email chưa đúng định dạng.',
  'Invalid email': 'Email chưa đúng định dạng.',
  'Email must be at most 254 characters': 'Email tối đa 254 ký tự.',
  'Password must be at least 8 characters': 'Mật khẩu cần ít nhất 8 ký tự.',
  'Password must be at most 64 characters': 'Mật khẩu tối đa 64 ký tự.',
  'Password must contain uppercase, lowercase, number, special character, and no whitespace': 'Mật khẩu cần có chữ hoa, chữ thường, số, ký tự đặc biệt và không có khoảng trắng.',
  'Password must contain 8–64 characters, uppercase, lowercase, number and special character, with no whitespace': 'Mật khẩu cần 8–64 ký tự, có chữ hoa, chữ thường, số, ký tự đặc biệt và không có khoảng trắng.',
  'Please confirm your password': 'Vui lòng nhập lại mật khẩu.',
  'Passwords do not match': 'Hai mật khẩu chưa khớp.',
  'Company name is required': 'Vui lòng nhập tên công ty.',
  'Company name must be at most 255 characters': 'Tên công ty tối đa 255 ký tự.',
  'Invalid company type': 'Vui lòng chọn loại hình công ty.',
  'Tax ID must be exactly 10 or 13 numeric digits': 'Mã số thuế phải có đúng 10 số hoặc đúng 13 số (11 hay 12 số là chưa đúng).',
  'Street is required': 'Vui lòng nhập địa chỉ.',
  'Ward is required': 'Vui lòng nhập phường.',
  'District is required': 'Vui lòng nhập quận/huyện.',
  'City/Province is required': 'Vui lòng nhập tỉnh/thành phố.',
  'Contact person name is required': 'Vui lòng nhập tên người liên hệ.',
  'Phone number must be 10-15 digits with optional leading +': 'Số điện thoại gồm 10–15 chữ số, có thể bắt đầu bằng dấu +.',
  'Invalid business email': 'Email công việc chưa đúng định dạng.',
  'Team size must be an integer': 'Số nhân viên phải là số nguyên.',
  'Team size must be at least 1': 'Số nhân viên phải từ 1 trở lên.',
  'At least one tour type must be selected': 'Vui lòng chọn ít nhất một loại tour.',
  'Describe the other tour type': 'Vui lòng ghi rõ loại tour khác.',
  'Invalid tour type': 'Loại tour chưa hợp lệ. Phần ghi thêm tối đa 100 ký tự.',
  'At least one registration document is required': 'Vui lòng tải lên ít nhất một giấy tờ.',
  'Registration document required': 'Vui lòng tải lên ít nhất một giấy tờ.',
  'Upload 1–5 documents, up to 10 MB each.': 'Tải lên từ 1 đến 5 tệp, mỗi tệp tối đa 10 MB.',
  'Documents must be PDF, JPEG or PNG.': 'Giấy tờ phải là tệp PDF, JPG hoặc PNG.',
  [EMAIL_REFUSED]: EMAIL_REFUSED_VI,
  [TAX_REFUSED]: TAX_REFUSED_VI,
  [BOTH_REFUSED]: 'Chưa gửi được hồ sơ. Vui lòng sửa 2 ô dưới đây rồi gửi lại.',
  'Email already exists': EMAIL_REFUSED_VI,
  'Tax ID already registered': TAX_REFUSED_VI,
  'Registration could not be completed.': 'Chưa gửi được hồ sơ đăng ký. Vui lòng thử lại.',
  'Invalid OTP': 'Mã OTP chưa đúng.',
  'Invalid OTP request': 'Mã OTP chưa đúng.',
  'Expired OTP': 'Mã OTP đã hết hạn. Chọn "Gửi lại mã" để nhận mã mới.',
  'Maximum Attempts Exceeded': 'Bạn đã nhập sai 5 lần. Chọn "Gửi lại mã" để nhận mã mới.',
  'Too many codes requested': 'Email này đã nhận quá nhiều mã. Vui lòng thử lại sau 15 phút.',
  'Resend Limit Exceeded': 'Không gửi lại mã được nữa. Mỗi hồ sơ chỉ gửi lại tối đa 3 lần trong 15 phút đầu.',
  'Verification Failed': 'Không xác minh được hồ sơ này. Mã có thể đã được thay bằng mã mới.',
  'Invalid registration request': 'Không tìm thấy hồ sơ đăng ký.',
  'Unable to resend OTP': 'Không thể gửi lại mã.',
  'Invalid or expired recovery link': 'Đường dẫn không hợp lệ hoặc đã hết hạn. Hãy yêu cầu đường dẫn mới ở trang Quên mật khẩu.',
  'Invalid or expired edit link': 'Đường dẫn bổ sung hồ sơ không hợp lệ hoặc đã hết hạn.',
  'Check all company, contact and tour fields': 'Kiểm tra lại thông tin công ty, người liên hệ và loại tour.',
  'Submission not found': 'Không tìm thấy hồ sơ đăng ký.',
}

/** A known message in Vietnamese; a message already in Vietnamese as it is; anything else becomes the fallback. */
export function accountMessage(message: unknown, fallback = 'Đã có lỗi. Vui lòng thử lại.'): string {
  if (typeof message !== 'string' || !message) return fallback
  return MESSAGES[message] ?? (/[À-ỹ]/.test(message) ? message : fallback)
}

/** OTP screen: the remaining attempts are named only for a wrong code (5 per code, spec-AUT FR-023). */
export function otpFailure(message: unknown, attempts: number): string {
  const text = accountMessage(message, 'Không xác minh được mã OTP.'), left = 5 - attempts
  return message === 'Invalid OTP' && left > 0 ? `${text} Còn ${left} lần thử.` : text
}
