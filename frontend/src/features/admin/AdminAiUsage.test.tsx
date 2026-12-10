import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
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

function routeAdminApi(responses: { summary?: Response; daily?: Response; calls?: Response }) {
  vi.mocked(globalThis.fetch).mockImplementation(async (input) => {
    const url = String(input)
    if (url.includes('/api/admin/ai-usage/summary')) return responses.summary ?? json({ success: true, data: summary })
    if (url.includes('/api/admin/ai-usage/daily')) return responses.daily ?? json({ success: true, data: daily })
    if (url.includes('/api/admin/ai-usage/calls')) return responses.calls ?? json({ success: true, data: calls })
    throw new Error(`unexpected fetch ${url}`)
  })
}

describe('AI 비용 관리자 대시보드 (TC-09)', () => {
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

    await screen.findByRole('button', { name: '분석 기록' })
    expect(screen.queryByRole('button', { name: '관리자' })).not.toBeInTheDocument()
  })

  it('ADMIN은 메뉴로 들어가 카드·추이·비중·로그 표를 본다', async () => {
    window.history.replaceState({}, '', '/')
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(session('ADMIN'))
    render(<App />)
    const user = userEvent.setup()
    const adminMenu = await screen.findByRole('button', { name: '관리자' })

    routeAdminApi({})
    await user.click(adminMenu)

    expect(await screen.findByRole('heading', { name: 'AI 비용·호출 로그' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/admin/ai-usage')
    expect(screen.getByText('$0.0123')).toBeInTheDocument()
    expect(screen.getByText('약 639원')).toBeInTheDocument()
    expect(screen.getByText('2.5%')).toBeInTheDocument()
    expect(screen.getByText('비용 미계산 2건')).toBeInTheDocument()
    expect(screen.getByText(/실제 청구액과 다를 수 있습니다/)).toBeInTheDocument()
    expect(screen.getByRole('list', { name: '일별 예상 비용과 호출 수' }).children).toHaveLength(30)
    expect(within(screen.getByRole('table', { name: '기능별' })).getByText('JD 매칭')).toBeInTheDocument()
    expect(within(screen.getByRole('table', { name: '모델별' })).getByText('gemini-2.5-flash')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'AI 품질 평가' })).toHaveTextContent('표시할 AI 품질 평가 데이터가 없습니다.')

    const failureRow = (await screen.findByText('실패 TIMEOUT')).closest('tr')
    expect(failureRow).not.toBeNull()
    expect(within(failureRow as HTMLElement).getByText('미계산')).toBeInTheDocument()
    expect(screen.getByText('12/03 14:05')).toBeInTheDocument()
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
    await user.click(screen.getByRole('button', { name: '로그아웃' }))

    expect(await screen.findByRole('button', { name: 'Google로 시작하기' })).toBeInTheDocument()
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

    expect(await screen.findByRole('heading', { name: '관리자 권한이 필요합니다' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'AI 품질 평가' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '홈으로 가기' }))
    expect(window.location.pathname).toBe('/')
  })

  it('비로그인 사용자가 관리자 주소로 들어오면 관리자 조회를 시작하지 않는다', async () => {
    window.history.replaceState({}, '', '/admin/ai-usage')
    const fetchMock = vi.mocked(globalThis.fetch)
    fetchMock.mockResolvedValueOnce(json({ success: true, data: { authenticated: false, user: null } }))

    await act(async () => { render(<App />) })

    expect(screen.getByRole('button', { name: 'Google로 시작하기' })).toBeInTheDocument()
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
