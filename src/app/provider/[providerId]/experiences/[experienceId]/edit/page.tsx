'use client'

import { useHydrated } from '@/app/provider/v3/useHydrated'
import { readCategories, readCategoryOther } from '@/lib/prf/experience-categories'
import React, { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'
import { useToast } from '@/app/ui-v3/Toast'
import '../../experience-form.css'
import ExperienceFormBody from '../../ExperienceFormBody'
import useExperienceSteps, { StepButtons, StepProgress } from '../../ExperienceSteps'
import { readCancellationPolicy, cancellationPatch, type CancellationPolicy, type DiscountRule } from '@/lib/prf/experience-terms'
import { toImagesPayload, type ExperienceImageItem } from '../../ExperienceImagesField'
import { EXPERIENCE_IMAGE_CATEGORIES, missingCategories } from '@/lib/prf/experience-images'
import { type SlotLine } from '../../ExperienceSlotsField'
import { contentFormFromRow, contentPayload, emptyContentForm } from '@/lib/prf/experience-content-form'
import { slotProblem } from '@/lib/prf/slot-times'
import { getAuthHeaders } from '@/lib/prf/client-session'
import { readSessionContext } from '@/lib/auth/client-session'
import useLeaveGuard from '@/app/ui-v3/useLeaveGuard'
import { extraInfoError } from '@/lib/prf/extra-info'
import { faqError, type FaqItem } from '@/lib/prf/faq'
import useExperienceChanges from '../../useExperienceChanges'
import { userMessage } from '@/lib/prf/user-message'

export default function EditExperiencePage({
  params,
}: {
  params: { providerId: string; experienceId: string }
}) {
  const [initialPolicy, setInitialPolicy] = useState<CancellationPolicy>({ rules: [] })
  const [content, setContent] = useState(emptyContentForm())
  const [showExtraErrors, setShowExtraErrors] = useState(false)
  // The FAQ the form was opened with (the generated questions while the column is NULL): faq is sent only when the block differs from it.
  const [initialFaq, setInitialFaq] = useState<FaqItem[]>([])
  const hydrated = useHydrated()
  const [craftLine, setCraftLine] = useState('')
  useEffect(() => { fetch(`/api/prf/provider/${params.providerId}/craft-line`).then(r => r.ok ? r.json() : null).then(d => setCraftLine(d?.craft_line ?? '')).catch(() => {}) }, [params.providerId])
  const [slots, setSlots] = useState<SlotLine[]>([])
  // Slots are sent only when the list changed, so an old experience without slots can still be edited (E2, Q7).
  const [initialSlots, setInitialSlots] = useState('')
  const startsOf = (list: SlotLine[]) => list.map(slot => slot.start).join(',')
  const [policy, setPolicy] = useState<CancellationPolicy>({ rules: [] })
  const [group, setGroup] = useState<DiscountRule[]>([])
  const [special, setSpecial] = useState<DiscountRule[]>([])
  const router = useRouter()
  const [authorized, setAuthorized] = useState(false)
  const [sessionReady, setSessionReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const [uploading,setUploading]=useState(false)
  const [loadError,setLoadError]=useState('')
  const toast = useToast()


  const [formData, setFormData] = useState({
    name: '',
    categories: ['Workshop/Hands-on'] as string[],
    category_other: null as string | null,
    duration_minutes: 90,
    price_per_person: 150000,
    max_participants: 25,
    notice_period_hours: 24,
    experience_location_address: '',
    cancellation_rules_text: '',
    description: '',
  })

  const [images, setImages] = useState<ExperienceImageItem[]>([])
  const { changes, markSaved } = useExperienceChanges({ form: formData, content, slots: slots.map(slot => slot.start), policy, group, special, images }, sessionReady && !loadError)
  const { leaveDialog } = useLeaveGuard(changes > 0)

  useEffect(() => {
    let alive = true
    readSessionContext().then(session => {
      if (alive) setAuthorized(session.role === 'Local_Provider' && session.providerId === params.providerId && !session.mustChangePassword)
      return fetch(`/api/prf/experience/${params.experienceId}`)
    }).then(response => response.ok ? response.json() : Promise.reject(new Error('Experience not found')))
      .then(data => {
        if (!alive) return
        if(data.provider_id!==params.providerId)throw new Error('Trải nghiệm không thuộc xưởng này.')
        setInitialPolicy(readCancellationPolicy(data.cancellation_policy)); setPolicy(readCancellationPolicy(data.cancellation_policy)); setGroup(data.group_discounts || []); setSpecial(data.special_rates || [])
        setFormData({
          name: data.name || '', categories: readCategories(data).length ? readCategories(data) : ['Workshop/Hands-on'], category_other: readCategoryOther(data) || null,
          duration_minutes: Number(data.duration_minutes || 60), price_per_person: Number(data.price_per_person || 0),
          max_participants: Number(data.max_participants || 1), notice_period_hours: Number(data.notice_period_hours ?? 24),
          experience_location_address: data.experience_location_address || '',
          cancellation_rules_text: (() => {
            try { return JSON.parse(data.cancellation_policy || '{}').notes || '' } catch { return data.cancellation_policy || '' }
          })(),
          description: data.description || '',
        })
        setImages((data.images || []) as ExperienceImageItem[])
        const opened = contentFormFromRow(data)
        setContent(opened); setInitialFaq(opened.faq); setSlots(data.slots || []); setInitialSlots(startsOf(data.slots || []))
      }).catch(cause=>{if(alive)setLoadError(cause instanceof Error?cause.message:'Không thể tải trải nghiệm.')}).finally(() => { if (alive) setSessionReady(true) })
    const onRoleChanged = () => {
      readSessionContext()
        .then(session => { if (alive) setAuthorized(session.role === 'Local_Provider' && session.providerId === params.providerId && !session.mustChangePassword) })
        .catch(() => { if (alive) setAuthorized(false) })
    }
    window.addEventListener('hab_role_changed', onRoleChanged)
    return () => { alive = false; window.removeEventListener('hab_role_changed', onRoleChanged) }
  }, [])

  // One failure path: the toast of design 07/12 says "Chưa lưu được thay đổi" + the reason (the server's own text when it refused) + "Thử lại".
  // "Thử lại" runs the save of the last render, so it sends what is in the form now; a new failure replaces the old toast.
  const steps = useExperienceSteps() // phones only
  const saveAgain = useRef(() => {})
  const failureToast = useRef(0)
  const fail = (reason: string, retry = false) => {
    toast.dismiss(failureToast.current)
    failureToast.current = toast.error('Chưa lưu được thay đổi', { detail: reason, onRetry: retry ? () => saveAgain.current() : undefined })
    setSaving(false)
  }

  const save = async () => {
    // "Thông tin thêm": a row with a name but no content (or the reverse), or a repeated name, stops the save and is marked on its row.
    // "Câu hỏi thường gặp" is checked the same way (every row is marked after a stopped save).
    if (extraInfoError(content.extra_info) || faqError(content.faq)) { setShowExtraErrors(true); steps.show(7); return }
    toast.dismiss(failureToast.current)
    setSaving(true)
    if (!authorized) return fail('Chỉ tài khoản xưởng của trải nghiệm này mới được sửa.')
    const missing = missingCategories(images)
    if (missing.length > 0) steps.show(2)
    if (missing.length > 0) return fail(`Mỗi nhóm ảnh cần ít nhất 1 ảnh, còn thiếu: ${missing.map(value => EXPERIENCE_IMAGE_CATEGORIES.find(category => category.value === value)?.label ?? value).join(', ')}.`)
    const slotsChanged = startsOf(slots) !== initialSlots
    const slotIssue = slotsChanged ? slotProblem(slots.map(slot => slot.start), Number(formData.duration_minutes)) : null
    if (slotIssue) steps.show(5)
    if (slotIssue) return fail(slotIssue)

    try {
      const payload = {
        name: formData.name,
        categories: formData.categories,
        category_other: formData.category_other,
        description: formData.description,
        notice_period_hours: Number(formData.notice_period_hours),
        experience_location_address: formData.experience_location_address,
        // H17 (decision 09/12, deviation row 52): never locked; each Booking keeps its own terms.
        duration_minutes: Number(formData.duration_minutes),
        price_per_person: Number(formData.price_per_person),
        max_participants: Number(formData.max_participants),
        ...cancellationPatch(initialPolicy, policy),
        group_discounts: group, special_rates: special,
        ...contentPayload(content, initialFaq),
        ...(slotsChanged ? { slots: slots.map(slot => ({ start: slot.start })) } : {}),
        images: toImagesPayload(images),
      }
      const res = await fetch(`/api/prf/experience/${params.experienceId}`, { method: 'PATCH', headers: { ...getAuthHeaders(params.providerId) }, body: JSON.stringify(payload) })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || 'Lỗi cập nhật trải nghiệm')
      }
      setInitialPolicy(policy)
      setInitialFaq(content.faq)
      setInitialSlots(startsOf(slots))
      markSaved()
      toast.success('Đã lưu thay đổi', 'Công ty lữ hành thấy ngay.')
      router.refresh() // H18: the pages visited before (preview, list) are fetched again, not served from the client router cache
      setSaving(false)
    } catch (err: unknown) {
      fail(userMessage(err instanceof Error ? err.message : '', 'Có lỗi xảy ra khi lưu.'), true)
    }
  }
  saveAgain.current = () => { void save() }
  const handleSubmit = (e: React.FormEvent) => { e.preventDefault(); if (!saving) void save() }

  if (loadError) return <main className="prf-container"><h1>Không thể mở trang chỉnh sửa</h1><p role="alert">{loadError}</p><Link href={`/provider/${params.providerId}/experiences`}>Quay lại danh sách</Link></main>
  if (!sessionReady) return <div className="prf-container" style={{ padding: '3rem' }}>Đang tải Experience…</div>
  const isLocalProvider = authorized

  return (
    <form ref={steps.form} data-step={steps.step} className="v3h3-page" method="post" onSubmit={handleSubmit}>
      <StepProgress step={steps.step} canSave={true} disabled={saving || uploading || !hydrated || changes === 0} />
      <div className="v3h3">
        <div className="v3h3-head">
          <Link href={`/provider/${params.providerId}/experiences/${params.experienceId}`} className="v3h3-back"><ChevronLeft aria-hidden="true" size={18} strokeWidth={1.8} />Trải nghiệm “{formData.name}”</Link>
          <h1 className="v3h3-title">{formData.name ? `Sửa “${formData.name}”` : 'Sửa trải nghiệm'}</h1>
        </div>
        {!isLocalProvider && <div className="v3h3-note" role="status">Cần đăng nhập tài khoản của xưởng này để sửa. <Link href={`/login?next=/provider/${params.providerId}/experiences/${params.experienceId}/edit`}>Đăng nhập</Link></div>}
        <div className="v3h3-form">
          <ExperienceFormBody showExtraErrors={showExtraErrors} craftLine={craftLine} formData={formData} setFormData={setFormData} images={images} setImages={setImages} setUploading={setUploading}
            content={content} setContent={setContent} slots={slots} setSlots={setSlots} slotMode="edit" policy={policy} group={group} special={special} onPolicy={setPolicy} onGroup={setGroup} onSpecial={setSpecial} />
        </div>
      </div>
      <div className="v3h3-bar"><div className="v3h3-bar__in">
        {changes > 0 && <span className="v3h3-bar__count">Có {changes} thay đổi chưa lưu</span>}
        <Link href={`/provider/${params.providerId}/experiences`} className="v3h3-btn">Huỷ</Link>
        <StepButtons step={steps.step} onBack={steps.back} onNext={steps.next} />
        <button type="submit" disabled={saving || uploading || !hydrated || changes === 0} className="v3h3-btn v3h3-btn--main">{saving ? 'Đang lưu...' : 'Lưu thay đổi'}</button>
      </div></div>
      {leaveDialog}
    </form>
  )
}
