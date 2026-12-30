import { createContext, useContext } from 'react'
import type { useAuth } from '../hooks/useAuth'
import type { AuthUser } from '../types/auth'

export type AuthGateContextValue = {
  status: ReturnType<typeof useAuth>['status']
  user: AuthUser | null
  dailyAnalysisLimit?: number
  remainingAnalysisCount?: number
  /** 분석 횟수를 쓰는 요청이 끝난 뒤 남은 횟수를 다시 받는다. */
  refreshRemaining: () => Promise<void>
  startLogin: () => void
  logout: () => Promise<void>
}

export const AuthGateContext = createContext<AuthGateContextValue | null>(null)

export function useAuthGate() {
  const auth = useContext(AuthGateContext)
  if (!auth) {
    throw new Error('useAuthGate must be used within AuthGate')
  }
  return auth
}
