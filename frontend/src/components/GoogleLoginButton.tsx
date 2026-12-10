import type { MouseEventHandler } from 'react'
import googleMark from '../assets/google-g.png'

export function GoogleLoginButton({ onClick, primary = false }: {
  onClick: MouseEventHandler<HTMLButtonElement>
  primary?: boolean
}) {
  return (
    <button type="button" className={primary ? 'google-button google-button--primary' : 'google-button'} onClick={onClick}>
      <span className="google-button__mark" aria-hidden="true"><img src={googleMark} width="18" height="18" alt="" /></span>
      Google로 시작하기
    </button>
  )
}
