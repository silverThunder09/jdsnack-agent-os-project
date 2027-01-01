import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { usePhone } from '../hooks/usePhone'
import { LineIcon } from './LineIcon'
import './AppShell.css'

export type AppView = 'home' | 'example' | 'result' | 'resume' | 'cover' | 'questions' | 'interview' | 'inbox' | 'admin'

interface AppShellProps {
  children: ReactNode
  currentView?: AppView
  /** 지금은 열 수 없는 메뉴와 그 이유. 흐리게 보여 주고 눌러도 이동하지 않는다. */
  lockedViews?: Partial<Record<AppView, string>>
  account?: { name?: string | null; dailyAnalysisLimit?: number; remainingAnalysisCount?: number }
  showAdminMenu?: boolean
  onNavigate?: (view: AppView) => void
  onLogout?: () => void
}

// 보고 있던 분석은 화면 메모리에만 있으므로 문서는 새 탭으로 연다.
const legalLinks = [['/terms', '이용약관'], ['/privacy', '개인정보 처리방침']].map(([path, label]) => (
  <a key={path} href={path} target="_blank" rel="noreferrer">{label}</a>
))

const navigation: { view: AppView; label: string }[] = [
  { view: 'home', label: '새 분석' },
  { view: 'result', label: '분석 결과' },
  { view: 'interview', label: '모의 면접' },
  { view: 'inbox', label: '추천받은 공고' },
]

/** 이어지는 화면은 상단 메뉴에서 출발한 메뉴로 표시한다. */
function menuView(view: AppView | undefined): AppView | undefined {
  if (view === 'example') return 'home'
  return view === 'resume' || view === 'cover' || view === 'questions' ? 'result' : view
}

export function AppShell({
  children, currentView, lockedViews = {}, account, showAdminMenu, onNavigate, onLogout,
}: AppShellProps) {
  const phone = usePhone()
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const id = useId()
  const menuButton = useRef<HTMLButtonElement>(null)
  const menuPanel = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLElement>(null)
  const activeView = menuView(currentView)
  const name = account?.name?.trim()
  const remaining = account?.remainingAnalysisCount
  const initial = name ? [...name][0] : '나'

  useEffect(() => { if (content.current) content.current.scrollTop = 0 }, [currentView])

  useEffect(() => {
    if (!isMenuOpen) return
    if (phone) menuPanel.current?.querySelector('button')?.focus()
    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node
      if (!menuPanel.current?.contains(target) && !menuButton.current?.contains(target)) setIsMenuOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [isMenuOpen, phone])

  function closeMenu() {
    setIsMenuOpen(false)
    menuButton.current?.focus()
  }

  function navigate(view: AppView) {
    if (lockedViews[view]) return
    if (isMenuOpen) closeMenu()
    onNavigate?.(view)
  }

  function handleMenuKey(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape' && isMenuOpen) {
      event.preventDefault()
      closeMenu()
    }
    if (event.key !== 'Tab' || !phone || !isMenuOpen) return
    const controls = menuPanel.current?.querySelectorAll<HTMLElement>('button, a')
    const first = controls?.[0]
    const last = controls?.[controls.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
  }

  const accountSummary = (
    <div className="account-menu__user">
      {phone && <span className="account-avatar account-avatar--large" aria-hidden="true">{initial}</span>}
      <div>
        <strong>{name || '내 계정'}</strong>
        {account?.dailyAnalysisLimit !== undefined && <span>{remaining === undefined
          ? `하루 분석 ${account.dailyAnalysisLimit}번까지`
          : `오늘 분석 ${account.dailyAnalysisLimit}번 중 ${remaining}번 남음`}</span>}
      </div>
    </div>
  )
  const adminItem = showAdminMenu && (
    <li><button type="button" aria-current={activeView === 'admin' ? 'page' : undefined} onClick={() => navigate('admin')}>
      <span>AI 사용량</span><small>관리자만</small>
    </button></li>
  )

  return (
    <div className="saas-shell">
      <header className="saas-topbar" onKeyDown={handleMenuKey}>
        <div className="saas-topbar__inner">
          {onNavigate ? (
            <button type="button" className="saas-brand" aria-label="JDSnack 홈" onClick={() => navigate('home')}>JDSnack</button>
          ) : (
            <span className="saas-brand">JDSnack</span>
          )}
          {onNavigate && !phone && (
            <nav className="saas-nav" aria-label="주요 내비게이션">
              {navigation.map(({ view, label }) => {
                const reason = lockedViews[view]
                return (
                  <span key={view} className="saas-nav__slot">
                    <button type="button" className="saas-nav-item" aria-current={activeView === view ? 'page' : undefined}
                      aria-disabled={reason ? true : undefined} aria-describedby={reason ? `${id}-${view}` : undefined}
                      onClick={() => navigate(view)}>
                      {label}
                    </button>
                    {reason && <span id={`${id}-${view}`} role="tooltip" className="saas-nav__tip">{reason}</span>}
                  </span>
                )
              })}
            </nav>
          )}
          {onNavigate && remaining !== undefined && <span className="saas-topbar__remaining">오늘 {remaining}번 남음</span>}
          {onNavigate && (
            <button ref={menuButton} type="button" className="account-button" aria-label="내 계정"
              aria-expanded={isMenuOpen} aria-controls={isMenuOpen ? `${id}-menu` : undefined}
              onClick={() => (isMenuOpen ? closeMenu() : setIsMenuOpen(true))}>
              <span className="account-avatar" aria-hidden="true">{initial}</span>
            </button>
          )}
          {isMenuOpen && (phone ? (
            <div ref={menuPanel} id={`${id}-menu`} className="account-page" role="dialog" aria-modal="true" aria-label="내 계정">
              <div className="account-page__bar">
                <button type="button" className="icon-button" aria-label="메뉴 닫기" onClick={closeMenu}><LineIcon name="back" size={24} /></button>
                <strong>내 계정</strong>
              </div>
              {accountSummary}
              <nav aria-label="주요 내비게이션">
                <ul className="account-menu__list">
                  {navigation.map(({ view, label }) => (
                    <li key={view}>
                      <button type="button" aria-current={activeView === view ? 'page' : undefined}
                        aria-disabled={lockedViews[view] ? true : undefined} onClick={() => navigate(view)}>
                        <span>{label}{lockedViews[view] && <small>{lockedViews[view]}</small>}</span>
                        {!lockedViews[view] && <LineIcon name="next" />}
                      </button>
                    </li>
                  ))}
                </ul>
              </nav>
              {adminItem && <>
                <p className="account-page__label">관리자에게만 보여요</p>
                <ul className="account-menu__list">{adminItem}</ul>
              </>}
              <div className="account-page__footer">
                {legalLinks}
                <button type="button" onClick={onLogout}>로그아웃</button>
              </div>
            </div>
          ) : (
            <div ref={menuPanel} id={`${id}-menu`} className="account-menu" role="group" aria-label="내 계정 메뉴">
              {accountSummary}
              <ul className="account-menu__list">
                {adminItem}
                {legalLinks.map((link) => <li key={link.key}>{link}</li>)}
                <li><button type="button" onClick={onLogout}><span>로그아웃</span></button></li>
              </ul>
            </div>
          ))}
        </div>
      </header>
      <main className="saas-content" ref={content}>{children}</main>
    </div>
  )
}
