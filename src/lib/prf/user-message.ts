// EX-01 (test 20/12): the experience screens showed server messages as they are, English and with the rule code
// ("Image must be at least 800 px wide (BR-008)"). The workshop reads them in Vietnamese and without codes. The API
// messages stay English, without codes.

const INVALID = 'Có thông tin chưa hợp lệ, bạn kiểm tra lại nhé.'
// A reference to a rule, function, screen or spec in brackets: (BR-008), (US-6 AC3), (F-SCHED-04), (SCH140), (spec-PRF #33).
const REFERENCE = /\s*\((?:(?:BR|FR|NFR|SR|SC|US|AC|ADR)-\d|F-[A-Z]+-\d|(?:COM|SCH|EXP|PRF|BKG|VER|ADM|AUT|IAC|AIT)\d{3}|spec-[A-Z]{3})[^()]*\)/g

const KNOWN: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
  [/^Invalid image format/i, () => 'Ảnh phải có định dạng JPG, JPEG, PNG hoặc WEBP.'],
  [/^Image file is empty/i, () => 'Tệp ảnh bị trống, bạn chọn ảnh khác nhé.'],
  [/^Image is larger than (\d+) MB/i, m => `Ảnh lớn hơn ${m[1]} MB, bạn chọn ảnh nhỏ hơn nhé.`],
  [/^Image must be at least (\d+) px wide/i, m => `Ảnh cần rộng ít nhất ${m[1]} px.`],
  [/^Image must be at least (\d+) px high/i, m => `Ảnh cần cao ít nhất ${m[1]} px.`],
  [/^Required Image Category Missing/i, () => 'Cần ít nhất một ảnh cho mỗi nhóm ảnh bắt buộc.'],
  [/^Last Required Category Image Cannot Be Deleted/i, () => 'Đây là ảnh cuối cùng của một nhóm ảnh bắt buộc, hãy thêm ảnh khác trước khi xoá.'],
  [/^Cannot delete experience with active bookings/i, () => 'Trải nghiệm đang có đặt chỗ chờ thanh toán hoặc đã đặt. Hãy xử lý các đặt chỗ đó trước khi xoá.'],
  [/^Discount thresholds must be unique/i, () => 'Mỗi mức giảm giá cần một số khách khác nhau.'],
  [/^Invalid cancellation policy/i, () => 'Chính sách huỷ chưa hợp lệ.'],
  [/^Invalid image URL|^Uploaded image metadata is invalid/i, () => 'Có ảnh chưa hợp lệ, bạn tải ảnh khác lên nhé.'],
  [/^Invalid discount rules/i, () => 'Mức giảm giá chưa hợp lệ.'],
  [/^Experience not found/i, () => 'Không tìm thấy trải nghiệm.'],
  [/^Forbidden/i, () => 'Bạn không có quyền thực hiện thao tác này.'],
  [/^(?:Provider|Agency profile) not found/i, () => 'Không tìm thấy hồ sơ.'],
  [/^Request Revision applies only/i, () => 'Chỉ yêu cầu chỉnh sửa được hồ sơ đang chờ duyệt.'],
  [/^revision_comments are required/i, () => 'Hãy nhập nhận xét khi yêu cầu chỉnh sửa.'],
  [/^Validation Error$/i, () => INVALID],
  [/^Internal Server Error$/i, () => 'Hệ thống đang gặp lỗi, bạn thử lại sau ít phút nhé.'],
]

/** The message as the workshop should read it: known English messages in Vietnamese, rule codes "(BR-008)" removed. */
export function userMessage(text: string | undefined | null, fallback = 'Đã có lỗi xảy ra.'): string {
  const raw = (text ?? '').trim()
  if (!raw || /^[[{]/.test(raw)) return fallback // JSON is for the logs, never for the screen
  const parts = raw.split(/;\s*/).map(part => {
    const clean = part.replace(REFERENCE, '').trim()
    for (const [pattern, say] of KNOWN) {
      const m = clean.match(pattern)
      if (m) return say(m)
    }
    return clean
  }).filter(Boolean)
  return [...new Set(parts)].join(' ') || fallback
}

/** Names of the profile fields (workshop and travel company) as their edit pages write them. */
const FIELDS: Record<string, string> = {
  business_name: 'Tên xưởng', craft_type: 'Nhóm nghề', craft_name: 'Tên nghề', business_registration: 'Số đăng ký kinh doanh', artisan_names: 'Nghệ nhân',
  location_address: 'Địa chỉ', general_description: 'Giới thiệu xưởng', extra_info: 'Thông tin thêm', faq: 'Câu hỏi thường gặp', founded_year: 'Năm thành lập',
  highlights: 'Điểm nổi bật', operating_hours: 'Giờ nhận đoàn', profile_images: 'Ảnh xưởng', certificate_file_id: 'Giấy đăng ký kinh doanh',
  phone_number: 'Số điện thoại', business_email: 'Email', company_name: 'Tên công ty', company_type: 'Loại hình', contact_person_name: 'Người liên hệ',
  tax_id: 'Mã số thuế', street: 'Địa chỉ', ward: 'Phường/xã', district: 'Quận/huyện', city_province: 'Tỉnh/thành phố', team_size: 'Số nhân viên', tour_types: 'Loại tour', description: 'Giới thiệu',
}

/** The refusal of a profile save. "Validation Error" lists zod issues: the person reads which fields to correct instead. */
export function formError(error: string | undefined, issues: Array<{ path?: Array<string | number> }> | undefined, fallback: string): string {
  const names = error === 'Validation Error' ? [...new Set((issues ?? []).map(issue => FIELDS[String(issue.path?.[0])]).filter(Boolean))] : []
  return names.length ? `Bạn kiểm tra lại: ${names.join(', ')}.` : userMessage(error, fallback)
}
