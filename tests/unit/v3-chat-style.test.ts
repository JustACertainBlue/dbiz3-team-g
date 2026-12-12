import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Screen 25 (mockup TinNhan) tokens in the desktop override block; the phone rules stay untouched (human decision 21/11).
const css = readFileSync('src/app/messages/chat-v9.css', 'utf8')
const v3 = css.slice(css.indexOf('/* UI v3 screen 25 desktop'))

describe('screen 25 desktop style', () => {
  it('has a desktop-only override block', () => {
    expect(css).toContain('/* UI v3 screen 25 desktop')
    expect(v3).toContain('@media (min-width: 768px)')
  })
  it.each([
    ['own bubble', '#0F3D2A'], ['thread background', '#F8F6F0'], ['selected conversation', '#DCEFE2'], ['border', '#E2DED2'],
    ['unread badge', '#A4452A'], ['system pill border', '#E2DED2'],
  ])('uses the mockup %s colour %s', (_name, colour) => { expect(v3).toContain(colour) })
  it('own bubble corners 10 10 4 10, their bubble 10 10 10 4', () => {
    expect(v3).toContain('border-radius: 10px 10px 4px 10px')
    expect(v3).toContain('border-radius: 10px 10px 10px 4px')
  })
  it('does not touch the existing phone media rules', () => {
    expect(css.slice(0, css.indexOf('/* UI v3 screen 25 desktop'))).toContain('@media (max-width: 767px)')
  })
})

describe('screen 25 list and header markup (mockup TinNhan)', () => {
  const page = readFileSync('src/app/messages/page.tsx', 'utf8')
  it('the list starts with a search box filtering by name or experience', () => {
    expect(page).toContain('placeholder="Tìm công ty hoặc trải nghiệm"')
    expect(page).toContain('filterChats(chats, query)')
    expect(page).toContain('className="ch9-search"')
  })
  it('a list item: organization + date, the experience, then the last message preview (H19, design 10, was H7 two lines)', () => {
    expect(page).toContain('className="ch9-item__exp"')
    expect(page).toContain('listTime(chat.last_message_at, now)')
    expect(page).toContain('listPreview(chat)')
  })
  it('the thread header shows the experience name only (H7, design 07/12)', () => {
    expect(page).not.toContain('Trải nghiệm: ')
    expect(page).toContain('selected.experience_name')
  })
  it('the old "N hội thoại" counter is gone; the "Tin nhắn" title is visible again above the search (H19, design 10)', () => {
    expect(page).not.toContain('className="ch9-count"')
    expect(page).toContain('<h1 className="ch9-list__title">Tin nhắn</h1>')
  })
})

describe('screen 25 header has no Đóng hội thoại / Đặt chỗ / Lịch button', () => {
  const page = readFileSync('src/app/messages/page.tsx', 'utf8')
  const header = page.slice(page.indexOf('<header className="ch9-head">'), page.indexOf('</header>'))
  it('the header renders action links only (no close button)', () => {
    expect(header).toContain('ch9-actions')
    expect(header).not.toContain('setCloseOpen(true)')
    for (const label of ['Đóng hội thoại', '>Đặt chỗ<', '>Lịch<']) expect(header).not.toContain(label)
  })
  it('the request card keeps its own "Tạo đặt chỗ từ yêu cầu" button for the Provider', () => {
    expect(page).toContain('Tạo đặt chỗ từ yêu cầu')
  })
})

describe('request card rows (screen 25)', () => {
  const page = readFileSync('src/app/messages/page.tsx', 'utf8')
  // H19 (design 11, decision Q5): the rows come from requestCardView ("Ngày mong muốn" = date · HH:mm–HH:mm; "Ghi chú" only
  // when there is a note, tested in h19-booking-event-card.test.ts); the page renders them as <dt>/<dd> pairs.
  it('renders the request card rows from requestCardView as <dt>/<dd> pairs', () => {
    expect(page).toContain('requestCardView(card, message.sender_name, own)')
    expect(page).toMatch(/view\.rows\.map\(row => <Fragment key=\{row\.label\}><dt>\{row\.label\}<\/dt>/)
  })
})

describe('the close-chat dialog UI is gone from the messages page (21/11); the close API stays', () => {
  const page = readFileSync('src/app/messages/page.tsx', 'utf8')
  it('no state, handler, request or dialog for closing a chat', () => {
    for (const token of ['closeOpen', 'setCloseOpen', 'closeReason', 'confirmClose', '/close`', 'aria-label="Đóng hội thoại"', 'closeReasonState', 'ch9-notice']) expect(page).not.toContain(token)
  })
  it('the read-only notice of an already Closed chat and the attach dialog remain', () => {
    expect(page).toContain('closedNotice')
    expect(page).toContain('aria-label="Đính kèm tài liệu"')
  })
  it('the close API route is untouched', () => {
    expect(existsSync('src/app/api/iac/chats/[id]/close/route.ts')).toBe(true)
  })
})
