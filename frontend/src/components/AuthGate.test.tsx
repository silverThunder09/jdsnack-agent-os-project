import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthGate, AuthLoginAction, AuthLogoutAction } from './AuthGate'

function sessionPayload(authenticated: boolean) {
  return {
    ok: true,
    json: async () => ({
      success: true,
      data: {
        authenticated,
        user: authenticated
          ? { id: 'user-1', email: 'user@example.com', displayName: '테스트 사용자' }
          : null,
      },
    }),
  } as Response
}

const loginTitle = '로그인하고 분석을 시작하세요'

describe('AuthGate', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
    window.history.replaceState({}, '', '/')
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    window.history.replaceState({}, '', '/')
  })

  it('비로그인 사용자는 홈 화면과 로그인 CTA를 보고 모달은 닫혀 있다', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(sessionPayload(false))

    render(
      <AuthGate>
        <AuthLoginAction />
        <p>보호 화면</p>
      </AuthGate>,
    )

    expect(await screen.findByRole('button', { name: '로그인' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: loginTitle })).not.toBeInTheDocument()
    expect(screen.getByText('보호 화면')).toBeInTheDocument()
  })

  it('AC-04 로그인 모달에 제목과 안내가 있고 닫으면 연 버튼으로 포커스가 돌아간다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch).mockResolvedValue(sessionPayload(false))

    render(
      <AuthGate>
        <AuthLoginAction />
        <p>보호 화면</p>
      </AuthGate>,
    )

    const opener = screen.getByRole('button', { name: '로그인' })
    await user.click(opener)
    expect(screen.getByRole('dialog', { name: loginTitle })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: loginTitle })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Google로 시작하기' })).toBeInTheDocument()
    expect(screen.getByText(/Google 인증 정보는 브라우저에 저장하지 않아요/)).toBeInTheDocument()
    expect(screen.getByText(/서비스 이용약관과 개인정보 처리방침/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '로그인 창 닫기' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: loginTitle })).not.toBeInTheDocument())
    expect(opener).toHaveFocus()
  })

  it('TC-04 세션 확인 중에는 동작 버튼 대신 진행 상태를 알린다', async () => {
    vi.mocked(globalThis.fetch).mockReturnValue(new Promise(() => {}))
    window.history.replaceState({}, '', '/?auth=success')
    render(<AuthGate><AuthLoginAction /></AuthGate>)

    expect(screen.getByText('로그인 상태를 확인하고 있어요')).toHaveAttribute('aria-live', 'polite')
    expect(screen.queryByRole('button', { name: 'Google로 시작하기' })).not.toBeInTheDocument()
  })

  it('인증된 사용자는 보호 화면을 본다', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(sessionPayload(true))

    render(
      <AuthGate>
        <AuthLoginAction />
        <p>보호 화면</p>
      </AuthGate>,
    )

    expect(screen.getByText('보호 화면')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('button', { name: '로그인' })).not.toBeInTheDocument())
  })

  it('OAuth 성공 callback은 세션을 다시 조회하고 보호 화면으로 진입시킨다', async () => {
    window.history.replaceState({}, '', '/?auth=success')
    vi.mocked(globalThis.fetch).mockResolvedValue(sessionPayload(true))

    render(
      <AuthGate>
        <AuthLoginAction />
        <p>보호 화면</p>
      </AuthGate>,
    )

    expect(screen.getByText('보호 화면')).toBeInTheDocument()
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledWith(
      '/api/auth/session',
      expect.objectContaining({ credentials: 'include' }),
    ))
    expect(window.location.search).toBe('')
  })

  it('TC-04 OAuth 실패 콜백은 오류와 재시도를 보여주고 인증 쿼리를 제거한다', async () => {
    window.history.replaceState({}, '', '/?auth=error&code=OAUTH_STATE_INVALID')
    vi.mocked(globalThis.fetch).mockResolvedValue(sessionPayload(false))

    render(
      <AuthGate>
        <AuthLoginAction />
        <p>보호 화면</p>
      </AuthGate>,
    )

    expect(await screen.findByRole('alert')).toHaveTextContent('로그인을 마치지 못했어요. 잠시 후 다시 시도해 주세요.')
    expect(screen.getByRole('button', { name: 'Google로 시작하기' })).toBeInTheDocument()
    expect(window.location.search).toBe('')
  })
})

describe('AuthGate 로그아웃', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
    window.history.replaceState({}, '', '/')
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    window.history.replaceState({}, '', '/')
  })

  function renderWithLogout() {
    return render(
      <AuthGate>
        <AuthLogoutAction />
        <p>보호 화면</p>
      </AuthGate>,
    )
  }

  it('인증된 사용자에게 로그아웃 버튼을 노출한다', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(sessionPayload(true))
    renderWithLogout()
    expect(await screen.findByRole('button', { name: '로그아웃' })).toBeInTheDocument()
  })

  it('비로그인 상태에서는 로그아웃 버튼을 노출하지 않는다', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(sessionPayload(false))
    renderWithLogout()
    await waitFor(() => expect(screen.queryByRole('button', { name: '로그아웃' })).not.toBeInTheDocument())
  })

  it('로그아웃을 누르면 서버 세션을 끊고 비로그인 상태로 돌아간다', async () => {
    const user = userEvent.setup()
    window.history.replaceState({}, '', '/?auth=success')
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(sessionPayload(true))
      .mockResolvedValueOnce({ ok: true, status: 204 } as Response)

    renderWithLogout()

    await user.click(await screen.findByRole('button', { name: '로그아웃' }))

    expect(globalThis.fetch).toHaveBeenCalledWith(
      '/api/auth/logout',
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    )
    await waitFor(() => expect(screen.queryByRole('button', { name: '로그아웃' })).not.toBeInTheDocument())
    expect(screen.queryByRole('dialog', { name: loginTitle })).not.toBeInTheDocument()
  })

  it('세션이 이미 만료돼 401이 와도 로그아웃 성공으로 처리한다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(sessionPayload(true))
      .mockResolvedValueOnce({ ok: false, status: 401 } as Response)

    renderWithLogout()

    await user.click(await screen.findByRole('button', { name: '로그아웃' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: '로그아웃' })).not.toBeInTheDocument())
  })

  it('로그아웃 요청이 실패하면 로그인 상태를 유지한다', async () => {
    const user = userEvent.setup()
    window.history.replaceState({}, '', '/admin/ai-usage')
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(sessionPayload(true))
      .mockResolvedValueOnce({ ok: false, status: 500 } as Response)

    renderWithLogout()

    await user.click(await screen.findByRole('button', { name: '로그아웃' }))
    await waitFor(() => expect(screen.getByRole('button', { name: '로그아웃' })).toBeInTheDocument())
    expect(window.location.pathname).toBe('/admin/ai-usage')
  })
})
