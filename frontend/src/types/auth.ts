export type AuthUser = {
  id: string
  email: string
  displayName: string | null
  role?: UserRole
}

export type UserRole = 'USER' | 'ADMIN'

export type AuthSession = {
  authenticated: boolean
  user: AuthUser | null
  dailyAnalysisLimit?: number
  /** 오늘 남은 분석 횟수. 로그인한 응답에만 있다. */
  remainingAnalysisCount?: number
}

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'error'
