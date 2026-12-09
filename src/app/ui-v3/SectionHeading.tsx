import React from 'react'
import './xuong-controls.css'

// Block title row (design 07/12): 18px/600 #0F3D2A, with a slot on the right for the block's action ("+ Thêm ảnh", an IconButton).
export default function SectionHeading({ children, action, id, as: Tag = 'h2' }: { children: React.ReactNode; action?: React.ReactNode; id?: string; as?: 'h2' | 'h3' }) {
  return <div className="v3x-heading">
    <Tag className="v3x-heading__title" id={id}>{children}</Tag>
    {action ? <div className="v3x-heading__action">{action}</div> : null}
  </div>
}
