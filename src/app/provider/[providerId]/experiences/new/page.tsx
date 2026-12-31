'use client'

import { useHydrated } from '@/app/provider/v3/useHydrated'
import React, { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'
import { useToast } from '@/app/ui-v3/Toast'
import '../experience-form.css'
import ExperienceFormBody from '../ExperienceFormBody'
import useExperienceSteps, { StepButtons, StepProgress } from '../ExperienceSteps'
import { readCancellationPolicy, type CancellationPolicy, type DiscountRule } from '@/lib/prf/experience-terms'
import { toImagesPayload, type ExperienceImageItem } from '../ExperienceImagesField'
import { EXPERIENCE_IMAGE_CATEGORIES, missingCategories } from '@/lib/prf/experience-images'
import { type SlotLine } from '../ExperienceSlotsField'
import { contentFormFromRow, contentPayload, emptyContentForm } from '@/lib/prf/experience-content-form'
import { slotProblem } from '@/lib/prf/slot-times'
import { getAuthHeaders } from '@/lib/prf/client-session'
import { readSessionContext } from '@/lib/auth/client-session'
import useLeaveGuard from '@/app/ui-v3/useLeaveGuard'
import { extraInfoError } from '@/lib/prf/extra-info'
import { faqError } from '@/lib/prf/faq'
import useExperienceChanges from '../useExperienceChanges'
import { userMessage } from '@/lib/prf/user-message'
import { descriptionProblem } from '@/lib/prf/experience-errors'

export default function AddExperiencePage({
  params,
}: {
  params: { providerId: string }
}) {
  const [content, setContent] = useState(emptyContentForm())
  const [showExtraErrors, setShowExtraErrors] = useState(false)
  const [showDescriptionError, setShowDescriptionError] = useState(false)
  const hydrated = useHydrated()
  const [craftLine, setCraftLine] = useState('')
  useEffect(() => { fetch(`/api/prf/provider/${params.providerId}/craft-line`).then(r => r.ok ? r.json() : null).then(d => setCraftLine(d?.craft_line ?? '')).catch(() => {}) }, [params.providerId])
  const [slots, setSlots] = useState<SlotLine[]>([])
  const [policy, setPolicy] = useState<CancellationPolicy>({ rules: [] })
  const [group, setGroup] = useState<DiscountRule[]>([])
  const [special, setSpecial] = useState<DiscountRule[]>([])
  const router = useRouter()
  const [authorized, setAuthorized] = useState(false)
  const [sessionReady, setSessionReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const [uploading,setUploading]=useState(false)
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
  const { changes } = useExperienceChanges({ form: formData, content, slots: slots.map(slot => slot.start), policy, group, special, images }, true)
  const { leaveDialog, leaveAfterSave } = useLeaveGuard(changes > 0)

  useEffect(() => {
    const applySession = async () => {
      const session = await readSessionContext()
      setAuthorized(session.role === 'Local_Provider' && session.providerId === params.providerId && !session.mustChangePassword)
    }
    applySession().finally(() => setSessionReady(true))
    const onRoleChanged = () => {
      applySession().catch(() => setAuthorized(false))
    }
    window.addEventListener('hab_role_changed', onRoleChanged)
    return () => window.removeEventListener('hab_role_changed', onRoleChanged)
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
    // "Mô tả": the server's rule, checked here so the message shows at the field.
    if (descriptionProblem(formData.description)) {
      setShowDescriptionError(true)
      steps.show(4)
      document.getElementById('experience-description')?.focus()
      return
    }
    // "Thông tin thêm": a row with a name but no content (or the reverse), or a repeated name, stops the save and is marked on its row.
    if (extraInfoError(content.extra_info) || faqError(content.faq)) { setShowExtraErrors(true); steps.show(7); return }
    toast.dismiss(failureToast.current)
    setSaving(true)
    if (!authorized) return fail('Chỉ tài khoản xưởng này mới được thêm trải nghiệm.')
    const missing = missingCategories(images)
    if (missing.length > 0) steps.show(2)
    if (missing.length > 0) return fail(`Mỗi nhóm ảnh cần ít nhất 1 ảnh, còn thiếu: ${missing.map(value => EXPERIENCE_IMAGE_CATEGORIES.find(category => category.value === value)?.label ?? value).join(', ')}.`)
    if (slots.length === 0) steps.show(5)
    if (slots.length === 0) return fail('Thêm ít nhất một ca trong ngày để lưu trải nghiệm.')
    const slotIssue = slotProblem(slots.map(slot => slot.start), Number(formData.duration_minutes))
    if (slotIssue) steps.show(5)
    if (slotIssue) return fail(slotIssue)

    try {
      const payload = {
        name: formData.name,
        categories: formData.categories,
        category_other: formData.category_other,
        description: formData.description,
        duration_minutes: Number(formData.duration_minutes),
        price_per_person: Number(formData.price_per_person),
        max_participants: Number(formData.max_participants),
        notice_period_hours: Number(formData.notice_period_hours),
        experience_location_address: formData.experience_location_address,
        cancellation_policy: policy,
        group_discounts: group, special_rates: special,
        ...contentPayload(content),
        slots: slots.map(slot => ({ start: slot.start })),
        images: toImagesPayload(images),
      }
      const res = await fetch('/api/prf/experience', { method: 'POST', headers: { ...getAuthHeaders(params.providerId) }, body: JSON.stringify(payload) })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || 'Lỗi khi tạo trải nghiệm')
      }
      toast.success('Đã lưu thay đổi', 'Công ty lữ hành thấy ngay.')
      leaveAfterSave(`/provider/${params.providerId}/experiences`)
    } catch (err: unknown) {
      fail(userMessage(err instanceof Error ? err.message : '', 'Đã có lỗi xảy ra'), true)
    }
  }
  saveAgain.current = () => { void save() }
  const handleSubmit = (e: React.FormEvent) => { e.preventDefault(); if (!saving) void save() }

  if (!sessionReady) return <div className="prf-container" style={{ padding: '3rem' }}>Đang tải…</div>
  const isLocalProvider = authorized

  return (
    <form ref={steps.form} data-step={steps.step} className="v3h3-page" method="post" onSubmit={handleSubmit}>
      <StepProgress step={steps.step} canSave={false} disabled={saving || uploading || !hydrated || changes === 0} />
      <div className="v3h3">
        <div className="v3h3-head">
          <Link href={`/provider/${params.providerId}/experiences`} className="v3h3-back"><ChevronLeft aria-hidden="true" size={18} strokeWidth={1.8} />Trải nghiệm của xưởng</Link>
          <h1 className="v3h3-title">Thêm trải nghiệm</h1>
        </div>
        {!isLocalProvider && <div className="v3h3-note" role="status">Cần đăng nhập tài khoản của xưởng này để thêm. <Link href={`/login?next=/provider/${params.providerId}/experiences/new`}>Đăng nhập</Link></div>}
        <div className="v3h3-form">
          <ExperienceFormBody showExtraErrors={showExtraErrors} descriptionError={showDescriptionError ? descriptionProblem(formData.description) : ''} craftLine={craftLine} formData={formData} setFormData={setFormData} images={images} setImages={setImages} setUploading={setUploading}
            content={content} setContent={setContent} slots={slots} setSlots={setSlots} slotMode="create" policy={policy} group={group} special={special} onPolicy={setPolicy} onGroup={setGroup} onSpecial={setSpecial} />
        </div>
      </div>
      <div className="v3h3-bar"><div className="v3h3-bar__in">
        {changes > 0 && <span className="v3h3-bar__count">Có {changes} thay đổi chưa lưu</span>}
        <Link href={`/provider/${params.providerId}/experiences`} className="v3h3-btn">Huỷ</Link>
        <StepButtons step={steps.step} onBack={steps.back} onNext={steps.next} />
        <button type="submit" disabled={saving || uploading || !hydrated || changes === 0} className="v3h3-btn v3h3-btn--main">{saving ? 'Đang tạo...' : 'Tạo trải nghiệm'}</button>
      </div></div>
      {leaveDialog}
    </form>
  )
}
