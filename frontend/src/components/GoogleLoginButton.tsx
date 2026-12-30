import googleMark from '../assets/google-g.png'

export function GoogleLoginButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="google-button" onClick={onClick}>
      <span className="google-button__mark" aria-hidden="true"><img src={googleMark} width="20" height="20" alt="" /></span>
      Google 계정으로 로그인
    </button>
  )
}
