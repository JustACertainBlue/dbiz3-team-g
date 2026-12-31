// Phone navigation (approved mobile mockup, 01/01): the bottom tabs of each role and what the top bar shows per page.
// Phones only (< 768 px, styles in src/app/mobile-app.css); the shared header of nav-model.ts serves wider screens.
import type { SessionContext } from '@/lib/auth/session'
import { headerVariant } from './nav-model'

export type TabIcon = 'explore' | 'bookings' | 'ai' | 'messages' | 'account' | 'home' | 'experiences' | 'villages' | 'login' | 'review'
export interface MobileTab { href: string; label: string; icon: TabIcon; /** Path prefixes that select this tab. */ active: string[] }

export function mobileTabs(session: SessionContext | null): MobileTab[] {
  // A temporary password allows only /account/change-password: the shared header and its menu stay in charge.
  if (session?.authenticated && session.mustChangePassword) return []
  const variant = headerVariant(session)
  const messages: MobileTab = { href: '/messages', label: 'Tin nhắn', icon: 'messages', active: ['/messages'] }
  if (variant === 'guest') return [
    { href: '/explore', label: 'Khám phá', icon: 'explore', active: ['/explore'] },
    { href: '/villages', label: 'Làng nghề', icon: 'villages', active: ['/villages', '/village'] },
    { href: '/login', label: 'Đăng nhập', icon: 'login', active: ['/login'] },
  ]
  if (variant === 'admin') {
    const review = session!.adminType === 'UBND' ? '/admin/providers' : '/admin/agencies'
    return [
      { href: '/admin', label: 'Tổng quan', icon: 'home', active: ['=/admin'] },
      { href: review, label: 'Duyệt hồ sơ', icon: 'review', active: ['/admin/providers', '/admin/agencies'] },
      { href: '/admin/users', label: 'Tài khoản', icon: 'account', active: ['/admin/users', '/admin/create-account'] },
    ]
  }
  if (variant === 'provider') {
    if (!session!.providerId) return []
    const base = `/provider/${session!.providerId}`
    return [
      { href: `${base}/dashboard`, label: 'Tổng quan', icon: 'home', active: [`${base}/dashboard`] },
      { href: `${base}/bookings`, label: 'Đặt chỗ', icon: 'bookings', active: [`${base}/bookings`] },
      { href: `${base}/experiences`, label: 'Trải nghiệm', icon: 'experiences', active: [`${base}/experiences`] },
      messages,
      { href: '/account', label: 'Tài khoản', icon: 'account', active: ['/account', `=${base}`, `${base}/edit`] },
    ]
  }
  if (!session!.agencyId) return []
  const base = `/agency/${session!.agencyId}`
  return [
    { href: '/explore', label: 'Khám phá', icon: 'explore', active: ['/explore', '/villages', '/village'] },
    { href: `${base}/bookings`, label: 'Đặt chỗ', icon: 'bookings', active: [`${base}/bookings`, `${base}/schedule`] },
    { href: '/ai-matching', label: 'Ghép tour AI', icon: 'ai', active: ['/ai-matching'] },
    messages,
    { href: '/account', label: 'Tài khoản', icon: 'account', active: ['/account', `=${base}`, `${base}/edit`] },
  ]
}

const under = (pathname: string, prefix: string) =>
  prefix.startsWith('=') ? pathname === prefix.slice(1) : pathname === prefix || pathname.startsWith(`${prefix}/`)

export const activeTab = (tabs: MobileTab[], pathname: string) => tabs.find(tab => tab.active.some(prefix => under(pathname, prefix)))?.href

export type TopAction = 'search' | 'list' | 'calendar' | 'create' | 'chat' | 'login' | 'avatar'
export interface MobilePage {
  /** bar: green bar with the title. brand: the product name. own: the page draws its own top. header: the shared header stays. */
  top: 'bar' | 'brand' | 'own' | 'header'
  title?: string
  back?: string
  tabs: boolean
  /** The title is "Chào <name>" when the name is known. */
  greet?: boolean
  actions?: TopAction[]
  createHref?: string; createLabel?: string
  /** The booking this page is about (action "chat"). */
  bookingId?: string; chatLabel?: string
  /** Where the search of the bar goes, with its placeholder. */
  searchPath?: string; searchLabel?: string
}

const SHARED: MobilePage = { top: 'header', tabs: false }

/** What a phone shows around the page. Anything not listed keeps the shared header, without tabs. */
export function mobilePage(pathname: string, session: SessionContext | null, tab?: string | null): MobilePage {
  const tabs = mobileTabs(session)
  if (tabs.length === 0) return SHARED
  const variant = headerVariant(session)
  const parts = pathname.split('/').filter(Boolean)
  // Ghép tour AI keeps its own layout: its composer sits at the bottom of the screen, where the tabs would be.
  if (parts[0] === 'ai-matching') return SHARED
  if (pathname === '/explore') return { top: 'brand', tabs: true, actions: variant === 'guest' ? ['login'] : ['avatar'] }
  if (pathname === '/explore/search') return { top: 'own', tabs: true }
  if (parts[0] === 'explore' && parts[1] === 'experiences' && parts.length === 3) return { top: 'own', tabs: false }
  if (parts[0] === 'explore' && parts[1] === 'providers') {
    return parts[3] === 'schedule' ? { top: 'bar', title: 'Lịch của xưởng', back: `/explore/providers/${parts[2]}`, tabs: false }
      : { top: 'bar', title: 'Hồ sơ xưởng', back: '/explore/search', tabs: false }
  }
  if (pathname === '/villages') return { top: 'bar', title: 'Làng nghề', back: variant === 'guest' ? undefined : '/explore', tabs: true }
  if (parts[0] === 'village') return { top: 'bar', title: 'Làng nghề', back: '/villages', tabs: false }
  if (variant === 'guest') return SHARED
  if (pathname === '/messages') return { top: 'own', tabs: true }
  if (pathname === '/account') return tab === 'password' ? { top: 'bar', title: 'Đổi mật khẩu', back: '/account', tabs: false }
    : { top: 'bar', title: 'Tài khoản', back: variant === 'admin' ? '/admin' : undefined, tabs: true }
  if (variant === 'agency' && parts[0] === 'agency' && parts[1] === session!.agencyId) return agencyPage(parts)
  if (variant === 'provider' && parts[0] === 'provider' && parts[1] === session!.providerId) return providerPage(parts)
  if (variant === 'admin' && parts[0] === 'admin') return adminPage(parts)
  return SHARED
}

function agencyPage(parts: string[]): MobilePage {
  const base = `/agency/${parts[1]}`
  const search = { searchPath: `${base}/bookings`, searchLabel: 'Tìm theo mã đặt chỗ hoặc tên xưởng' }
  if (parts.length === 2) return { top: 'bar', title: 'Doanh nghiệp của tôi', back: '/account', tabs: false }
  if (parts[2] === 'edit') return { top: 'bar', title: 'Sửa thông tin công ty', back: base, tabs: false }
  if (parts[2] === 'schedule') return { top: 'bar', title: 'Lịch', tabs: true, actions: ['search', 'list', 'calendar'], ...search }
  if (parts[2] === 'bookings' && parts.length === 3) return { top: 'bar', title: 'Lịch sử đặt chỗ', tabs: true, actions: ['search', 'list', 'calendar'], ...search }
  if (parts[2] === 'bookings') return { top: 'bar', title: 'Chi tiết đặt chỗ', back: `${base}/bookings`, tabs: false, actions: ['chat'], bookingId: parts[3], chatLabel: 'Nhắn xưởng' }
  return SHARED
}

function providerPage(parts: string[]): MobilePage {
  const base = `/provider/${parts[1]}`
  const newBooking = { createHref: `${base}/bookings/new`, createLabel: 'Tạo đặt chỗ' }
  if (parts.length === 2) return { top: 'bar', title: 'Hồ sơ xưởng', back: '/account', tabs: false }
  if (parts[2] === 'edit') return { top: 'bar', title: 'Sửa hồ sơ xưởng', back: base, tabs: false }
  if (parts[2] === 'dashboard') return { top: 'bar', title: 'Tổng quan', greet: true, tabs: true, actions: ['create'], ...newBooking }
  if (parts[2] === 'bookings') {
    if (parts.length === 3) return { top: 'bar', title: 'Lịch sử đặt chỗ', tabs: true, actions: ['search', 'create'], ...newBooking, searchPath: `${base}/bookings`, searchLabel: 'Tìm đặt chỗ' }
    if (parts[3] === 'new') return { top: 'bar', title: 'Tạo đặt chỗ', back: `${base}/bookings`, tabs: false }
    const detail = `${base}/bookings/${parts[3]}`
    if (parts[4] === 'edit') return { top: 'bar', title: 'Sửa đặt chỗ', back: detail, tabs: false }
    if (parts[4] === 'arrival') return { top: 'bar', title: 'Xác nhận đoàn đã đến', back: detail, tabs: false }
    return { top: 'bar', title: 'Chi tiết đặt chỗ', back: `${base}/bookings`, tabs: false, actions: ['chat'], bookingId: parts[3] }
  }
  if (parts[2] === 'experiences') {
    if (parts.length === 3) return { top: 'bar', title: 'Trải nghiệm', tabs: true, actions: ['create'], createHref: `${base}/experiences/new`, createLabel: 'Thêm trải nghiệm' }
    if (parts[3] === 'new') return { top: 'bar', title: 'Tạo trải nghiệm', back: `${base}/experiences`, tabs: false }
    const detail = `${base}/experiences/${parts[3]}`
    if (parts[4] === 'edit') return { top: 'bar', title: 'Sửa trải nghiệm', back: detail, tabs: false }
    if (parts[4] === 'delete') return { top: 'bar', title: 'Xoá trải nghiệm', back: detail, tabs: false }
    return { top: 'bar', title: 'Xem trước', back: `${base}/experiences`, tabs: false }
  }
  return SHARED
}

function adminPage(parts: string[]): MobilePage {
  const list = `/admin/${parts[1]}`
  if (parts.length === 1) return { top: 'bar', title: 'Tổng quan', tabs: true, actions: ['avatar'] }
  if (parts[1] === 'providers' || parts[1] === 'agencies') return parts.length === 2
    ? { top: 'bar', title: 'Duyệt hồ sơ', tabs: true, actions: ['avatar'] }
    : { top: 'bar', title: parts[1] === 'providers' ? 'Hồ sơ xưởng' : 'Hồ sơ công ty', back: list, tabs: false }
  if (parts[1] === 'users') return parts.length === 2
    ? { top: 'bar', title: 'Quản lý tài khoản', tabs: true, actions: ['avatar'] }
    : { top: 'bar', title: 'Chi tiết tài khoản', back: list, tabs: false }
  if (parts[1] === 'create-account') return { top: 'bar', title: 'Tạo tài khoản', back: '/admin/users', tabs: false }
  return SHARED
}
