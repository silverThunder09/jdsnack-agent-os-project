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
}

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'error'
