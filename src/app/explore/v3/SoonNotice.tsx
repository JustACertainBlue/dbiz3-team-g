'use client'
// H28: shown under the slot list (SlotTable 04, request dialog 04/24) when the day has slots locked because they start within
// 24 h. "Nhắn xưởng" is the existing ChatButton (same chat handoff and the same error handling).
import React from 'react'
import { Clock, MessageSquareText } from 'lucide-react'
import { HOLD_CUTOFF_HOURS } from '@/lib/provider/hold-hours'
import ChatButton from './ChatButton'
import './request-v3.css'

export const SOON_LABEL = `(còn dưới ${HOLD_CUTOFF_HOURS} giờ)`

// H29 Q6: chat = false (a viewer who is not a Tour Agency: Guest, workshop, UBND, Sở) shows the explanation line only, no button.
export default function SoonNotice({ experienceId, lock = (node: React.ReactNode) => node, chat = true }: { experienceId: string; lock?: (node: React.ReactNode) => React.ReactNode; chat?: boolean }) {
  return <div className="v3-soon" role="note">
    <p className="v3-soon__t"><Clock size={18} aria-hidden="true" /><span>Ca bắt đầu trong vòng {HOLD_CUTOFF_HOURS} giờ không gửi yêu cầu được. Nhắn xưởng để hỏi trực tiếp.</span></p>
    {chat && lock(<ChatButton experienceId={experienceId} className="v3-soon__btn" label="Nhắn xưởng"><MessageSquareText size={18} aria-hidden="true" />Nhắn xưởng</ChatButton>)}
  </div>
}
