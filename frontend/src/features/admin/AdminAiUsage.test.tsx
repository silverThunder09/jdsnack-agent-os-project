import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../App'

type Json = Record<string, unknown> | unknown[]

function json(payload: Json, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload } as Response
}

function session(role: 'USER' | 'ADMIN') {
  return json({
    success: true,
    data: { authenticated: true, user: { id: 'user-1', email: 'user@example.com', displayName: '테스트', role } },
  })
}

const summary = {
  from: '2026-12-01',
  to: '2026-12-03',
  todayCostUsd: 0.0123,
  periodCostUsd: 0.4567,
  krwPerUsd: 1400,
  callCount: 120,
  userCount: 2,
  failureCount: 3,
  failureRate: 0.025,
  uncostedCallCount: 2,
  byFeature: [{ feature: 'MATCH', callCount: 40, costUsd: 0.2, totalTokens: 120000, avgLatencyMs: 5300 }],
  byModel: [{ model: 'gemini-2.5-flash', callCount: 120, costUsd: 0.4567 }],
}

const emptySummary = { ...summary, todayCostUsd: 0, periodCostUsd: 0, callCount: 0, failureCount: 0, failureRate: 0, uncostedCallCount: 0, byFeature: [], byModel: [] }

const daily = Array.from({ length: 30 }, (_, index) => ({
  date: `2026-11-${String(index + 1).padStart(2, '0')}`,
  callCount: index === 29 ? 4 : 0,
  failureCount: 0,
  costUsd: index === 29 ? 0.05 : 0,
  totalTokens: index === 29 ? 3000 : 0,
}))

const calls = {
  items: [
    {
      callId: 'c1', createdAt: '2026-12-03T14:05:00+09:00', feature: 'MATCH', model: 'gemini-2.5-flash', promptVersion: 'match-v1',
      promptTokens: 1200, outputTokens: 300, thinkingTokens: 500, cachedTokens: 0, latencyMs: 5300,
      status: 'SUCCESS', failureCode: null, httpStatus: 200, costUsd: 0.0023, userRef: 'a1b2c3d4',
    },
    {
      callId: 'c2', createdAt: '2026-12-03T14:00:00+09:00', feature: 'INTERVIEW', model: 'unknown-model', promptVersion: null,
      promptTokens: null, outputTokens: null, thinkingTokens: null, cachedTokens: null, latencyMs: 60000,
      status: 'FAILURE', failureCode: 'TIMEOUT', httpStatus: null, costUsd: null, userRef: null,
    },
  ],
  page: 0,
  size: 50,
  totalCount: 2,
}

const account = {
  userRef: 'a1b2c3d4', role: 'ADMIN', joinedAt: '2026-11-02T09:00+09:00', todayUsedCount: 5, dailyLimit: 5,
}

const userUsage = { ...account, callCount: 120, failureCount: 3, costUsd: 0.4567, lastCalledAt: '2026-12-03T15:05+09:00' }
const detail = {
  ...account,
  lastSevenDays: [{ date: '2026-12-03', analysisCount: 5 }],
  byFeature: [{ feature: 'MATCH', callCount: 40, costUsd: 0.2 }],
}

function routeAdminApi(responses: {
  summary?: Response; daily?: Response; calls?: Response; users?: (url: URL) => Response; detail?: Response
}) {
  vi.mocked(globalThis.fetch).mockImplementation(async (input) => {
    const url = String(input)
    if (url.includes('/api/admin/ai-usage/summary')) return responses.summary ?? json({ success: true, data: summary })
    if (url.includes('/api/admin/ai-usage/daily')) return responses.daily ?? json({ success: true, data: daily })
    if (url.includes('/api/admin/ai-usage/calls')) return responses.calls ?? json({ success: true, data: calls })
    if (url.includes('/api/admin/ai-usage/users/')) return responses.detail ?? json({ success: true, data: detail })
    if (url.includes('/api/admin/ai-usage/users?')) {
      const parsed = new URL(url, window.location.origin)
      const q = parsed.searchParams.get('q') ?? ''
      return responses.users?.(parsed) ?? json({
        success: true,
        data: { items: account.userRef.startsWith(q) ? [userUsage] : [], page: 0, size: 20, totalCount: 1 },
      })
    }
    throw new Error(`unexpected fetch ${url}`)
  })
}

describe('AI 사용량 관리자 대시보드 (TC-12·TC-14)', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
    window.localStorage.clear()
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    window.history.replaceState({}, '', '/')
  })

  it('USER에게는 관리자 메뉴가 없다', async () => {
    window.history.replaceState({}, '', '/')
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(session('USER'))

    render(<App />)

    await userEvent.setup().click(await screen.findByRole('button', { name: '내 계정' }))
    expect(screen.getByRole('button', { name: '로그아웃' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /AI 사용량/ })).not.toBeInTheDocument()
  })

  it('ADMIN은 메뉴로 들어가 카드·추이·비중·로그 표를 본다', async () => {
    window.history.replaceState({}, '', '/')
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(session('ADMIN'))
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: '내 계정' }))

    routeAdminApi({})
    await user.click(screen.getByRole('button', { name: /AI 사용량/ }))

    expect(await screen.findByRole('heading', { name: 'AI 사용량', level: 1 })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/admin/ai-usage')
    expect(await screen.findByText('$0.0123')).toBeInTheDocument()
    expect(screen.getByText('약 639원')).toBeInTheDocument()
    expect(screen.getByText('2.5%')).toBeInTheDocument()
    expect(screen.getByText('비용 미계산 2건')).toBeInTheDocument()
    expect(screen.getByText('사용자 2명')).toBeInTheDocument()
    expect(screen.getAllByText(/실제 청구와 다를 수 있어요/).length).toBeGreaterThan(0)
    expect(screen.getByRole('list', { name: '일별 예상 비용과 호출 수' }).children).toHaveLength(30)
    expect(within(screen.getByRole('table', { name: '기능별' })).getByText('JD 매칭')).toBeInTheDocument()
    await user.click(screen.getByText('모델별 사용량'))
    expect(within(screen.getByRole('table', { name: '모델별' })).getByText('gemini-2.5-flash')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'AI 품질 평가' })).toHaveTextContent('표시할 AI 품질 평가 데이터가 없습니다.')

    const failureRow = (await screen.findByText('실패 TIMEOUT')).closest('tr')
    expect(failureRow).not.toBeNull()
    expect(within(failureRow as HTMLElement).getByText('미계산')).toBeInTheDocument()
    expect(screen.getByText('12/03 14:05')).toBeInTheDocument()
  })

  it('TC-12 기간 선택을 요약·그래프·사용자·호출 로그에 함께 적용한다', async () => {
    window.history.replaceState({}, '', '/admin/ai-usage')
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(session('ADMIN'))
    routeAdminApi({})
    render(<App />)
    const user = userEvent.setup()

    await screen.findByText('30일 예상 비용')
    expect(screen.getByRole('button', { name: '30일' })).toHaveAttribute('aria-pressed', 'true')
    const callStart = vi.mocked(globalThis.fetch).mock.calls.length
    await user.click(screen.getByRole('button', { name: '7일' }))
    expect(await screen.findByText('7일 예상 비용')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '최근 7일 일별 예상 비용' })).toBeInTheDocument()

    const requests = vi.mocked(globalThis.fetch).mock.calls.slice(callStart)
      .map(([input]) => new URL(String(input), window.location.origin))
    expect(requests.map(({ pathname }) => pathname.split('/').at(-1)).sort()).toEqual(['calls', 'daily', 'summary', 'users'])
    expect(new Set(requests.map(({ searchParams }) => searchParams.get('from'))).size).toBe(1)
    expect(new Set(requests.map(({ searchParams }) => searchParams.get('to'))).size).toBe(1)
    const { searchParams } = requests[0]
    expect(Date.parse(searchParams.get('to') ?? '') - Date.parse(searchParams.get('from') ?? '')).toBe(6 * 86_400_000)
  })

  it('TC-14 사용자 목록을 페이지 이동하고 검색 후 키보드로 상세와 로그를 연다', async () => {
    window.history.replaceState({}, '', '/admin/ai-usage')
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(session('ADMIN'))
    routeAdminApi({
      users: (url) => {
        const q = url.searchParams.get('q') ?? ''
        const page = Number(url.searchParams.get('page'))
        return json({ success: true, data: {
          items: account.userRef.startsWith(q) ? [userUsage] : [], page, size: 20, totalCount: q ? 1 : 21,
        } })
      },
    })
    render(<App />)
    const user = userEvent.setup()
    const pager = await screen.findByRole('navigation', { name: '사용자 목록 페이지' })
    await user.click(within(pager).getByRole('button', { name: '다음' }))
    expect(await screen.findByText('2 / 2')).toBeInTheDocument()

    const search = screen.getByRole('searchbox', { name: '사용자 코드 검색' })
    fireEvent.change(search, { target: { value: 'q' } })
    expect(screen.getByRole('alert')).toHaveTextContent('사용자 코드는 0~9, a~f로 된 8자리예요.')
    const requested = (query: string) => vi.mocked(globalThis.fetch).mock.calls.some(
      ([url]) => new URL(String(url), window.location.origin).searchParams.get('q') === query,
    )
    vi.useFakeTimers()
    try {
      fireEvent.change(search, { target: { value: 'ff' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(300) })
      expect(screen.getByText('‘ff’로 시작하는 사용자 코드가 없어요.')).toBeInTheDocument()

      fireEvent.change(search, { target: { value: 'a1b' } })
      await act(async () => { await vi.advanceTimersByTimeAsync(299) })
      expect(requested('a1b')).toBe(false)
      await act(async () => { await vi.advanceTimersByTimeAsync(1) })
      expect(requested('a1b')).toBe(true)
      expect(requested('q')).toBe(false)
    } finally {
      vi.useRealTimers()
    }
    const button = screen.getByRole('button', { name: '사용자 a1b2c3d4 자세히 보기' })
    expect(vi.mocked(globalThis.fetch).mock.calls.some(([url]) => String(url).includes('q=a1b&page=0'))).toBe(true)
    search.focus()
    await user.tab()
    expect(button).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(await screen.findByText('오늘 한도를 모두 썼어요')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '2026-12-03 5회' })).toBeInTheDocument()
    expect(screen.getByText('가입 2026-11-02')).toBeInTheDocument()

    await user.click(screen.getByRole('link', { name: '이 사용자의 호출 로그 보기' }))
    expect(screen.getByRole('heading', { name: '최근 호출 로그' })).toHaveFocus()
    expect(vi.mocked(globalThis.fetch).mock.calls.some(([url]) => String(url).includes('userRef=a1b2c3d4&page=0'))).toBe(true)
    await user.click(screen.getByRole('button', { name: '사용자 필터 지우기' }))
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: '사용자 필터 지우기' })).not.toBeInTheDocument()
    expect(String(vi.mocked(globalThis.fetch).mock.lastCall?.[0])).not.toContain('userRef=')
  })

  it('TC-14 충돌 안내를 보여주고 로그 행에서도 사용자를 선택할 수 있다', async () => {
    window.history.replaceState({}, '', '/admin/ai-usage')
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(session('ADMIN'))
    routeAdminApi({ detail: json({
      success: false,
      error: { code: 'AMBIGUOUS_USER_REF', message: '같은 코드로 시작하는 사용자가 여럿이에요. 호출 로그에서 골라 주세요.' },
    }, 409) })
    render(<App />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: '호출 사용자 a1b2c3d4 선택' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('같은 코드로 시작하는 사용자가 여럿이에요.')
    expect(screen.getByRole('heading', { name: '사용자별 사용량' })).toHaveFocus()
  })

  it('필터를 바꾸면 조건을 담아 호출 로그를 다시 부른다', async () => {
    window.history.replaceState({}, '', '/admin/ai-usage')
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(session('ADMIN'))
    routeAdminApi({})
    render(<App />)
    const user = userEvent.setup()

    await screen.findByText('실패 TIMEOUT')
    await user.selectOptions(screen.getByLabelText('결과'), 'FAILURE')

    await waitFor(() => {
      const urls = vi.mocked(globalThis.fetch).mock.calls.map(([input]) => String(input))
      expect(urls.some((url) => url.includes('/calls?') && url.includes('status=FAILURE') && url.includes('page=0'))).toBe(true)
    })
  })

  it.each([204, 401])('TC-02 관리자 화면에서 로그아웃 응답이 %i이면 공개 홈과 루트 주소로 돌아간다', async (status) => {
    window.history.replaceState({}, '', '/admin/ai-usage')
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(session('ADMIN'))
    routeAdminApi({})
    render(<App />)
    const user = userEvent.setup()

    await screen.findByText('실패 TIMEOUT')
    vi.mocked(globalThis.fetch).mockResolvedValueOnce({ ok: status === 204, status } as Response)
    await user.click(screen.getByRole('button', { name: '내 계정' }))
    await user.click(screen.getByRole('button', { name: '로그아웃' }))

    expect(await screen.findByRole('button', { name: 'Google 계정으로 로그인' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/')
  })

  it('자기소개서 초안 호출·비용을 기능별로 보여주고 기능 필터로 따로 조회한다', async () => {
    window.history.replaceState({}, '', '/admin/ai-usage')
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(session('ADMIN'))
    routeAdminApi({
      summary: json({
        success: true,
        data: {
          ...summary,
          byFeature: [{ feature: 'COVER_LETTER', callCount: 7, costUsd: 0.031, totalTokens: 42000, avgLatencyMs: 8000 }],
        },
      }),
    })
    render(<App />)
    const user = userEvent.setup()

    const featureTable = await screen.findByRole('table', { name: '기능별' })
    expect(within(featureTable).getByText('자기소개서 초안')).toBeInTheDocument()
    await screen.findByText('실패 TIMEOUT')
    await user.selectOptions(screen.getByLabelText('기능'), 'COVER_LETTER')

    await waitFor(() => {
      const urls = vi.mocked(globalThis.fetch).mock.calls.map(([input]) => String(input))
      expect(urls.some((url) => url.includes('/calls?') && url.includes('feature=COVER_LETTER'))).toBe(true)
    })
  })

  it('USER가 주소로 직접 들어오면 권한 없음 안내와 홈 링크를 본다', async () => {
    window.history.replaceState({}, '', '/admin/ai-usage')
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(session('USER'))
    const forbidden = () => json({ success: false, data: null, error: { code: 'ADMIN_FORBIDDEN', message: '관리자 권한이 필요합니다.' } }, 403)
    routeAdminApi({ summary: forbidden(), daily: forbidden() })
    render(<App />)
    const user = userEvent.setup()

    expect(await screen.findByRole('heading', { name: '관리자만 볼 수 있어요' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'AI 품질 평가' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '홈으로' }))
    expect(window.location.pathname).toBe('/')
  })

  it('비로그인 사용자가 관리자 주소로 들어오면 관리자 조회를 시작하지 않는다', async () => {
    window.history.replaceState({}, '', '/admin/ai-usage')
    const fetchMock = vi.mocked(globalThis.fetch)
    fetchMock.mockResolvedValueOnce(json({ success: true, data: { authenticated: false, user: null } }))

    await act(async () => { render(<App />) })

    expect(screen.getByRole('button', { name: 'Google 계정으로 로그인' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'AI 품질 평가' })).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('데이터가 없으면 빈 상태 문구를 보여준다', async () => {
    window.history.replaceState({}, '', '/admin/ai-usage')
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(session('ADMIN'))
    routeAdminApi({
      summary: json({ success: true, data: emptySummary }),
      daily: json({ success: true, data: daily.map((day) => ({ ...day, callCount: 0, costUsd: 0 })) }),
      calls: json({ success: true, data: { items: [], page: 0, size: 50, totalCount: 0 } }),
    })
    render(<App />)

    expect(await screen.findByText('최근 30일 동안 기록된 AI 호출이 없습니다.')).toBeInTheDocument()
    expect(screen.getByText('이 기간에 기록된 AI 호출이 없습니다.')).toBeInTheDocument()
    expect(await screen.findByText('조건에 맞는 호출 기록이 없습니다.')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'AI 품질 평가' })).toHaveTextContent('표시할 AI 품질 평가 데이터가 없습니다.')
  })
})
