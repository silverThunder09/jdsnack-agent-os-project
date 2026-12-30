import type { ReactNode } from 'react'
import { LineIcon } from './LineIcon'

/** 폰에서 상단 메뉴 대신 보이는 줄. 넓은 화면에서는 CSS가 숨긴다. */
export function PhoneBar({ title, onBack, action }: { title?: string; onBack?: () => void; action?: ReactNode }) {
  return (
    <div className="phone-bar">
      <span className="phone-bar__side">
        {onBack && <button type="button" className="icon-button" aria-label="뒤로" onClick={onBack}><LineIcon name="back" size={24} /></button>}
      </span>
      <strong className="phone-bar__title">{title}</strong>
      <span className="phone-bar__side phone-bar__side--end">{action}</span>
    </div>
  )
}

/** 넓은 화면에서 이전 화면으로 돌아가는 글자 버튼. 폰에서는 PhoneBar가 같은 일을 한다. */
export function BackLink({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="back-link" onClick={onClick}>
      <LineIcon name="back" size={16} />{label}
    </button>
  )
}
