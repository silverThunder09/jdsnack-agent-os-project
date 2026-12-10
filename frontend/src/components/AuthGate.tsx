import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react'
import { useAuth } from '../hooks/useAuth'
import { AuthGateContext, useAuthGate } from './AuthGateContext'
import { GoogleLoginButton } from './GoogleLoginButton'

const PHONE_WIDTH = '(width < 640px)'
const LOGIN_ENTRY = 'jdsnackLogin'

function isPhone() {
  return window.matchMedia?.(PHONE_WIDTH).matches ?? false
}

function subscribeToPhoneWidth(listener: () => void) {
  const query = window.matchMedia?.(PHONE_WIDTH)
  query?.addEventListener('change', listener)
  return () => query?.removeEventListener('change', listener)
}

export function AuthLoginAction() {
  const { status, openLogin } = useAuthGate()
  if (status === 'authenticated') return null
  return (
    <button type="button" className="auth-login-button" onClick={(event) => openLogin(event.currentTarget)}>
      로그인
    </button>
  )
}

export function AuthLogoutAction() {
  const { status, logout } = useAuthGate()
  if (status !== 'authenticated') return null
  return <button type="button" className="auth-logout-button" onClick={() => void logout()}>로그아웃</button>
}

function LoginView({ status, onClose, onGoogleLogin }: {
  status: ReturnType<typeof useAuth>['status']
  onClose: () => void
  onGoogleLogin: () => void
}) {
  const phone = useSyncExternalStore(subscribeToPhoneWidth, isPhone)
  const closeButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    closeButton.current?.focus()
  }, [phone])

  function handleDialogKey(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    }
    if (event.key !== 'Tab') return

    const buttons = event.currentTarget.querySelectorAll('button:not([disabled])')
    const first = buttons[0] as HTMLButtonElement
    const last = buttons[buttons.length - 1] as HTMLButtonElement
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  const intro = (
    <div className="auth-card__intro">
      <h1 id="login-title">로그인하고 <br className="auth-phone-break" />분석을 시작하세요</h1>
      <p>Google 계정으로 바로 시작할 수 있어요.<br />따로 가입할 필요는 없어요.</p>
    </div>
  )
  const actions = (
    <div className="auth-card__actions">
      {status === 'loading' ? (
        <p aria-live="polite">로그인 상태를 확인하고 있어요</p>
      ) : <GoogleLoginButton onClick={onGoogleLogin} />}
      {status === 'error' && (
        <p className="auth-card__error" role="alert">로그인을 마치지 못했어요. 잠시 후 다시 시도해 주세요.</p>
      )}
      <p className="auth-card__privacy">Google 인증 정보는 브라우저에 저장하지 않아요.<br />이력서는 분석에만 쓰고 저장하지 않아요.</p>
      <p className="auth-card__legal">계속하면 JDSnack의 서비스 이용약관과 개인정보 처리방침에 동의하게 돼요.</p>
    </div>
  )

  return phone ? (
    <div className="auth-phone">
      <header className="auth-phone__head">
        <button ref={closeButton} type="button" onClick={onClose}>뒤로 가기</button>
        <strong>JDSnack</strong>
      </header>
      <main className="auth-card" aria-labelledby="login-title">
        {intro}
        {actions}
      </main>
    </div>
  ) : (
    <div className="auth-modal-layer">
      <section className="auth-card" role="dialog" aria-modal="true" aria-labelledby="login-title" onKeyDown={handleDialogKey}>
        <button ref={closeButton} type="button" className="auth-card__close" aria-label="로그인 창 닫기" onClick={onClose}>×</button>
        {intro}
        {actions}
      </section>
    </div>
  )
}

export function AuthGate({ children }: { children: ReactNode }) {
  const { status, session, startGoogleLogin, logout } = useAuth()
  const [isLoginOpen, setIsLoginOpen] = useState(() => {
    const callback = new URLSearchParams(window.location.search).get('auth')
    return Boolean(window.history.state?.[LOGIN_ENTRY]) || callback === 'success' || callback === 'error'
  })
  const opener = useRef<HTMLElement | null>(null)
  const showLogin = isLoginOpen && status !== 'authenticated'

  useEffect(() => {
    const restoreLogin = () => setIsLoginOpen(Boolean(window.history.state?.[LOGIN_ENTRY]))
    window.addEventListener('popstate', restoreLogin)
    return () => window.removeEventListener('popstate', restoreLogin)
  }, [])

  useEffect(() => {
    if (!showLogin && opener.current) {
      opener.current.focus()
      opener.current = null
    }
  }, [showLogin])

  function openLogin(trigger: HTMLElement) {
    opener.current = trigger
    if (!window.history.state?.[LOGIN_ENTRY]) {
      window.history.pushState({ ...window.history.state, [LOGIN_ENTRY]: true }, '')
    }
    setIsLoginOpen(true)
  }

  function closeLogin() {
    if (window.history.state?.[LOGIN_ENTRY]) {
      window.history.back()
    } else {
      setIsLoginOpen(false)
    }
  }

  async function logoutToHome() {
    const loggedOut = await logout()
    if (!loggedOut) return

    setIsLoginOpen(false)
    const homeUrl = window.location.pathname === '/' ? undefined : '/'
    if (homeUrl || window.history.state?.[LOGIN_ENTRY]) {
      const state = { ...window.history.state }
      delete state[LOGIN_ENTRY]
      window.history.replaceState(state, '', homeUrl)
    }
  }

  return (
    <AuthGateContext.Provider value={{ status, user: session?.user ?? null, dailyAnalysisLimit: session?.dailyAnalysisLimit, openLogin, logout: logoutToHome }}>
      <div inert={showLogin}>{children}</div>
      {showLogin && <LoginView status={status} onClose={closeLogin} onGoogleLogin={startGoogleLogin} />}
    </AuthGateContext.Provider>
  )
}
