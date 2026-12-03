'use client'

// PRF128 Chỉnh sửa hồ sơ xưởng (US-4, FR-004). Every field comes from the API; Save sends only the
// changed fields (decision Q1 2026-11-04: no hard-coded demo values, only FR-004 inputs).
// Files are uploaded privately and attached to the editable Provider version on Save.
// Xưởng D1 (Khánh Linh, 03/12): sections follow the public page (screen 24), sentence-case labels, no AI refine on this page,
// parking note and founding year editable, capacity / languages / "Xưởng hợp với" shown read only (gathered from the experiences).

import { useHydrated } from '@/app/provider/v3/useHydrated'
import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { Trash2 } from 'lucide-react'
import MediaImage from '@/app/components/MediaImage'
import Select from '@/app/ui-v3/Select'
import { readSessionContext } from '@/lib/auth/client-session'
import {
  HIGHLIGHT_ROWS,
  PROVIDER_CRAFT_OPTIONS,
  WEEKDAY_LABELS,
  buildProviderPatch,
  buildVisibilityPatch,
  highlightsError,
  profileToForm,
  type ProviderEditForm,
  type ProviderProfileForForm,
} from '@/lib/prf/provider-edit-form'
import { craftLabel } from '@/lib/explore/vocabulary'
import StatusBadge from '@/app/components/StatusBadge'
import { statusLabel } from '@/lib/status-labels'
import './edit-profile.css'

const EMPTY_FORM: ProviderEditForm = {
  business_name: '', craft_type: '', business_registration: '', location_address: '',
  general_description: '', artisan_names: '', phone_number: '', business_email: '',
  parking_note: '', founded_year: '', operating_hours: [],
  highlights: Array.from({ length: HIGHLIGHT_ROWS }, () => ({ title: '', sub: '' })),
}

type FromExperiences = NonNullable<ProviderProfileForForm['from_experiences']>

// The 7 fields the server needs before a profile can be sent for review (src/lib/prf/provider-completion.ts).
const RequiredMark = () => <span className="p128-req" aria-hidden="true"> *</span>

export default function EditProviderProfilePage({
  params,
}: {
  params: { providerId: string }
}) {
  const [initial, setInitial] = useState<ProviderEditForm>(EMPTY_FORM)
  const [formData, setFormData] = useState<ProviderEditForm>(EMPTY_FORM)
  const [authorized, setAuthorized] = useState<boolean | null>(null)
  const [status, setStatus] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const hydrated = useHydrated()
  const [saving, setSaving] = useState(false)
  const [certificate,setCertificate]=useState<{file_id:string;file_name:string;url:string;available?:boolean}|null>(null)
  const [initialCertificate,setInitialCertificate]=useState('')
  const [media,setMedia]=useState<Array<{file_id:string;category:string;url?:string}>>([])
  const [initialMedia,setInitialMedia]=useState('[]')
  const [editorialCraft, setEditorialCraft] = useState('')
  const [fromExperiences, setFromExperiences] = useState<FromExperiences>({ guide_languages: [], suitable_for: [] })
  const [experiences, setExperiences] = useState<Array<{ experience_id: string; name: string }>>([])
  const [visibility, setVisibility] = useState<Record<string, boolean>>({})
  const [initialVisibility, setInitialVisibility] = useState<Record<string, boolean>>({})
  const [uploading,setUploading]=useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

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
          setMessage({ type: 'error', text: 'Không tải được hồ sơ Provider.' })
          return
        }
        const profile = await profileRes.json()
        const schedule = scheduleRes.ok ? await scheduleRes.json() : null
        const form = profileToForm(profile, schedule?.data?.operating_hours)
        setCertificate(profile.business_registration_certificate || null); setInitialCertificate(profile.business_registration_certificate?.file_id || '')
        const mediaItems=(profile.profile_images||[]).map((item:{file_id:string;category:string})=>({...item,url:`/api/prf/media/${item.file_id}`}));setMedia(mediaItems);setInitialMedia(JSON.stringify(mediaItems))
        setEditorialCraft(profile.village_editorial_craft || '')
        if (profile.from_experiences) setFromExperiences(profile.from_experiences)
        const list = (profile.experience_switches || []) as Array<{ experience_id: string; name: string; show_on_profile?: boolean }>
        setExperiences(list.map(item => ({ experience_id: item.experience_id, name: item.name })))
        const shown = Object.fromEntries(list.map(item => [item.experience_id, item.show_on_profile !== false]))
        setVisibility(shown); setInitialVisibility(shown)
        setInitial(form)
        setFormData(form)
        setStatus(profile.verification_status || '')
      } catch {
        setMessage({ type: 'error', text: 'Lỗi kết nối khi tải hồ sơ.' })
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [params.providerId])

  if (!loading && authorized === false) {
    return <main className="prf-container" style={{ padding: '3rem' }}><h1>403 · Không có quyền chỉnh sửa</h1><p>Chỉ chủ sở hữu Local Provider mới được sửa hồ sơ này.</p><Link href={`/provider/${params.providerId}`}>← Xem hồ sơ</Link></main>
  }

  const set = (field: keyof ProviderEditForm, value: string) => setFormData(prev => ({ ...prev, [field]: value }))

  const setHour = (index: number, field: 'weekday' | 'local_start' | 'local_end', value: string) =>
    setFormData(prev => ({
      ...prev,
      operating_hours: prev.operating_hours.map((row, i) => i === index ? { ...row, [field]: field === 'weekday' ? Number(value) : value } : row),
    }))

  const addHour = () => setFormData(prev => ({ ...prev, operating_hours: [...prev.operating_hours, { weekday: 1, local_start: '08:00', local_end: '17:00' }] }))
  const removeHour = (index: number) => setFormData(prev => ({ ...prev, operating_hours: prev.operating_hours.filter((_, i) => i !== index) }))
  const setHighlight = (index: number, key: 'title' | 'sub', value: string) =>
    setFormData(prev => ({ ...prev, highlights: prev.highlights.map((row, i) => i === index ? { ...row, [key]: value } : row) }))
  const removeHourClick = (index: number) => () => removeHour(index)

  async function upload(file:File|undefined,isCertificate:boolean) {
    if(!file)return
    setUploading(true);setMessage(null)
    try{const body=new FormData();body.set('file',file);body.set('provider_id',params.providerId);if(isCertificate)body.set('purpose','certificate');const response=await fetch('/api/prf/media',{method:'POST',body});const result=await response.json();if(!response.ok)throw new Error(result.error);if(isCertificate)setCertificate({...result,available:true});else setMedia(current=>[...current,{file_id:result.file_id,category:'Activity',url:result.url}])}catch(cause){setMessage({type:'error',text:cause instanceof Error?cause.message:'Không thể tải file.'})}finally{setUploading(false)}
  }
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (formData.founded_year.trim() !== '' && !/^\d{4}$/.test(formData.founded_year.trim())) {
      setMessage({ type: 'error', text: 'Năm thành lập gồm 4 chữ số, ví dụ 1965.' })
      return
    }
    const highlightProblem = highlightsError(formData.highlights)
    if (highlightProblem) {
      setMessage({ type: 'error', text: highlightProblem })
      return
    }
    const patch = buildProviderPatch(initial, { ...formData, founded_year: formData.founded_year.trim() })
    const visibilityPatch = buildVisibilityPatch(initialVisibility, visibility)
    if (visibilityPatch) patch.experience_visibility = visibilityPatch
    if(certificate && certificate.file_id!==initialCertificate)patch.certificate_file_id=certificate.file_id
    if(JSON.stringify(media)!==initialMedia)patch.profile_images=media.map(({file_id,category})=>({file_id,category}))
    if (Object.keys(patch).length === 0) {
      setMessage({ type: 'success', text: 'Không có thay đổi nào để lưu.' })
      return
    }
    setSaving(true)
    setMessage(null)
    try {
      const res = await fetch(`/api/prf/provider/${params.providerId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      const data = await res.json()
      if (res.ok) {
        setInitial({ ...formData, founded_year: formData.founded_year.trim() });setInitialCertificate(certificate?.file_id || '');setInitialMedia(JSON.stringify(media));setInitialVisibility(visibility)
        if (data.new_version_pending) {
          setMessage({
            type: 'success',
            text: `✓ Đã lưu. Bản sửa đổi đang ở trạng thái ${statusLabel('provider', data.verification_status)} chờ UBND thẩm định; phiên bản đã xác minh vẫn hiển thị công khai.`,
          })
        } else {
          setStatus(data.verification_status)
          setMessage({ type: 'success', text: `✓ Lưu thay đổi thành công. Trạng thái: ${statusLabel('provider', data.verification_status)}` })
        }
      } else {
        setMessage({ type: 'error', text: data.error || 'Lỗi khi lưu hồ sơ.' })
      }
    } catch {
      setMessage({ type: 'error', text: 'Lỗi kết nối khi lưu.' })
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="spec-portal prf128" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '80vh' }}>
        <p style={{ fontWeight: 700, color: '#4b5563' }}>Đang tải hồ sơ…</p>
      </div>
    )
  }

  const field = (label: React.ReactNode, name: keyof ProviderEditForm, hint?: string, inputMode?: 'numeric') => (
    <div className="p128-field">
      <label className="spec-form-label" htmlFor={`prf128-${name}`}>{label}</label>
      <input
        id={`prf128-${name}`}
        type="text"
        className="spec-form-input"
        inputMode={inputMode}
        value={formData[name] as string}
        onChange={e => set(name, e.target.value)}
        aria-describedby={hint ? `prf128-${name}-hint` : undefined}
      />
      {hint && <div className="p128-hint" id={`prf128-${name}-hint`}>{hint}</div>}
    </div>
  )

  const knownCraft = PROVIDER_CRAFT_OPTIONS.some(option => option.value === formData.craft_type)
  const languages = fromExperiences.guide_languages.join(', ')

  return (
    <div className="spec-portal prf128">
      <div className="spec-content-wrap">
        <div style={{ marginBottom: '2rem' }}>
          <div className="p128-title">
            <h1 style={{ fontSize: '2.5rem', fontWeight: 800, color: '#111827', margin: 0 }}>
              Chỉnh sửa hồ sơ xưởng
            </h1>
            {status ? <StatusBadge family="provider" status={status} /> : <span>Chưa có hồ sơ</span>}
          </div>
          <p style={{ color: '#6b7280', fontSize: '0.9rem', maxWidth: '800px', margin: 0 }}>
            Tên xưởng, nhóm nghề và số đăng ký kinh doanh là trường trọng yếu: khi hồ sơ đã được xác minh, thay đổi chúng tạo một bản sửa đổi chờ UBND thẩm định, còn phiên bản đã xác minh vẫn hiển thị công khai.
          </p>
          <p className="p128-note" style={{ marginTop: '0.5rem' }}>Các trường có dấu <span className="p128-req" aria-hidden="true">*</span> cần có đủ để hồ sơ được gửi thẩm định.</p>
        </div>

        {message && (
          <div role="status" style={{ padding: '1rem', background: message.type === 'success' ? '#ecfdf5' : '#fef2f2', border: `1px solid ${message.type === 'success' ? '#a7f3d0' : '#fecaca'}`, color: message.type === 'success' ? '#065f46' : '#991b1b', marginBottom: '1.5rem', fontWeight: 600 }}>
            {message.text}
          </div>
        )}

        <form method="post" onSubmit={handleSubmit}>
          <section className="spec-form-section">
            <div className="spec-form-section-header">
              <h2 className="spec-section-num">Thông tin xưởng</h2>
            </div>
            <div className="p128-grid">
              {field(<>Tên xưởng <RequiredMark /></>, 'business_name')}
              <div className="p128-field">
                <label className="spec-form-label" htmlFor="prf128-craft_type">Nhóm nghề <RequiredMark /></label>
                <Select id="prf128-craft_type" value={formData.craft_type} onChange={e => set('craft_type', e.target.value)}>
                  {!knownCraft && <option value={formData.craft_type}>{formData.craft_type ? craftLabel(formData.craft_type) : '—'}</option>}
                  {PROVIDER_CRAFT_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </Select>
                {editorialCraft && <div className="p128-hint">Trang công khai hiện: {editorialCraft}</div>}
              </div>
              {field(<>Số đăng ký kinh doanh <RequiredMark /></>, 'business_registration')}
              {field('Tên nghệ nhân', 'artisan_names', 'Phân cách bằng dấu phẩy.')}
              <div className="p128-wide">
                <label className="spec-form-label" htmlFor="prf128-general_description">Mô tả</label>
                <textarea
                  id="prf128-general_description"
                  rows={4}
                  maxLength={1000}
                  className="spec-form-input"
                  value={formData.general_description}
                  onChange={e => set('general_description', e.target.value)}
                />
              </div>
            </div>
          </section>

          <section className="spec-form-section"><h2>Ảnh và tài liệu</h2><p>File mới chỉ được gắn vào hồ sơ sau khi lưu. Tài liệu đăng ký kinh doanh không hiển thị công khai.</p>{certificate&&<p>{certificate.available===false?<span>{certificate.file_name} — chưa có file gốc</span>:<a href={certificate.url}>{certificate.file_name}</a>}</p>}<label>Giấy đăng ký kinh doanh <RequiredMark /> (PDF/JPEG/PNG, tối đa 10 MB)<input type="file" disabled={uploading} accept=".pdf,.jpg,.jpeg,.png" onChange={event=>{void upload(event.target.files?.[0],true);event.target.value=''}}/></label><label>Ảnh xưởng (JPEG/PNG/WEBP, tối thiểu 1280×720)<input type="file" disabled={uploading} accept="image/jpeg,image/png,image/webp" onChange={event=>{void upload(event.target.files?.[0],false);event.target.value=''}}/></label>{uploading&&<p role="status">Đang tải file…</p>}<div className="provider-media-grid">{media.map((image,index)=><article key={image.file_id}><MediaImage src={image.url} alt={`Ảnh xưởng ${index+1}`}/><label>Nhóm ảnh<Select value={image.category} onChange={event=>setMedia(current=>current.map((row,i)=>i===index?{...row,category:event.target.value}:row))}>{[['Activity','Hoạt động'],['Space','Không gian'],['Product','Sản phẩm']].map(([value,label])=><option key={value} value={value}>{label}</option>)}</Select></label><button type="button" onClick={()=>setMedia(current=>current.filter((_,i)=>i!==index))}>Gỡ khỏi hồ sơ</button></article>)}</div></section>

          <section className="spec-form-section">
            <div className="spec-form-section-header">
              <h2 className="spec-section-num">Điểm nổi bật của xưởng</h2>
            </div>
            <p className="p128-note">Tối đa bốn ô, hiện ở mục "Điểm nổi bật của xưởng" trên trang xưởng. Để trống thì trang tự lấy từ năm thành lập, sức chứa, ngôn ngữ và giờ nhận đoàn.</p>
            {formData.highlights.map((row, index) => (
              <div key={index} className="p128-grid" style={{ marginBottom: '1rem' }}>
                <div className="p128-field">
                  <label className="spec-form-label" htmlFor={`prf128-highlight-${index}-title`}>Tiêu đề {index + 1}</label>
                  <input id={`prf128-highlight-${index}-title`} type="text" maxLength={80} className="spec-form-input" value={row.title} onChange={e => setHighlight(index, 'title', e.target.value)} />
                </div>
                <div className="p128-field">
                  <label className="spec-form-label" htmlFor={`prf128-highlight-${index}-sub`}>Mô tả ngắn {index + 1}</label>
                  <input id={`prf128-highlight-${index}-sub`} type="text" maxLength={160} className="spec-form-input" value={row.sub} onChange={e => setHighlight(index, 'sub', e.target.value)} />
                </div>
              </div>
            ))}
          </section>

          <section className="spec-form-section">
            <div className="spec-form-section-header">
              <h2 className="spec-section-num">Trải nghiệm của xưởng</h2>
            </div>
            <p className="p128-note">Lấy từ các trải nghiệm của xưởng. Muốn đổi, sửa trong từng trải nghiệm.</p>
            <h3 className="spec-form-label">Xưởng hợp với</h3>
            {fromExperiences.suitable_for.length > 0
              ? <ul className="p128-chips">{fromExperiences.suitable_for.map(term => <li key={term} className="p128-chip">{term}</li>)}</ul>
              : <p className="p128-hint">Chưa có trải nghiệm nào ghi đối tượng phù hợp.</p>}
            <h3 className="spec-form-label">Trải nghiệm hiện trên trang xưởng</h3>
            <p className="p128-note">Chỉ ẩn trên trang xưởng. Khám phá, trang làng và gợi ý AI vẫn hiện trải nghiệm. Sửa chi tiết ở từng trải nghiệm.</p>
            {experiences.length === 0
              ? <p className="p128-hint">Xưởng chưa có trải nghiệm nào.</p>
              : <ul className="p128-switches">{experiences.map(item => (
                <li key={item.experience_id}>
                  <label>
                    <input type="checkbox" checked={visibility[item.experience_id] !== false} onChange={e => setVisibility(prev => ({ ...prev, [item.experience_id]: e.target.checked }))} />
                    <span>{item.name}</span><span className="p128-hint"> · Hiện trên trang xưởng</span>
                  </label>
                </li>
              ))}</ul>}
            {/* #218, screen-spec-PRF128 §3 #18 / §5 #4: Manage Experiences → EXP067 */}
            <Link href={`/provider/${params.providerId}/experiences`} className="spec-btn-white">
              Quản lý trải nghiệm
            </Link>
          </section>

          <section className="spec-form-section">
            <div className="spec-form-section-header">
              <h2 className="spec-section-num">Giờ hoạt động hằng tuần</h2>
              <button type="button" className="spec-btn-white" style={{ fontSize: '0.8rem' }} onClick={addHour}>
                + Thêm khung giờ
              </button>
            </div>
            {formData.operating_hours.length === 0 && (
              <p style={{ fontSize: '0.85rem', color: '#6b7280' }}>Chưa có giờ mở cửa.</p>
            )}
            {formData.operating_hours.map((row, index) => (
              <div key={index} className="p128-hours-row">
                <div>
                  <label className="spec-form-label" htmlFor={`prf128-hours-${index}-weekday`}>Ngày trong tuần</label>
                  <Select id={`prf128-hours-${index}-weekday`} value={row.weekday} onChange={e => setHour(index, 'weekday', e.target.value)}>
                    {Object.entries(WEEKDAY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </Select>
                </div>
                <div>
                  <label className="spec-form-label" htmlFor={`prf128-hours-${index}-start`}>Từ giờ</label>
                  <input id={`prf128-hours-${index}-start`} type="time" className="spec-form-input" value={row.local_start} onChange={e => setHour(index, 'local_start', e.target.value)} />
                </div>
                <div>
                  <label className="spec-form-label" htmlFor={`prf128-hours-${index}-end`}>Đến giờ</label>
                  <input id={`prf128-hours-${index}-end`} type="time" className="spec-form-input" value={row.local_end} onChange={e => setHour(index, 'local_end', e.target.value)} />
                </div>
                <button type="button" aria-label="Gỡ khung giờ" title="Gỡ khung giờ" className="p128-icon-btn" onClick={removeHourClick(index)}>
                  <Trash2 aria-hidden="true" />
                </button>
              </div>
            ))}
          </section>

          <section className="spec-form-section">
            <div className="spec-form-section-header">
              <h2 className="spec-section-num">Thông tin & liên hệ</h2>
            </div>
            <div className="p128-grid">
              <div className="p128-wide p128-field">
                <label className="spec-form-label" htmlFor="prf128-location_address">Địa chỉ xưởng <RequiredMark /></label>
                <textarea id="prf128-location_address" rows={2} maxLength={500} className="spec-form-input" value={formData.location_address} onChange={e => set('location_address', e.target.value)} />
              </div>
              {field(<>Số điện thoại <RequiredMark /></>, 'phone_number')}
              {field(<>Email liên hệ <RequiredMark /></>, 'business_email')}
              {field('Đỗ xe', 'parking_note', 'Hiện ở mục "Thông tin & liên hệ" của trang xưởng khi có nội dung.')}
              {field('Năm thành lập', 'founded_year', 'Bốn chữ số, ví dụ 1965. Để trống thì không hiện.', 'numeric')}
              <dl className="p128-readonly">
                <dt>Sức chứa</dt>
                <dd>{fromExperiences.capacity ? `Tối đa ${fromExperiences.capacity} khách mỗi ca` : 'Chưa có trải nghiệm'}</dd>
                <dd className="p128-hint">Lấy từ các trải nghiệm của xưởng.</dd>
              </dl>
              <dl className="p128-readonly">
                <dt>Ngôn ngữ hướng dẫn</dt>
                <dd>{languages || 'Chưa có trải nghiệm nào ghi ngôn ngữ'}</dd>
                <dd className="p128-hint">Lấy từ các trải nghiệm của xưởng.</dd>
              </dl>
            </div>
          </section>

          <div style={{ background: '#ffffff', borderTop: '1px solid #e5e7eb', padding: '1rem 2.5rem', display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '1rem' }}>
            <Link href={`/provider/${params.providerId}`} className="spec-btn-white">
              Hủy thay đổi
            </Link>
            <button type="submit" disabled={saving || uploading || !hydrated} className="spec-btn-black">
              {saving ? 'Đang lưu…' : 'Lưu hồ sơ xưởng'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
