import { useId, useRef, useState, type ReactNode } from 'react'
import './AppShell.css'

export type AppView = 'home' | 'result' | 'interview' | 'history' | 'inbox' | 'admin'

interface AppShellProps {
  children: ReactNode
  topbarAction: ReactNode
  currentView?: AppView
  showAdminMenu?: boolean
  onNavigate?: (view: AppView) => void
}

const navigation = [
  { view: 'home', label: '새 분석' },
  { view: 'result', label: '분석 결과' },
  { view: 'interview', label: '모의 면접' },
  { view: 'history', label: '분석 기록' },
  { view: 'inbox', label: '에이전트 추천함' },
  { view: 'admin', label: '관리자' },
] as const

export function AppShell({ children, topbarAction, currentView, showAdminMenu, onNavigate }: AppShellProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const menuId = useId()
  const menuButton = useRef<HTMLButtonElement>(null)

  function navigate(view: AppView) {
    if (isMenuOpen) menuButton.current?.focus()
    setIsMenuOpen(false)
    onNavigate?.(view)
  }

  return (
    <div className="saas-shell">
      <header className="saas-topbar" onKeyDown={(event) => {
        if (event.key === 'Escape' && isMenuOpen) {
          setIsMenuOpen(false)
          menuButton.current?.focus()
        }
      }}>
        <div className="saas-topbar__inner">
          {onNavigate ? (
            <button type="button" className="saas-brand" aria-label="JDSnack 홈" onClick={() => navigate('home')}>JDSnack</button>
          ) : (
            <span className="saas-brand">JDSnack</span>
          )}
          {onNavigate ? (
            <>
              <button ref={menuButton} type="button" className="saas-menu-button" aria-expanded={isMenuOpen}
                aria-label={isMenuOpen ? '메뉴 닫기' : '메뉴 열기'}
                aria-controls={menuId} onClick={() => setIsMenuOpen((open) => !open)}>
                메뉴
              </button>
              <div id={menuId} className="saas-topbar__menu" data-open={isMenuOpen}>
                <nav aria-label="주요 내비게이션">
                  {navigation.filter(({ view }) => view !== 'admin' || showAdminMenu).map(({ view, label }) => (
                    <button key={view} type="button" className="saas-nav-item"
                      aria-current={currentView === view ? 'page' : undefined} onClick={() => navigate(view)}>
                      {label}
                    </button>
                  ))}
                </nav>
                {topbarAction}
              </div>
            </>
          ) : topbarAction}
        </div>
      </header>
      <main className="saas-content" key={currentView}>{children}</main>
    </div>
  )
}
