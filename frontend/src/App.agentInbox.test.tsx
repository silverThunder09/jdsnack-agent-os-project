import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'

const INBOX_HEADING = '에이전트가 찾아온 공고를 골라 쓰세요'
const PUBLIC_HEADING = /지원 버튼 누르기 전에/

function mockJsonResponse(payload: unknown) {
  return { ok: true, json: async () => payload } as Response
}

function stubFetch(authenticated: boolean) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/api/auth/session')) {
      return mockJsonResponse({
        success: true,
        data: {
          authenticated,
          user: authenticated ? { id: 'user-1', email: 'user@example.com', displayName: '테스트 사용자' } : null,
        },
      })
    }
    if (url.includes('/api/agent-inbox/postings')) {
      return mockJsonResponse({
        success: true,
        data: {
          items: [],
          nextCursor: null,
          summary: { total: 0, newCount: 0, importedCount: 0, expiredCount: 0 },
        },
      })
    }
    if (url.includes('/api/agent-inbox/key')) {
      return mockJsonResponse({ success: true, data: { hasKey: false, prefix: null, createdAt: null, lastUsedAt: null } })
    }
    return mockJsonResponse({ success: false, error: { code: 'NOT_FOUND', message: '없음' } })
  }))
}

beforeEach(() => {
  window.history.pushState({}, '', '/agent-inbox')
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  window.history.pushState({}, '', '/')
})

describe('에이전트 추천함 주소 진입', () => {
  it('로그인 사용자는 /agent-inbox에서 추천함 화면과 메뉴를 본다', async () => {
    stubFetch(true)
    render(<App />)

    expect(await screen.findByRole('heading', { name: INBOX_HEADING })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: '주요 내비게이션' })).toHaveTextContent('에이전트 추천함')
    expect(screen.getByRole('button', { name: '에이전트 추천함' })).toHaveAttribute('aria-current', 'page')
  })

  it('비로그인 사용자는 /agent-inbox에서 추천함 대신 공개 홈만 본다', async () => {
    stubFetch(false)
    render(<App />)

    expect(await screen.findByRole('heading', { name: PUBLIC_HEADING })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: INBOX_HEADING })).not.toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: '주요 내비게이션' })).not.toBeInTheDocument()
  })
})
