import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAnalysisHistory } from './useAnalysisHistory'

function payload(data: unknown, ok = true) {
  return {
    ok,
    status: ok ? 200 : 500,
    json: async () => ({ success: ok, data: ok ? data : null, error: ok ? null : { code: 'INTERNAL_ERROR', message: '서버 오류' }, timestamp: '' }),
  } as Response
}

const histories = ['h1', 'h2', 'h3', 'h4', 'h5'].map((id) => ({
  id, status: 'SUCCEEDED', createdAt: '2026-12-01T00:00:00Z', jdLabel: '직접 입력 JD', jdSourceUrl: null, summary: null,
}))

const comparison = {
  differentResumes: false,
  items: [
    { id: 'h1', createdAt: '2026-12-01T00:00:00Z', jdLabel: 'wanted', company: null, jobTitle: null, matchingScore: 70, gaps: [], missingKeywords: [] },
    { id: 'h2', createdAt: '2026-12-01T00:00:00Z', jdLabel: 'wanted', company: null, jobTitle: null, matchingScore: 80, gaps: [], missingKeywords: [] },
  ],
}

describe('useAnalysisHistory 공고 비교 선택', () => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn().mockResolvedValue(payload(histories))))
  afterEach(() => vi.unstubAllGlobals())

  it('최대 4개까지만 선택하고 해제할 수 있다', async () => {
    const { result } = renderHook(() => useAnalysisHistory())
    await act(async () => { await result.current.load() })

    act(() => {
      for (const history of histories) result.current.toggleComparison(history.id)
    })
    expect(result.current.comparisonIds).toEqual(['h1', 'h2', 'h3', 'h4'])

    act(() => result.current.toggleComparison('h2'))
    expect(result.current.comparisonIds).toEqual(['h1', 'h3', 'h4'])
  })

  it('1개만 선택하면 비교 API를 호출하지 않는다', async () => {
    const { result } = renderHook(() => useAnalysisHistory())
    act(() => result.current.toggleComparison('h1'))

    await act(async () => { await result.current.compare() })

    expect(globalThis.fetch).not.toHaveBeenCalled()
    expect(result.current.comparison).toBeNull()
  })

  it('2개를 선택하면 선택 순서대로 비교를 불러오고, 목록으로 돌아가도 선택을 유지한다', async () => {
    const { result } = renderHook(() => useAnalysisHistory())
    act(() => {
      result.current.toggleComparison('h1')
      result.current.toggleComparison('h2')
    })
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(payload(comparison))

    await act(async () => { await result.current.compare() })

    expect(globalThis.fetch).toHaveBeenLastCalledWith(
      '/api/analysis-histories/compare?historyIds=h1&historyIds=h2',
      expect.objectContaining({ credentials: 'include' }),
    )
    expect(result.current.comparison).toEqual(comparison)

    act(() => result.current.closeComparison())
    expect(result.current.comparison).toBeNull()
    expect(result.current.comparisonIds).toEqual(['h1', 'h2'])
  })

  it('비교 조회가 실패하면 선택을 유지하고 다시 시도할 수 있게 안내한다', async () => {
    const { result } = renderHook(() => useAnalysisHistory())
    act(() => {
      result.current.toggleComparison('h1')
      result.current.toggleComparison('h2')
    })
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(payload(null, false))

    await act(async () => { await result.current.compare() })

    expect(result.current.comparison).toBeNull()
    expect(result.current.error).toBe('공고 비교를 불러오지 못했습니다. 다시 시도해주세요.')
    expect(result.current.comparisonIds).toEqual(['h1', 'h2'])
  })

  it('삭제되거나 목록에서 사라진 이력은 선택에서 제외한다', async () => {
    const { result } = renderHook(() => useAnalysisHistory())
    act(() => {
      result.current.toggleComparison('h1')
      result.current.toggleComparison('gone')
    })
    await act(async () => { await result.current.load() })
    expect(result.current.comparisonIds).toEqual(['h1'])

    vi.mocked(globalThis.fetch).mockResolvedValueOnce({ ok: true, status: 204 } as Response)
    await act(async () => { await result.current.remove('h1') })
    expect(result.current.comparisonIds).toEqual([])
  })
})
