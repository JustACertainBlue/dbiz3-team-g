// H19 B (design 12/12, screens 11-tin-tu-dong-xuong / -cong-ty; deviation row 54 reverses row 44 of H6b): the automatic booking
// cards of the chat. The server stores ONE message per event (kind 'Booking Update', text = this JSON, sender = whoever caused it,
// empty for the hold expiry); every reader gets the wording of its own role here. The wording is the design's, word for word;
// names, times and money come from the booking at the moment of the event (the payload is a snapshot). Client-safe: no server imports.
import { hanoiClock, hanoiDate } from '../time/hanoi-time'
import type { BookingRequestCard } from './request-card'

export const BOOKING_EVENTS = ['created', 'updated', 'paid', 'booked', 'completed', 'cancelled_provider', 'cancelled_agency', 'expired', 'hold_reminder', 'payment_reminder', 'refund_sent', 'refund_received', 'refund_not_received'] as const
export type BookingEventKind = typeof BOOKING_EVENTS[number]

/** H23: events written for the Tour Agency only (the hold reminder). The workshop never sees them and gets no unread for them. */
const AGENCY_ONLY: ReadonlySet<BookingEventKind> = new Set(['hold_reminder'])
/** Written for the workshop only: the Tour Agency reported the payment and the workshop has not confirmed it yet (jade, 31/12). */
const PROVIDER_ONLY: ReadonlySet<BookingEventKind> = new Set(['payment_reminder'])
export const eventVisibleTo = (event: BookingEventKind, viewer: 'provider' | 'agency') => !(viewer === 'agency' ? PROVIDER_ONLY : AGENCY_ONLY).has(event)

/** One changed field of an edit, raw values: numbers as text, time as "start|end", conditions as the free text; hold (H27) as two
 *  timestamps, only when the edit cut the hold — it is shown as the footnote "Hạn giữ chỗ mới", never as a change line. */
export interface BookingEventChange { field: 'group_size' | 'time' | 'total' | 'conditions' | 'hold'; before: string; after: string }

export interface BookingEventPayload {
  type: 'booking_event'
  v: 1
  event: BookingEventKind
  booking_id: string
  experience_name: string
  agency_name: string
  provider_name: string
  start_at: string
  end_at: string
  group_size: number
  total: number
  /** Whole percent below the list price, 0 when none ("(đã giảm 5%)"). */
  discount_percent: number
  hold_expires_at: string
  /** Name of the experience slot at the start time ("Ca sáng"), '' when the start is not a named slot. */
  slot_label: string
  address: string
  reason: string
  changes: BookingEventChange[]
  paid_amount?: number
  refund_percent?: number
  refund_amount?: number
  before_deadline?: boolean
  /** The Agency reported the payment but the workshop never confirmed it: the refund is a request (jade, 22/12). */
  payment_unconfirmed?: boolean
}

export type Viewer = 'provider' | 'agency'

/** chat_messages.text is varchar(4000) (initial schema): a longer card would fail the whole booking transaction. */
export const MAX_EVENT_TEXT = 4000
const charCount = (text: string) => [...text].length
const shorten = (text: string, max: number) => charCount(text) <= max ? text : [...text].slice(0, Math.max(0, max - 1)).join('') + '…'

/**
 * JSON of one card. The free texts (cancel reason: no length limit; conditions: ≤ 1000 characters each, before and after)
 * are shortened with "…", longest budget first, until the JSON fits MAX_EVENT_TEXT. The booking keeps the full texts.
 */
export function encodeBookingEvent(payload: Omit<BookingEventPayload, 'type' | 'v'>): string {
  const encode = (p: typeof payload) => JSON.stringify({ type: 'booking_event', v: 1, ...p })
  let text = encode(payload)
  for (let budget = 600; charCount(text) > MAX_EVENT_TEXT && budget >= 0; budget = budget > 50 ? budget - 100 : -1) {
    const limit = Math.max(budget, 20)
    text = encode({
      ...payload,
      reason: shorten(payload.reason, limit),
      changes: payload.changes.map(change => change.field === 'conditions'
        ? { ...change, before: shorten(change.before, limit), after: shorten(change.after, limit) } : change),
    })
  }
  return text
}

export function parseBookingEvent(text: string | null | undefined): BookingEventPayload | null {
  if (!text || text[0] !== '{') return null
  try {
    const value = JSON.parse(text) as Partial<BookingEventPayload>
    if (value?.type !== 'booking_event' || value.v !== 1 || !BOOKING_EVENTS.includes(value.event as BookingEventKind) || typeof value.booking_id !== 'string') return null
    const str = (key: keyof BookingEventPayload) => String(value[key] ?? '')
    return {
      type: 'booking_event', v: 1, event: value.event as BookingEventKind, booking_id: value.booking_id,
      experience_name: str('experience_name'), agency_name: str('agency_name'), provider_name: str('provider_name'),
      start_at: str('start_at'), end_at: str('end_at'), group_size: Number(value.group_size ?? 0), total: Number(value.total ?? 0),
      discount_percent: Number(value.discount_percent ?? 0), hold_expires_at: str('hold_expires_at'), slot_label: str('slot_label'),
      address: str('address'), reason: str('reason'),
      changes: Array.isArray(value.changes) ? value.changes.filter(change => change && typeof change.field === 'string').map(change => ({ field: change.field, before: String(change.before ?? ''), after: String(change.after ?? '') })) : [],
      ...(typeof value.paid_amount === 'number' && Number.isFinite(value.paid_amount) ? { paid_amount: value.paid_amount } : {}),
      ...(typeof value.refund_percent === 'number' && Number.isFinite(value.refund_percent) ? { refund_percent: value.refund_percent } : {}),
      ...(typeof value.refund_amount === 'number' && Number.isFinite(value.refund_amount) ? { refund_amount: value.refund_amount } : {}),
      ...(typeof value.before_deadline === 'boolean' ? { before_deadline: value.before_deadline } : {}),
      ...(value.payment_unconfirmed === true ? { payment_unconfirmed: true } : {}),
    }
  } catch { return null }
}

// ---- formatting (Hanoi time, Vietnamese) ----
const WEEKDAY = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']
const dmy = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`
const weekdayOf = (date: string) => WEEKDAY[new Date(`${date}T00:00:00Z`).getUTCDay()]
/** "Thứ Bảy, 31/10/2026" from a Hanoi date YYYY-MM-DD. */
export const longDate = (date: string) => `${weekdayOf(date)}, ${dmy(date)}`
const longDay = (value: string) => longDate(hanoiDate(value))
/** "Thứ Bảy, 31/10/2026 · 09:00–10:30" */
const timeSpan = (start: string, end: string) => `${longDay(start)} · ${hanoiClock(start)}–${hanoiClock(end)}`
/** "18:00 Thứ Năm, 22/10/2026" */
const holdText = (value: string) => `${hanoiClock(value)} ${weekdayOf(hanoiDate(value))}, ${dmy(hanoiDate(value))}`
export const money = (value: number) => `${Math.round(value).toLocaleString('vi-VN')} ₫`
const guests = (count: number | string) => `${count} khách`
const lowerFirst = (text: string) => text ? text[0].toLocaleLowerCase('vi') + text.slice(1) : text
/** "ca sáng" from the slot name, or "ca 09:00–10:30" when the start is not a named slot. */
const slotName = (p: BookingEventPayload) => p.slot_label ? lowerFirst(p.slot_label) : `ca ${hanoiClock(p.start_at)}–${hanoiClock(p.end_at)}`

export type CardTone = 'hold' | 'edit' | 'pay' | 'done' | 'star' | 'cancel' | 'system'
export interface CardRow { label: string; value: string }
export type CardChange = { label: string; before: string; after: string } | { label: string; text: string }

export interface EventCardView {
  /** mine: the reader caused the event (right); theirs: the other side (left); center: system message (hold expiry). */
  side: 'mine' | 'theirs' | 'center'
  label: 'Tin tự động' | 'Tin tự động của hệ thống'
  tone: CardTone
  title: string
  lead: string
  rows: CardRow[]
  changes: CardChange[]
  /** Amber line "Giữ chỗ đến …" of the hold card. */
  hold?: string
  /** Small grey line under the changes of an edit. */
  footnote?: string
}

const ACTOR: Record<BookingEventKind, Viewer | 'system'> = {
  created: 'provider', updated: 'provider', paid: 'agency', booked: 'provider', completed: 'provider',
  cancelled_provider: 'provider', cancelled_agency: 'agency', expired: 'system', hold_reminder: 'system', payment_reminder: 'system',
  refund_sent: 'provider', refund_received: 'agency', refund_not_received: 'provider',
}
const TONE: Record<BookingEventKind, CardTone> = {
  created: 'hold', updated: 'edit', paid: 'pay', booked: 'done', completed: 'star',
  cancelled_provider: 'cancel', cancelled_agency: 'cancel', expired: 'system', hold_reminder: 'hold', payment_reminder: 'hold',
  refund_sent: 'pay', refund_received: 'done', refund_not_received: 'cancel',
}

function changeLines(p: BookingEventPayload): CardChange[] {
  return p.changes.filter(change => change.field !== 'hold').map((change): CardChange => {
    if (change.field === 'group_size') return { label: 'Số khách', before: guests(change.before), after: guests(change.after) }
    if (change.field === 'total') return { label: 'Tổng tiền', before: money(Number(change.before)), after: money(Number(change.after)) }
    if (change.field === 'time') {
      const [fromStart, fromEnd] = change.before.split('|'), [toStart, toEnd] = change.after.split('|')
      return { label: 'Thời gian', before: timeSpan(fromStart, fromEnd), after: timeSpan(toStart, toEnd) }
    }
    if (!change.before) return { label: 'Điều kiện', text: `thêm "${change.after}"` }
    if (!change.after) return { label: 'Điều kiện', text: `bỏ "${change.before}"` }
    return { label: 'Điều kiện', before: `"${change.before}"`, after: `"${change.after}"` }
  })
}

/**
 * `state` (H27): the booking's CURRENT state when the reader has it (the chat reads it with the card, no extra query). While the
 * booking is On hold, "Giữ chỗ đến …" and the footnote of an edit show the current hold, so a hold cut later (an edit, the H27 script)
 * is never shown with its old value; in any other state the card keeps the value of the time it was sent.
 */
export function eventCardView(p: BookingEventPayload, viewer: Viewer, state?: BookingState): EventCardView {
  const hold = state?.status === 'On hold' && state.hold_expires_at ? state.hold_expires_at : p.hold_expires_at
  const actor = ACTOR[p.event]
  const own = actor === viewer
  const card: EventCardView = {
    side: actor === 'system' ? 'center' : own ? 'mine' : 'theirs',
    // H23: the hold reminder is a system message (no sender, centre) labelled "Tin tự động" as the prompt asks.
    label: actor === 'system' && p.event !== 'hold_reminder' && p.event !== 'payment_reminder' ? 'Tin tự động của hệ thống' : 'Tin tự động',
    tone: TONE[p.event], title: '', lead: '', rows: [], changes: [],
  }
  const workshop = viewer === 'provider'
  const when = timeSpan(p.start_at, p.end_at)
  const day = dmy(hanoiDate(p.start_at))
  switch (p.event) {
    case 'created':
      card.title = workshop ? 'Bạn đã tạo đặt chỗ' : 'Xưởng đã giữ chỗ cho đoàn của bạn'
      card.lead = workshop
        ? `Đã gửi cho ${p.agency_name}. Đặt chỗ đang chờ công ty thanh toán.`
        : `${p.provider_name} đã giữ chỗ theo yêu cầu của bạn. Vui lòng hoàn tất thanh toán trước hạn để chốt lịch.`
      card.rows = [
        { label: 'Trải nghiệm', value: p.experience_name },
        { label: 'Thời gian', value: when },
        { label: 'Số khách', value: guests(p.group_size) },
        { label: 'Tổng tiền', value: `${money(p.total)}${p.discount_percent > 0 ? ` (đã giảm ${p.discount_percent}%)` : ''}` },
      ]
      card.hold = `Giữ chỗ đến ${holdText(hold)}`
      break
    case 'updated':
      card.title = workshop ? 'Bạn đã cập nhật đặt chỗ' : 'Xưởng đã cập nhật đặt chỗ'
      card.lead = workshop
        ? `${p.agency_name} đã được báo các thay đổi sau.`
        : `${p.provider_name} vừa thay đổi một số thông tin. Vui lòng xem lại trước khi thanh toán.`
      card.changes = changeLines(p)
      card.footnote = p.changes.some(change => change.field === 'hold')
        ? `Hạn giữ chỗ mới: đến ${holdText(hold)}.`
        : `Thời gian giữ chỗ không đổi: đến ${holdText(hold)}.`
      break
    case 'paid':
      card.title = workshop ? 'Công ty đã báo hoàn tất thanh toán' : 'Bạn đã báo hoàn tất thanh toán'
      card.lead = workshop
        ? `${p.agency_name} báo đã thanh toán. Hãy kiểm tra tài khoản và xác nhận đã nhận tiền để chốt đặt chỗ.`
        : 'Xưởng sẽ kiểm tra và xác nhận đã nhận tiền. Bạn sẽ nhận được tin khi xưởng xác nhận.'
      card.rows = [{ label: 'Số tiền', value: money(p.total) }, { label: 'Thời gian', value: `${when} · ${guests(p.group_size)}` }]
      break
    case 'booked':
      card.title = workshop ? 'Bạn đã xác nhận nhận tiền – đặt chỗ đã chốt' : 'Xưởng đã xác nhận thanh toán – đặt chỗ đã chốt'
      card.lead = workshop
        ? `Lịch ${slotName(p)} ${longDay(p.start_at)} đã giữ cho đoàn ${guests(p.group_size)} của ${p.agency_name}.`
        : `Hẹn gặp đoàn ${guests(p.group_size)} lúc ${hanoiClock(p.start_at)} ${longDay(p.start_at)}${p.address ? ` tại ${p.address}` : ''}. Vui lòng đến trước giờ hẹn 10–15 phút.`
      break
    case 'completed':
      card.title = workshop ? 'Bạn đã xác nhận đoàn đã đến' : 'Đoàn đã hoàn thành trải nghiệm'
      card.lead = workshop
        ? `Đặt chỗ chuyển sang Hoàn thành. ${p.agency_name} đã được báo.`
        : `${p.provider_name} xác nhận đoàn ${guests(p.group_size)} đã hoàn thành "${p.experience_name}". Cảm ơn bạn đã đồng hành cùng xưởng!`
      break
    case 'cancelled_provider': {
      card.title = 'Xưởng đã hủy đặt chỗ'
      if (p.payment_unconfirmed && (p.refund_amount ?? 0) > 0) { // jade, 01/01: reported, never confirmed
        card.lead = workshop
          ? `Bạn đã hủy đặt chỗ "${p.experience_name}". ${p.agency_name} đã báo thanh toán nhưng xưởng chưa xác nhận nhận tiền. Hãy kiểm tra tài khoản trước khi hoàn.`
          : `${p.provider_name} đã hủy đặt chỗ "${p.experience_name}". Xưởng sẽ kiểm tra tài khoản rồi hoàn lại toàn bộ số tiền bạn đã báo thanh toán.`
        card.rows = [{ label: 'Số tiền hoàn', value: `${money(p.refund_amount!)} (${p.refund_percent}%)` }, ...(p.reason ? [{ label: 'Lý do', value: p.reason }] : [])]
        break
      }
      const refundText = p.refund_amount && p.refund_amount > 0
        ? ` Xưởng cần hoàn lại toàn bộ số tiền đã nhận từ công ty du lịch, tương đương ${money(p.refund_amount)} (100%).`
        : ''
      card.lead = `Xưởng ${p.provider_name} đã hủy đặt chỗ "${p.experience_name}".${refundText}`
      if (p.reason) card.rows = [{ label: 'Lý do', value: p.reason }]
      break
    }
    case 'cancelled_agency': {
      if (p.payment_unconfirmed && (p.refund_amount ?? 0) > 0) {
        card.title = workshop ? 'Công ty đã huỷ và yêu cầu hoàn tiền' : 'Bạn đã huỷ và gửi yêu cầu hoàn tiền'
        card.lead = workshop
          ? `${p.agency_name} đã báo thanh toán nhưng xưởng chưa xác nhận nhận tiền. Hãy kiểm tra tài khoản trước khi hoàn.`
          : `${p.provider_name} sẽ kiểm tra tài khoản rồi hoàn tiền theo chính sách huỷ đã thống nhất. Bạn sẽ nhận được tin khi xưởng xác nhận.`
        card.rows = [
          { label: 'Số tiền hoàn', value: `${money(p.refund_amount!)} (${p.refund_percent}% của ${money(p.paid_amount ?? p.total)})` },
          { label: 'Trải nghiệm', value: p.experience_name },
          { label: 'Thời gian', value: when },
          ...(p.reason ? [{ label: 'Lý do', value: p.reason }] : []),
        ]
        break
      }
      card.title = 'Công ty du lịch đã hủy đặt chỗ'
      if (p.before_deadline === false) {
        card.lead = `${p.agency_name} đã hủy đặt chỗ "${p.experience_name}". Do đã quá thời hạn được hoàn tiền theo thỏa thuận, khoản thanh toán này không được hoàn lại.`
      } else if (p.refund_amount && p.refund_amount > 0 && p.refund_percent !== undefined) {
        card.lead = `${p.agency_name} đã hủy đặt chỗ "${p.experience_name}". Theo thỏa thuận giữa hai bên, công ty được hoàn lại ${p.refund_percent}% số tiền đã thanh toán, tương đương ${money(p.refund_amount)}.`
      } else {
        card.lead = `${p.agency_name} đã hủy đặt chỗ "${p.experience_name}".`
      }
      if (p.reason) card.rows = [{ label: 'Lý do', value: p.reason }]
      break
    }
    case 'refund_sent': {
      const amount = p.refund_amount ?? 0
      card.title = 'Xưởng đã xác nhận hoàn tiền'
      card.lead = `Xưởng ${p.provider_name} đã xác nhận hoàn lại ${money(amount)} cho đặt chỗ này. Công ty vui lòng kiểm tra tài khoản nhận tiền và xác nhận khi đã nhận được.`
      break
    }
    case 'refund_received': {
      const amount = p.refund_amount ?? 0
      card.title = 'Đã nhận được tiền hoàn lại'
      card.lead = `${p.agency_name} đã xác nhận nhận được ${money(amount)} tiền hoàn lại. Quy trình hoàn tiền cho đặt chỗ này đã hoàn tất.`
      break
    }
    case 'refund_not_received':
      card.title = workshop ? 'Bạn đã báo chưa nhận được tiền' : 'Xưởng báo chưa nhận được tiền'
      card.lead = workshop
        ? `${p.agency_name} đã được báo. Đặt chỗ này không còn khoản nào chờ hoàn.`
        : `${p.provider_name} đã kiểm tra và chưa thấy khoản thanh toán của đặt chỗ này nên chưa có tiền để hoàn. Nếu bạn đã chuyển, hãy gửi biên lai cho xưởng tại đây.`
      card.rows = [{ label: 'Số tiền đã báo', value: money(p.paid_amount ?? p.total) }, { label: 'Trải nghiệm', value: p.experience_name }]
      break
    case 'expired':
      card.title = 'Đặt chỗ đã tự huỷ vì hết thời gian giữ chỗ'
      card.lead = workshop
        ? `Đặt chỗ của ${p.agency_name} ngày ${day} (${guests(p.group_size)}) chưa được thanh toán trước ${holdText(p.hold_expires_at)} nên đã tự huỷ. Ca này đã được mở lại.`
        : `Đặt chỗ ngày ${day} (${guests(p.group_size)}) chưa được thanh toán trước ${holdText(p.hold_expires_at)} nên đã tự huỷ. Nếu vẫn muốn tham gia, hãy nhắn xưởng để giữ chỗ lại.`
      break
    case 'hold_reminder': // H23: Tour Agency only (eventVisibleTo); ≤ 24 h before the hold ends, no payment reported.
      card.title = 'Đặt chỗ sắp hết thời gian giữ chỗ'
      card.lead = `Đặt chỗ "${p.experience_name}" ngày ${longDay(p.start_at)} (${guests(p.group_size)}) sẽ tự huỷ lúc ${holdText(p.hold_expires_at)} nếu chưa hoàn tất thanh toán.`
      break
    case 'payment_reminder': // Workshop only (eventVisibleTo); ≤ 24 h before the hold ends, payment reported.
      card.title = 'Đặt chỗ đang chờ bạn xác nhận tiền'
      card.lead = `${p.agency_name} đã báo thanh toán cho đặt chỗ "${p.experience_name}" ngày ${longDay(p.start_at)} (${guests(p.group_size)}). Hãy kiểm tra tài khoản và xác nhận đã nhận tiền để chốt đặt chỗ.`
      card.rows = [{ label: 'Số tiền', value: money(p.total) }]
      break
  }
  return card
}

/** One-line preview of an event card in the conversation list: its title for that reader. */
export const eventPreview = (p: BookingEventPayload, viewer: Viewer) => eventCardView(p, viewer).title

// ---- buttons: they follow the CURRENT state of the booking, never the state at the time of the message ----
export interface BookingState { status: string; paid_reported: boolean; hold_expires_at: string; refund_status?: string }
export interface CardAction { kind: 'view' | 'primary'; label: string; href: string }
export interface ViewerIds { providerId: string; agencyId: string }

const detailHref = (bookingId: string, viewer: Viewer, ids: ViewerIds) =>
  viewer === 'provider' ? `/provider/${ids.providerId}/bookings/${bookingId}` : `/agency/${ids.agencyId}/bookings/${bookingId}`

/**
 * Every card: "Xem đặt chỗ". The agency's hold card and hold reminder (H23): "Hoàn tất thanh toán" while the booking is still On hold, not yet reported as paid
 * and its hold has not ended; it leads to the existing BookerForm (#hoan-tat-thanh-toan), the real payment flow comes later (Q3).
 * The workshop's "paid" card: "Xác nhận đã nhận tiền" while the booking is still On hold; it leads to the existing "Đã nhận tiền"
 * button of the booking detail (#da-nhan-tien), so the confirmation step stays the current one (Q4).
 */
export function eventCardActions(p: BookingEventPayload, viewer: Viewer, state: BookingState | undefined, ids: ViewerIds, now: Date): CardAction[] {
  const href = detailHref(p.booking_id, viewer, ids)
  const actions: CardAction[] = [{ kind: 'view', label: 'Xem đặt chỗ', href }]
  // The refund request (either side cancelled before the workshop confirmed the money): straight to the refund step while it is pending.
  if ((p.event === 'cancelled_agency' || p.event === 'cancelled_provider') && p.payment_unconfirmed && viewer === 'provider' && state?.refund_status === 'pending') {
    actions.push({ kind: 'primary', label: 'Xử lý hoàn tiền', href: `${href}#xac-nhan-hoan-tien` })
  }
  if (!state || state.status !== 'On hold') return actions
  if ((p.event === 'created' || p.event === 'hold_reminder') && viewer === 'agency' && !state.paid_reported && now.getTime() < Date.parse(state.hold_expires_at)) {
    actions.push({ kind: 'primary', label: 'Hoàn tất thanh toán', href: `${href}#hoan-tat-thanh-toan` })
  }
  if ((p.event === 'paid' || p.event === 'payment_reminder') && viewer === 'provider') actions.push({ kind: 'primary', label: 'Xác nhận đã nhận tiền', href: `${href}#da-nhan-tien` })
  return actions
}

// ---- request card (sent by the Tour Agency; "Yêu cầu báo giá" in the design) ----
export interface RequestCardView { heading: string; title: string; rows: CardRow[] }

/** Rows of the request card; "Ngày mong muốn" shows the real hours of the slot (decision Q5), not "buổi sáng". */
export function requestCardView(card: BookingRequestCard, senderName: string, own: boolean): RequestCardView {
  const rows: CardRow[] = [
    { label: 'Trải nghiệm', value: card.experience_name },
    { label: 'Ngày mong muốn', value: `${longDate(card.date)}${card.slot_start ? ` · ${card.slot_start}–${card.slot_end}` : ''}` },
    { label: 'Số khách', value: guests(card.group_size) },
  ]
  if (card.note) rows.push({ label: 'Ghi chú', value: card.note })
  return { heading: `${own ? 'Bạn' : senderName} · Yêu cầu báo giá`, title: 'Yêu cầu báo giá', rows }
}

/** Workshop only: create from the request while no booking was made from it and the chat is open; afterwards "Đã tạo đặt chỗ · Xem". */
export function requestCardActions(messageId: string, viewer: Viewer, state: { createdBookingId: string; chatActive: boolean }, ids: ViewerIds): CardAction[] {
  if (viewer !== 'provider') return []
  if (state.createdBookingId) return [{ kind: 'view', label: 'Đã tạo đặt chỗ · Xem', href: `/provider/${ids.providerId}/bookings/${state.createdBookingId}` }]
  if (!state.chatActive) return []
  return [{ kind: 'primary', label: 'Tạo đặt chỗ từ yêu cầu này', href: `/provider/${ids.providerId}/bookings/new?request=${encodeURIComponent(messageId)}` }]
}
