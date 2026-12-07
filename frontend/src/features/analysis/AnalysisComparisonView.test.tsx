import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AnalysisHistoryComparison, AnalysisHistorySummary } from '../../types/diagnosis'
import { AnalysisHistoryView } from './AnalysisHistoryView'

const histories: AnalysisHistorySummary[] = ['h1', 'h2', 'h3', 'h4', 'h5'].map((id, index) => ({
  id,
  status: 'SUCCEEDED',
  createdAt: `2026-12-0${index + 1}T03:00:00Z`,
  jdLabel: index % 2 === 0 ? 'wanted' : '직접 입력 JD',
  jdSourceUrl: null,
  summary: `${id} 요약`,
}))

const comparison: AnalysisHistoryComparison = {
  differentResumes: true,
  items: [
    {
      id: 'h1', createdAt: '2026-12-01T03:00:00Z', jdLabel: 'wanted', company: '스낵랩', jobTitle: '백엔드 개발자',
      matchingScore: 82, gaps: ['Kafka 운영', 'Kubernetes', '모니터링'], missingKeywords: ['Kafka', 'Kubernetes'],
    },
    {
      id: 'h2', createdAt: '2026-12-02T03:00:00Z', jdLabel: '직접 입력 JD', company: null, jobTitle: null,
      matchingScore: null, gaps: [], missingKeywords: [],
    },
  ],
}

function renderList(comparisonIds: string[], overrides: Partial<Parameters<typeof AnalysisHistoryView>[0]> = {}) {
  return render(
    <AnalysisHistoryView
      histories={histories}
      selectedHistory={null}
      isLoading={false}
      error=""
      onLoad={async () => undefined}
      onSelect={async () => undefined}
      onDelete={async () => undefined}
      onExport={vi.fn()}
      comparisonIds={comparisonIds}
      onToggleComparison={vi.fn()}
      onCompare={async () => undefined}
      onCloseComparison={vi.fn()}
      {...overrides}
    />,
  )
}

describe('분석 이력 공고 비교 선택', () => {
  afterEach(() => cleanup())

  it('0~1개 선택에서는 공고 비교 버튼이 비활성화된다', () => {
    const { rerender } = renderList([])
    expect(screen.getByRole('button', { name: '공고 비교' })).toBeDisabled()
    expect(screen.getByText('비교 선택 0/4')).toBeInTheDocument()

    rerender(
      <AnalysisHistoryView
        histories={histories} selectedHistory={null} isLoading={false} error=""
        onLoad={async () => undefined} onSelect={async () => undefined} onDelete={async () => undefined} onExport={vi.fn()}
        comparisonIds={['h1']}
      />,
    )
    expect(screen.getByRole('button', { name: '공고 비교' })).toBeDisabled()
  })

  it('2개를 고르면 비교를 열 수 있고 체크박스 선택을 부모에 위임한다', async () => {
    const user = userEvent.setup()
    const onCompare = vi.fn(async () => undefined)
    const onToggleComparison = vi.fn()
    renderList(['h1', 'h2'], { onCompare, onToggleComparison })

    await user.click(screen.getAllByRole('checkbox')[2])
    expect(onToggleComparison).toHaveBeenCalledWith('h3')

    await user.click(screen.getByRole('button', { name: '공고 비교' }))
    expect(onCompare).toHaveBeenCalledOnce()
  })

  it('4개를 고르면 나머지 항목의 체크박스를 비활성화한다', () => {
    renderList(['h1', 'h2', 'h3', 'h4'])
    const checkboxes = screen.getAllByRole('checkbox')

    expect(screen.getByRole('button', { name: '공고 비교' })).toBeEnabled()
    expect(checkboxes.slice(0, 4).every((checkbox) => (checkbox as HTMLInputElement).checked)).toBe(true)
    expect(checkboxes.slice(0, 4).every((checkbox) => !(checkbox as HTMLInputElement).disabled)).toBe(true)
    expect(checkboxes[4]).toBeDisabled()
  })
})

describe('공고 비교 화면', () => {
  afterEach(() => cleanup())

  it('공고별 점수·Gap 3개·누락 키워드를 카드로 나란히 보여준다', () => {
    renderList(['h1', 'h2'], { comparison })

    const first = screen.getByRole('article', { name: '스낵랩 · 백엔드 개발자 비교 카드' })
    expect(within(first).getByText('82점')).toBeInTheDocument()
    expect(within(first).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Kafka 운영', 'Kubernetes', '모니터링', 'Kafka', 'Kubernetes',
    ])
    expect(within(first).getByText('원티드', { exact: false })).toBeInTheDocument()

    const second = screen.getByRole('article', { name: '직접 입력 JD 비교 카드' })
    expect(within(second).getByRole('status')).toHaveTextContent('저장된 JD 적합도 결과가 없어 비교할 내용이 없습니다.')
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })

  it('Gap이 4개 이상 저장돼 있어도 3개까지만 보여준다', () => {
    const many: AnalysisHistoryComparison = {
      differentResumes: false,
      items: [{ ...comparison.items[0], gaps: ['G1', 'G2', 'G3', 'G4'], missingKeywords: [] }, comparison.items[1]],
    }
    renderList(['h1', 'h2'], { comparison: many })
    const first = screen.getByRole('article', { name: '스낵랩 · 백엔드 개발자 비교 카드' })
    expect(within(first).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['G1', 'G2', 'G3'])
  })

  it('다른 이력서가 섞이면 "이력서가 다름"을 표시하고 같으면 표시하지 않는다', () => {
    const { rerender } = renderList(['h1', 'h2'], { comparison })
    expect(screen.getByRole('note')).toHaveTextContent('이력서가 다름')

    rerender(
      <AnalysisHistoryView
        histories={histories} selectedHistory={null} isLoading={false} error=""
        onLoad={async () => undefined} onSelect={async () => undefined} onDelete={async () => undefined} onExport={vi.fn()}
        comparison={{ ...comparison, differentResumes: false }}
      />,
    )
    expect(screen.queryByText('이력서가 다름')).not.toBeInTheDocument()
  })

  it('분석 내역으로 버튼은 비교 화면을 닫는다', async () => {
    const user = userEvent.setup()
    const onCloseComparison = vi.fn()
    renderList(['h1', 'h2'], { comparison, onCloseComparison })

    await user.click(screen.getByRole('button', { name: '분석 내역으로' }))
    expect(onCloseComparison).toHaveBeenCalledOnce()
  })
})
