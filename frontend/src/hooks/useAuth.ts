import { useEffect, useState } from 'react'
import { fetchAuthSession, logout as requestLogout, startGoogleLogin } from '../services/auth'
import type { AuthSession, AuthStatus } from '../types/auth'

type AuthState = {
  status: AuthStatus
  session: AuthSession | null
  message: string
}

function callbackState(): AuthState | null {
  const params = new URLSearchParams(window.location.search)
  const auth = params.get('auth')
  if (auth === 'success') {
    return {
      status: 'loading',
      session: null,
      message: '',
    }
  }
  if (auth === 'error') {
    return {
      status: 'error',
      session: null,
      message: 'Google 로그인에 실패했습니다. 다시 시도해주세요.',
    }
  }
  return null
}

function clearAuthCallbackQuery(): void {
  const url = new URL(window.location.href)
  if (!url.searchParams.has('auth')) {
    return
  }

  url.searchParams.delete('auth')
  url.searchParams.delete('code')
  const query = url.searchParams.toString()
  window.history.replaceState(
    window.history.state,
    '',
    `${url.pathname}${query ? `?${query}` : ''}${url.hash}`,
  )
}

export function useAuth() {
  const [isOAuthCallback] = useState(() => new URLSearchParams(window.location.search).get('auth') === 'success')
  const [state, setState] = useState<AuthState>(() =>
    callbackState() ?? { status: 'loading', session: null, message: '' },
  )

  useEffect(() => {
    clearAuthCallbackQuery()
  }, [])

  useEffect(() => {
    if (state.status !== 'loading') {
      return
    }

    let cancelled = false
    fetchAuthSession()
      .then((session) => {
        if (!cancelled) {
          const status = session.authenticated ? 'authenticated' : isOAuthCallback ? 'error' : 'unauthenticated'
          setState({
            status,
            session,
            message: '',
          })
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setState({
            status: 'error',
            session: null,
            message: error instanceof Error ? error.message : '로그인 상태를 확인하지 못했습니다.',
          })
        }
      })

    return () => {
      cancelled = true
    }
  }, [state.status, isOAuthCallback])

  const logout = async () => {
    try {
      await requestLogout()
      setState({ status: 'unauthenticated', session: null, message: '' })
      return true
    } catch (error) {
      setState((current) => ({
        ...current,
        message: error instanceof Error ? error.message : '로그아웃하지 못했습니다.',
      }))
      return false
    }
  }

  /** 남은 횟수만 다시 받는다. 받지 못하면 틀린 값 대신 비워 두고, 보고 있던 화면은 그대로 둔다. */
  const refreshRemaining = async () => {
    // 처음부터 남은 횟수를 주지 않은 서버에는 다시 묻지 않는다.
    if (!state.session || !('remainingAnalysisCount' in state.session)) return
    const remainingAnalysisCount = await fetchAuthSession()
      .then((session) => session.remainingAnalysisCount, () => undefined)
    setState((current) => (current.session?.authenticated
      ? { ...current, session: { ...current.session, remainingAnalysisCount } }
      : current))
  }

  return {
    ...state,
    startGoogleLogin,
    logout,
    refreshRemaining,
  }
}
