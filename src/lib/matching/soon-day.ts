// H29: the sentence for a tour day whose remaining slots all start within HOLD_CUTOFF_HOURS (no slot can be held, spec-BKG BR-004).
// Pure and client-safe: the matching route puts it on the card (date_note) and the page view uses it for several crafts.
import { HOLD_CUTOFF_HOURS } from '@/lib/provider/hold-hours'

export const SOON_DAY_NOTE = `Ngày này còn dưới ${HOLD_CUTOFF_HOURS} giờ, hãy nhắn xưởng để hỏi trực tiếp.`
