// EX-01 (test 20/12): the experience screens showed server messages as they are, English and with the rule code
// ("Image must be at least 800 px wide (BR-008)"). The workshop reads them in Vietnamese and without codes; the API
// keeps its messages (tests and logs rely on them).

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
  [/^Internal Server Error$/i, () => 'Hệ thống đang gặp lỗi, bạn thử lại sau ít phút nhé.'],
]

/** The message as the workshop should read it: known English messages in Vietnamese, rule codes "(BR-008)" removed. */
export function userMessage(text: string | undefined | null, fallback = 'Đã có lỗi xảy ra.'): string {
  const raw = (text ?? '').trim()
  if (!raw || /^[[{]/.test(raw)) return fallback // JSON is for the logs, never for the screen
  const parts = raw.split(/;\s*/).map(part => {
    const clean = part.replace(/\s*\((?:BR|FR)-[\w.-]+\)/g, '').trim()
    for (const [pattern, say] of KNOWN) {
      const m = clean.match(pattern)
      if (m) return say(m)
    }
    return clean
  }).filter(Boolean)
  return [...new Set(parts)].join(' ') || fallback
}
