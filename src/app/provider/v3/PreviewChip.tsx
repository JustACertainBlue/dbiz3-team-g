// "Xem trước" chip with an eye icon, left of the pencil on screens 30 and 33 (human review 30/11).
import React from 'react'
import { Eye } from 'lucide-react'

export default function PreviewChip() {
  return <span className="pv3-preview" role="status"><Eye aria-hidden="true" />Xem trước</span>
}
