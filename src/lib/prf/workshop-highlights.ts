// The four highlights of a workshop page when the owner has not typed their own (screen 24 "Điểm nổi bật của xưởng").
// One source for the public page (explore/v3-provider.ts) and for the edit page (first edit of an empty column fills the
// form with these, design 07/12 01-sua-ho-so-xuong).
export const WEEKDAY = ['', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật']

export interface WorkshopHours { range: string; time: string; closed: string[] }
export interface WorkshopHighlight { title: string; sub: string }

/** Open days as text ("Thứ 2 – Thứ 6" for consecutive days), the first row's time and the closed days; null without rows. */
export function workshopHours(rows: ReadonlyArray<Readonly<Record<string, string>>>): WorkshopHours | null {
  if (!rows.length) return null
  const days = [...new Set(rows.map(row => Number(row.weekday)))].sort((a, b) => a - b)
  const contiguous = days.every((day, index) => index === 0 || day === days[index - 1] + 1)
  const range = contiguous && days.length > 1 ? `${WEEKDAY[days[0]]} – ${WEEKDAY[days[days.length - 1]]}` : days.map(day => WEEKDAY[day]).join(', ')
  const closed = [1, 2, 3, 4, 5, 6, 7].filter(day => !days.includes(day)).map(day => WEEKDAY[day])
  return { range, time: `${rows[0].local_start.slice(0, 5)} – ${rows[0].local_end.slice(0, 5)}`, closed }
}

export function computeWorkshopHighlights(input: { founded: number; maxParticipants: number; languages: readonly string[]; hours: WorkshopHours | null; year: number }): WorkshopHighlight[] {
  const { founded, maxParticipants, languages, hours, year } = input
  const languageText = languages.map(item => item.charAt(0).toLowerCase() + item.slice(1)).join(', ')
  return [
    ...(founded > 0 ? [{ title: `Xưởng mở từ năm ${founded}`, sub: `${year - founded} năm làm nghề` }] : []),
    ...(maxParticipants > 0 ? [{ title: `Nhận đoàn tới ${maxParticipants} khách/ca`, sub: 'Đoàn đông hơn chia thành nhiều ca' }] : []),
    ...(languages.length ? [{ title: `Hướng dẫn ${languageText}`, sub: 'Ngôn ngữ hướng dẫn' }] : []),
    ...(hours ? [{ title: `Nhận đoàn ${hours.range}`, sub: hours.time }] : []),
  ]
}
