'use client'

// PRF128 Sửa hồ sơ xưởng (US-4, FR-004), laid out as the design of 07/12/2026 (01-sua-ho-so-xuong). Every field comes from the API;
// Save sends only the changed fields (decision Q1 2026-11-04). Files are uploaded privately and attached to the editable version on Save.
// Xưởng D1/D2 behaviour is kept: the 7 starred fields, no AI refine here, parking note, founding year, highlights, show-on-profile switches.
// Hours: one range per weekday is shown; further ranges of a day stay in the data and are saved unchanged.

import UploadProgress from '@/app/provider/v3/UploadProgress'
import { useHydrated } from '@/app/provider/v3/useHydrated'
import React, { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronLeft, FileText } from 'lucide-react'
import Select from '@/app/ui-v3/Select'
import IconButton from '@/app/ui-v3/IconButton'
import AddButton from '@/app/ui-v3/AddButton'
import RemoveButton from '@/app/ui-v3/RemoveButton'
import SectionHeading from '@/app/ui-v3/SectionHeading'
import Switch from '@/app/ui-v3/Switch'
import HighlightsField from '@/app/ui-v3/HighlightsField'
import ExtraInfoField from '@/app/ui-v3/ExtraInfoField'
import FaqField from '@/app/ui-v3/FaqField'
import useLeaveGuard from '@/app/ui-v3/useLeaveGuard'
import { useToast } from '@/app/ui-v3/Toast'
import { readSessionContext } from '@/lib/auth/client-session'
import {
  HIGHLIGHT_ROWS,
  PROVIDER_CRAFT_OPTIONS,
  WEEKDAY_LABELS,
  buildProviderPatch,
  buildVisibilityPatch,
  countChanges,
  dayRow,
  highlightsError,
  profileToForm,
  setDayOpen,
  setDayTime,
  type ProviderEditForm,
  type ProviderProfileForForm,
} from '@/lib/prf/provider-edit-form'
import { craftLabel } from '@/lib/explore/vocabulary'
import { PROVIDER_EXTRA_SUGGESTIONS, extraInfoError } from '@/lib/prf/extra-info'
import { PROVIDER_FAQ_SUGGESTIONS, faqError } from '@/lib/prf/faq'
import { MAX_FILES_PER_UPLOAD, uploadBatch } from '@/lib/prf/upload-batch'
import { formError } from '@/lib/prf/user-message'
import { variantSrc, variantSrcSet } from '@/lib/prf/media-urls'
import { FORM_PHOTO_SIZES } from '@/app/explore/v3/image-sizes'
import { CRAFT_NAME_MAX, CRAFT_NAME_TEXT } from '@/lib/prf/craft-name'
import StatusBadge from '@/app/components/StatusBadge'
import './edit-profile.css'

const EMPTY_FORM: ProviderEditForm = {
  business_name: '', craft_type: '', craft_name: '', business_registration: '', location_address: '',
  general_description: '', artisan_names: '', phone_number: '', business_email: '',
  extra_info: [], faq: [], founded_year: '', operating_hours: [],
  highlights: Array.from({ length: HIGHLIGHT_ROWS }, () => ({ title: '', sub: '' })),
}

type FromExperiences = NonNullable<ProviderProfileForForm['from_experiences']>
interface Switchable { experience_id: string; name: string; duration_minutes?: number; max_participants?: number; image_url?: string | null }
interface Photo { file_id: string; category: string; url?: string }
interface Certificate { file_id: string; file_name: string; url: string; available?: boolean }

// The 7 fields the server needs before a profile can be sent for review (src/lib/prf/provider-completion.ts).
const RequiredMark = () => <span className="xe-req" aria-hidden="true"> *</span>
const PHOTO_GROUPS: Array<[string, string]> = [['Activity', 'Hoạt động'], ['Space', 'Không gian'], ['Product', 'Sản phẩm']]
const DAYS = [1, 2, 3, 4, 5, 6, 7]
const MEDIA_URL = (fileId: string) => `/api/prf/media/${fileId}`

export default function EditProviderProfilePage({
  params,
}: {
  params: { providerId: string }
}) {
  const toast = useToast()
  const router = useRouter()
  const [initial, setInitial] = useState<ProviderEditForm>(EMPTY_FORM)
  const [formData, setFormData] = useState<ProviderEditForm>(EMPTY_FORM)
  const [authorized, setAuthorized] = useState<boolean | null>(null)
  const [status, setStatus] = useState<string>('')
  // PQ-08 (test chéo 20/12): the UBND comment of the revision that needs changes, shown where the workshop makes them.
  const [revisionComment, setRevisionComment] = useState('')
  const [loading, setLoading] = useState(true)
  const hydrated = useHydrated()
  const [saving, setSaving] = useState(false)
  const [certificate, setCertificate] = useState<Certificate | null>(null)
  const [initialCertificate, setInitialCertificate] = useState('')
  const [media, setMedia] = useState<Photo[]>([])
  const [initialMedia, setInitialMedia] = useState('[]')
  const [editorialCraft, setEditorialCraft] = useState('')
  const [fromExperiences, setFromExperiences] = useState<FromExperiences>({ guide_languages: [], suitable_for: [] })
  const [experiences, setExperiences] = useState<Switchable[]>([])
  const [computedHighlights, setComputedHighlights] = useState<Array<{ title: string; sub?: string }>>([])
  const [visibility, setVisibility] = useState<Record<string, boolean>>({})
  const [initialVisibility, setInitialVisibility] = useState<Record<string, boolean>>({})
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  // Shown for every row of "Thông tin thêm" / for "Tên nghề" after a save attempt that was stopped.
  const [showExtraErrors, setShowExtraErrors] = useState(false)
  const [craftNameError, setCraftNameError] = useState('')
  // Same for "Câu hỏi thường gặp" (H15).
  const [showFaqErrors, setShowFaqErrors] = useState(false)
  const [dropping, setDropping] = useState(false)
  const photoInput = useRef<HTMLInputElement>(null)
  const certificateInput = useRef<HTMLInputElement>(null)
  const dragFrom = useRef<number | null>(null)
  const saveAgain = useRef<() => void>(() => {})

  useEffect(() => {
    async function load() {
      try {
        const session = await readSessionContext()
        const canEdit = session.role === 'Local_Provider' && session.providerId === params.providerId && !session.mustChangePassword // a temporary-password session is a guest here
        setAuthorized(canEdit)
        if (!canEdit) return
        const [profileRes, scheduleRes] = await Promise.all([
          fetch(`/api/prf/provider/${params.providerId}`),
          fetch(`/api/bkg/providers/${params.providerId}/schedule`),
        ])
        if (!profileRes.ok) {
          toast.error('Chưa tải được hồ sơ', { detail: 'Không tải được hồ sơ Provider.' })
          return
        }
        const profile = await profileRes.json()
        const schedule = scheduleRes.ok ? await scheduleRes.json() : null
        const form = profileToForm(profile, schedule?.data?.operating_hours)
        setCertificate(profile.business_registration_certificate || null); setInitialCertificate(profile.business_registration_certificate?.file_id || '')
        const photos: Photo[] = (profile.profile_images || []).map((item: Photo) => ({ ...item, url: MEDIA_URL(item.file_id) }))
        setMedia(photos); setInitialMedia(JSON.stringify(photos))
        setEditorialCraft(profile.village_editorial_craft || '')
        if (profile.from_experiences) setFromExperiences(profile.from_experiences)
        setComputedHighlights(profile.computed_highlights || [])
        const list = (profile.experience_switches || []) as Array<Switchable & { show_on_profile?: boolean }>
        setExperiences(list)
        const shown = Object.fromEntries(list.map(item => [item.experience_id, item.show_on_profile !== false]))
        setVisibility(shown); setInitialVisibility(shown)
        setInitial(form)
        setFormData(form)
        setStatus(profile.verification_status || '')
        setRevisionComment(typeof profile.revision_comments === 'string' ? profile.revision_comments : '')
      } catch {
        toast.error('Chưa tải được hồ sơ', { detail: 'Lỗi kết nối khi tải hồ sơ.' })
      } finally {
        setLoading(false)
      }
    }
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.providerId])

  const visibilityPatch = buildVisibilityPatch(initialVisibility, visibility)
  const changes = countChanges(initial, { ...formData, founded_year: formData.founded_year.trim() }, {
    media: JSON.stringify(media) !== initialMedia,
    certificate: Boolean(certificate && certificate.file_id !== initialCertificate),
    visibility: Boolean(visibilityPatch),
  })
  const { leaveDialog, navigate } = useLeaveGuard(changes > 0)

  if (!loading && authorized === false) {
    return <main className="prf-container" style={{ padding: '3rem' }}><h1>403 · Không có quyền chỉnh sửa</h1><p>Chỉ chủ sở hữu Local Provider mới được sửa hồ sơ này.</p><Link href={`/provider/${params.providerId}`}>← Xem hồ sơ</Link></main>
  }

  const set = (field: keyof ProviderEditForm, value: string) => setFormData(prev => ({ ...prev, [field]: value }))
  const failure = (reason: string, retry?: () => void) => toast.error('Chưa lưu được thay đổi', { detail: reason, onRetry: retry })

  async function upload(file: File, isCertificate: boolean) {
    const body = new FormData(); body.set('file', file); body.set('provider_id', params.providerId); if (isCertificate) body.set('purpose', 'certificate')
    const response = await fetch('/api/prf/media', { method: 'POST', body })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error)
    if (isCertificate) setCertificate({ ...result, available: true })
    else setMedia(current => [...current, { file_id: result.file_id, category: 'Activity', url: result.url }])
  }
  async function uploadFiles(files: FileList | File[] | null | undefined, isCertificate = false) {
    const list = Array.from(files ?? []).slice(0, isCertificate ? 1 : undefined)
    if (!list.length) return
    setUploading(true)
    const total = Math.min(list.length, MAX_FILES_PER_UPLOAD)
    // The photos that are accepted stay; each refused one is named with its reason.
    try {
      const failures = await uploadBatch(list, file => upload(file, isCertificate), done => { if (!isCertificate) setProgress({ done, total }) }, MAX_FILES_PER_UPLOAD)
      if (failures.length) toast.error('Chưa tải lên được tệp', { detail: failures.join(' ') })
    } finally { setUploading(false); setProgress(null) }
  }
  const movePhoto = (from: number, to: number) => setMedia(current => {
    if (from === to || from < 0 || to < 0 || from >= current.length || to >= current.length) return current
    const next = [...current]; const [item] = next.splice(from, 1); next.splice(to, 0, item); return next
  })


  async function save() {
    if (formData.founded_year.trim() !== '' && !/^\d{4}$/.test(formData.founded_year.trim())) {
      failure('Năm thành lập gồm 4 chữ số, ví dụ 1965.')
      return
    }
    // "Tên nghề" must be filled for "Nghề khác" once the craft group or the name was touched (an old profile is not forced to fill it for other edits).
    const craftTouched = formData.craft_type !== initial.craft_type || formData.craft_name !== initial.craft_name
    if (formData.craft_type === 'Other' && craftTouched && !formData.craft_name.trim()) { setCraftNameError(CRAFT_NAME_TEXT.missing); return }
    if (extraInfoError(formData.extra_info) || faqError(formData.faq)) { setShowExtraErrors(true); setShowFaqErrors(true); return }
    const highlightProblem = highlightsError(formData.highlights)
    if (highlightProblem) {
      failure(highlightProblem)
      return
    }
    const patch = buildProviderPatch(initial, { ...formData, founded_year: formData.founded_year.trim() })
    if (visibilityPatch) patch.experience_visibility = visibilityPatch
    if (certificate && certificate.file_id !== initialCertificate) patch.certificate_file_id = certificate.file_id
    if (JSON.stringify(media) !== initialMedia) patch.profile_images = media.map(({ file_id, category }) => ({ file_id, category }))
    if (Object.keys(patch).length === 0) return
    setSaving(true)
    try {
      const res = await fetch(`/api/prf/provider/${params.providerId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      const data = await res.json()
      if (res.ok) {
        setInitial({ ...formData, founded_year: formData.founded_year.trim() }); setInitialCertificate(certificate?.file_id || ''); setInitialMedia(JSON.stringify(media)); setInitialVisibility(visibility)
        if (data.new_version_pending) {
          setRevisionComment('') // the save sends the revision back to UBND
          toast.success('Đã lưu thay đổi', 'Thay đổi nằm trong bản chờ UBND duyệt; trang công khai vẫn hiện bản cũ.')
        } else {
          setStatus(data.verification_status)
          toast.success('Đã lưu thay đổi', 'Trang xưởng đã cập nhật.')
        }
        router.refresh() // H18: the preview fetches the page again, not the client router cache
      } else {
        failure(formError(data.error, data.issues, 'Lỗi khi lưu hồ sơ.'), () => saveAgain.current())
      }
    } catch {
      failure('Kết nối bị gián đoạn. Nội dung bạn nhập vẫn còn trên trang.', () => saveAgain.current())
    } finally {
      setSaving(false)
    }
  }
  saveAgain.current = () => { void save() }
  const handleSubmit = (e: React.FormEvent) => { e.preventDefault(); void save() }

  if (loading) {
    return (
      <div className="prf128" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '80vh' }}>
        <p style={{ fontWeight: 700, color: '#4b5563' }}>Đang tải hồ sơ…</p>
      </div>
    )
  }

  const field = (label: React.ReactNode, name: keyof ProviderEditForm, placeholder?: string, inputMode?: 'numeric') => (
    <label className="xe-field">
      <span className="xe-lb">{label}</span>
      <input id={`prf128-${name}`} type="text" className="xe-in" inputMode={inputMode} placeholder={placeholder}
        value={formData[name] as string} onChange={e => set(name, e.target.value)} />
    </label>
  )

  const knownCraft = PROVIDER_CRAFT_OPTIONS.some(option => option.value === formData.craft_type)
  const languages = fromExperiences.guide_languages.join(', ')
  const addPhoto = <AddButton onClick={() => photoInput.current?.click()} disabled={uploading}>Thêm ảnh</AddButton>
  // No experience yet: the block offers "+ Thêm trải nghiệm" (the new-experience form); with experiences the heading has no action.
  const addExperience = experiences.length === 0
    ? <AddButton onClick={() => navigate(`/provider/${params.providerId}/experiences/new`)}>Thêm trải nghiệm</AddButton>
    : undefined
  const hasFiles = (event: React.DragEvent) => Array.from(event.dataTransfer.types).includes('Files')

  return (
    <div className="prf128">
      <form method="post" onSubmit={handleSubmit}>
        <div className="xe-main">
          <div className="xe-head">
            <Link href={`/provider/${params.providerId}`} className="xe-back"><ChevronLeft aria-hidden="true" size={18} strokeWidth={1.8} />Hồ sơ xưởng</Link>
            <div className="xe-title">
              <h1 className="xe-h1">Sửa hồ sơ xưởng</h1>
              {status ? <StatusBadge family="provider" status={status} /> : <span>Chưa có hồ sơ</span>}
            </div>
            <p className="xe-note">Đổi tên xưởng, nhóm nghề, tên nghề hoặc số đăng ký kinh doanh thì bản sửa chờ UBND duyệt.</p>
            {revisionComment && <p className="xe-revision"><strong>UBND yêu cầu bổ sung:</strong> {revisionComment}</p>}
          </div>

          <section className="xe-card">
            <SectionHeading>Thông tin xưởng</SectionHeading>
            <div className="xe-grid2">
              {field(<>Tên xưởng <RequiredMark /></>, 'business_name')}
              <div className="xe-field">
                <label className="xe-lb" htmlFor="prf128-craft_type">
                  <span>Nhóm nghề <RequiredMark /></span>
                  {editorialCraft && <span className="xe-lb__side">Trang công khai: {editorialCraft}</span>}
                </label>
                <Select id="prf128-craft_type" value={formData.craft_type} onChange={e => { set('craft_type', e.target.value); setCraftNameError('') }}>
                  {!knownCraft && <option value={formData.craft_type}>{formData.craft_type ? craftLabel(formData.craft_type) : '—'}</option>}
                  {PROVIDER_CRAFT_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </Select>
                {formData.craft_type === 'Other' && <>
                  <input id="prf128-craft_name" type="text" className={`xe-in${craftNameError ? ' xe-in--bad' : ''}`} aria-label="Tên nghề" placeholder="Nhập tên nghề, VD Đan mây tre" maxLength={CRAFT_NAME_MAX}
                    aria-invalid={Boolean(craftNameError)} value={formData.craft_name} onChange={e => { set('craft_name', e.target.value); setCraftNameError('') }} />
                  {craftNameError && <span className="xe-err" role="alert">{craftNameError}</span>}
                </>}
              </div>
              {field(<>Số đăng ký kinh doanh <RequiredMark /></>, 'business_registration')}
              {field('Nghệ nhân', 'artisan_names', 'Nhiều người thì cách nhau bằng dấu phẩy')}
            </div>
            <label className="xe-field">
              <span className="xe-lb">Giới thiệu xưởng<span className="xe-lb__side">{formData.general_description.length}/1000</span></span>
              <textarea id="prf128-general_description" rows={3} maxLength={1000} className="xe-ta" value={formData.general_description} onChange={e => set('general_description', e.target.value)} />
            </label>
          </section>

          <section className={`xe-card${dropping ? ' xe-drop--over' : ''}`}
            onDragOver={event => { if (hasFiles(event)) { event.preventDefault(); setDropping(true) } }}
            onDragLeave={() => setDropping(false)}
            onDrop={event => { setDropping(false); if (hasFiles(event)) { event.preventDefault(); if (!uploading) void uploadFiles(event.dataTransfer.files) } }}>
            <SectionHeading action={addPhoto}>Ảnh xưởng</SectionHeading>
            <input ref={photoInput} type="file" multiple className="xe-hidden" tabIndex={-1} aria-hidden="true" accept="image/jpeg,image/png,image/webp"
              onChange={event => { void uploadFiles(event.target.files); event.target.value = '' }} />
            <UploadProgress progress={progress} />
            {media.length > 0 && <div className="xe-photos">
              {media.map((image, index) => (
                <div key={image.file_id} className="xe-photo" draggable
                  onDragStart={event => { dragFrom.current = index; event.dataTransfer.effectAllowed = 'move' }}
                  onDragEnd={() => { dragFrom.current = null }}
                  onDragOver={event => { if (dragFrom.current !== null) event.preventDefault() }}
                  onDrop={event => { if (dragFrom.current === null) return; event.preventDefault(); event.stopPropagation(); movePhoto(dragFrom.current, index); dragFrom.current = null }}>
                  {image.url && <img src={image.url} srcSet={variantSrcSet(image.url) ?? undefined} sizes={FORM_PHOTO_SIZES} decoding="async" alt={`Ảnh xưởng ${index + 1}`} draggable={false} onError={event => { event.currentTarget.style.display = 'none' }} />}
                  {index === 0 && <span className="xe-photo__cover">Ảnh bìa</span>}
                  <RemoveButton variant="onImage" label="Xoá ảnh" onClick={() => setMedia(current => current.filter((_, i) => i !== index))} />
                  <span className="xe-photo__group">
                    <Select size="sm" aria-label="Nhóm ảnh" value={image.category} onChange={event => setMedia(current => current.map((row, i) => i === index ? { ...row, category: event.target.value } : row))}>
                      {PHOTO_GROUPS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </Select>
                  </span>
                </div>
              ))}
            </div>}
            <p className="xe-hint">JPEG, PNG hoặc WEBP, tối thiểu 1280×720. Bấm + hoặc kéo thả ảnh vào đây; kéo để đổi thứ tự, ảnh đầu là ảnh bìa.</p>
            <div className="xe-file">
              <FileText aria-hidden="true" size={22} strokeWidth={1.8} />
              <div className="xe-file__txt">
                <span className="xe-file__name">Giấy đăng ký kinh doanh <RequiredMark /></span>
                <span className="xe-file__sub">
                  {certificate && (certificate.available === false
                    ? <>{certificate.file_name} · </>
                    : <><a href={certificate.url}>{certificate.file_name}</a> · </>)}
                  chỉ UBND xem
                  {certificate?.available === false && <> <span className="xe-tag">Chưa có file gốc</span></>}
                </span>
              </div>
              <IconButton icon="upload" label="Tải lên giấy đăng ký mới" disabled={uploading} onClick={() => certificateInput.current?.click()} />
              <input ref={certificateInput} type="file" className="xe-hidden" tabIndex={-1} aria-hidden="true" accept=".pdf,.jpg,.jpeg,.png"
                onChange={event => { void uploadFiles(event.target.files, true); event.target.value = '' }} />
            </div>
          </section>

          <section className="xe-card">
            <HighlightsField title="Điểm nổi bật của xưởng" items={formData.highlights} prefill={computedHighlights.map(item => ({ title: item.title, sub: item.sub ?? '' }))}
              onChange={highlights => setFormData(prev => ({ ...prev, highlights }))} />
          </section>

          <section className="xe-card">
            <SectionHeading action={addExperience}>Trải nghiệm trên trang xưởng</SectionHeading>
            {experiences.map(item => (
              <div key={item.experience_id} className="xe-exp">
                <span className="xe-exp__thumb">{item.image_url && <img src={variantSrc(item.image_url, 400)} loading="lazy" decoding="async" alt="" onError={event => { event.currentTarget.style.display = 'none' }} />}</span>
                <div className="xe-exp__txt">
                  <strong>{item.name}</strong>
                  {item.duration_minutes ? <span>{item.duration_minutes} phút · tối đa {item.max_participants} khách/ca</span> : null}
                </div>
                <span className="xe-exp__show">Hiện</span>
                <Switch checked={visibility[item.experience_id] !== false} label={`Hiện ${item.name} trên trang xưởng`}
                  onChange={checked => setVisibility(prev => ({ ...prev, [item.experience_id]: checked }))} />
                <IconButton href={`/provider/${params.providerId}/experiences/${item.experience_id}/edit`} icon="edit" label="Sửa trải nghiệm" />
              </div>
            ))}
            <div className="xe-together">
              <div className="xe-together__head"><span>Xưởng hợp với</span><span className="xe-tag">Tự tổng hợp</span></div>
              {fromExperiences.suitable_for.length > 0 && <div className="xe-chips">{fromExperiences.suitable_for.map(term => <span key={term} className="xe-chip">{term}</span>)}</div>}
              <p className="xe-hint">Hiện trên trang xưởng, gộp từ mục “Rất hợp cho” của các trải nghiệm đang hiện. Muốn đổi thì bấm icon sửa ở trải nghiệm phía trên.</p>
            </div>
          </section>

          <section className="xe-card">
            <SectionHeading>Giờ nhận đoàn</SectionHeading>
            <div className="xe-days">
              {DAYS.map(day => {
                const row = dayRow(formData.operating_hours, day)
                const name = WEEKDAY_LABELS[day]
                return (
                  <div key={day} className="xe-day">
                    <span className="xe-day__name">{name}</span>
                    <Switch checked={Boolean(row)} label={`Mở cửa ${name}`} onChange={open => setFormData(prev => ({ ...prev, operating_hours: setDayOpen(prev.operating_hours, day, open, initial.operating_hours) }))} />
                    {row
                      ? <span className="xe-range">
                        <input type="time" className="xe-in xe-time" aria-label="Từ giờ" value={row.local_start} onChange={e => setFormData(prev => ({ ...prev, operating_hours: setDayTime(prev.operating_hours, day, 'local_start', e.target.value) }))} />
                        –
                        <input type="time" className="xe-in xe-time" aria-label="Đến giờ" value={row.local_end} onChange={e => setFormData(prev => ({ ...prev, operating_hours: setDayTime(prev.operating_hours, day, 'local_end', e.target.value) }))} />
                      </span>
                      : <span className="xe-day__off">Nghỉ</span>}
                  </div>
                )
              })}
            </div>
          </section>

          <section className="xe-card">
            <SectionHeading>Thông tin & liên hệ</SectionHeading>
            {field(<>Địa chỉ <RequiredMark /></>, 'location_address')}
            <div className="xe-grid3">
              {field(<>Điện thoại <RequiredMark /></>, 'phone_number')}
              {field(<>Email <RequiredMark /></>, 'business_email')}
              {field('Năm thành lập', 'founded_year', 'VD 1965', 'numeric')}
            </div>
            <div className="xe-extra-wrap">
              <ExtraInfoField idPrefix="prf128-extra" items={formData.extra_info} suggestions={PROVIDER_EXTRA_SUGGESTIONS} labelExample="Đỗ xe" showErrors={showExtraErrors}
                onChange={rows => setFormData(prev => ({ ...prev, extra_info: rows }))} />
            </div>
            <div className="xe-sync"><span className="xe-lb">Từ các trải nghiệm</span><span className="xe-tag">Tự tổng hợp</span></div>
            <div className="xe-grid2">
              <div className="xe-fact"><span>Sức chứa</span><strong>{fromExperiences.capacity ? `${fromExperiences.capacity} khách mỗi ca` : '—'}</strong></div>
              <div className="xe-fact"><span>Ngôn ngữ hướng dẫn</span><strong>{languages || '—'}</strong></div>
            </div>
          </section>

          <section className="xe-card" aria-label="Câu hỏi thường gặp">
            <FaqField idPrefix="prf128-faq" items={formData.faq} suggestions={PROVIDER_FAQ_SUGGESTIONS} target="xưởng" showErrors={showFaqErrors}
              onChange={rows => setFormData(prev => ({ ...prev, faq: rows }))} />
          </section>
        </div>

        <div className="xe-bar">
          <div className="xe-bar__in">
            {changes > 0 && <span className="xe-bar__count">Có {changes} thay đổi chưa lưu</span>}
            <Link href={`/provider/${params.providerId}`} className="xe-btn xe-btn--ghost">Huỷ</Link>
            <button type="submit" disabled={saving || uploading || !hydrated || changes === 0} className="xe-btn xe-btn--main">
              {saving ? 'Đang lưu…' : 'Lưu hồ sơ'}
            </button>
          </div>
        </div>
      </form>
      {leaveDialog}
    </div>
  )
}
