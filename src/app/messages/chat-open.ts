// Pure helper for every Chat button (BKG135 / BKG138 "Chat", the Explore "Nhắn tin cho xưởng"): open the pair Chat and go to
// COM048 / COM065. H29: the visitor never sees the server's own (English) message; the text comes from the status, and a
// 401 / 403 (signed out, or the session ended after the page was drawn) goes to login with next = the page they were on.
export type ChatOpenResult = { networkError: true } | { ok: boolean; status: number; body: any }
export type ChatOpenOutcome = { kind: 'success'; navigateTo: string } | { kind: 'error'; message: string } | { kind: 'login' }

export const CHAT_OPEN_FAILURE = 'Không thể mở Chat. Vui lòng thử lại.'
/** H29: the Guest's chat entry and its accessible name. */
export const CHAT_LOGIN_LABEL = 'Đăng nhập để nhắn xưởng'

/** Vietnamese text of a failed chat request, from its HTTP status only. */
export function chatErrorText(status: number): string {
  if (status === 401 || status === 403) return 'Bạn cần đăng nhập bằng tài khoản công ty lữ hành để nhắn xưởng.'
  if (status === 400) return 'Chưa mở được hội thoại. Vui lòng tải lại trang và thử lại.'
  if (status === 404) return 'Không tìm thấy trải nghiệm hoặc đặt chỗ này.'
  if (status === 409) return 'Xưởng này hiện chưa nhận trao đổi.'
  return CHAT_OPEN_FAILURE
}

/** /login?next=<path with its query>; the login page only follows a next that starts with one "/". */
export const chatLoginHref = (path: string) => `/login?next=${encodeURIComponent(path)}`

/** The current page with its query, for a client button (empty on the server). */
export const currentPath = () => (typeof window === 'undefined' ? '/' : `${window.location.pathname}${window.location.search}`)

export function chatOpenOutcome(result: ChatOpenResult): ChatOpenOutcome {
  if ('networkError' in result) return { kind: 'error', message: CHAT_OPEN_FAILURE }
  if (!result.ok && (result.status === 401 || result.status === 403)) return { kind: 'login' }
  if (!result.ok) return { kind: 'error', message: chatErrorText(result.status) }
  const chatId = result.body?.data?.chat_session_id
  if (!chatId) return { kind: 'error', message: CHAT_OPEN_FAILURE }
  return { kind: 'success', navigateTo: `/messages?chat_session_id=${encodeURIComponent(chatId)}` }
}

/** Server-side: a page path plus its search params, for chatLoginHref. */
export function pathWithQuery(path: string, searchParams: Record<string, string | string[] | undefined> = {}): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(searchParams)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, item)
  }
  const text = query.toString()
  return text ? `${path}?${text}` : path
}
