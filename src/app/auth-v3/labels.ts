// Vietnamese labels for the registration enums (mockup v3 png/17, png/28). The stored values stay English.
export const TOUR_LABELS: Record<string, string> = {
  'Cultural/Heritage': 'Văn hoá, di sản',
  'Craft Village/Experiential': 'Làng nghề, trải nghiệm',
  'Culinary': 'Ẩm thực',
  'Educational/Study Tour': 'Học sinh, sinh viên',
  'Corporate/MICE': 'Team building công ty',
  'Family/Leisure': 'Gia đình, nghỉ dưỡng',
  'Other': 'Khác',
}
export const COMPANY_LABELS: Record<string, string> = { 'Travel Agency': 'Công ty lữ hành', 'Tour Operator': 'Công ty điều hành tour', 'TMC': 'Công ty quản lý du lịch (TMC)' }
/** "Other: <text>" is what the company typed under "Khác". */
export const tourLabel = (type: string): string => TOUR_LABELS[type] ?? type.replace(/^Other: /, 'Khác: ')
