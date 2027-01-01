import type { ReactNode } from 'react'
import { useAuth } from '../hooks/useAuth'
import { AuthGateContext } from './AuthGateContext'

/** 로그인 상태를 아래 화면에 전달한다. 로그인 안내는 첫 화면(`PublicHome`)이 직접 보여 준다. */
export function AuthGate({ children }: { children: ReactNode }) {
  const { status, session, startGoogleLogin, logout, refreshRemaining } = useAuth()

  async function logoutToHome() {
    const loggedOut = await logout()
    if (loggedOut && window.location.pathname !== '/') {
      window.history.replaceState(window.history.state, '', '/')
    }
  }

  return (
    <AuthGateContext.Provider value={{
      status, user: session?.user ?? null, dailyAnalysisLimit: session?.dailyAnalysisLimit,
      remainingAnalysisCount: session?.remainingAnalysisCount, refreshRemaining,
      startLogin: startGoogleLogin, logout: logoutToHome,
    }}>
      {children}
    </AuthGateContext.Provider>
  )
}
