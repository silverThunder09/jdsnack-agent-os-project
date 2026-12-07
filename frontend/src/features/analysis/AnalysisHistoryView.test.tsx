import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AnalysisHistoryDetail } from '../../types/diagnosis'
import { AnalysisHistoryView } from './AnalysisHistoryView'
import { buildAnalysisHistoryMarkdown } from './analysisUtils'

function detail(
  status: AnalysisHistoryDetail['status'],
  hasResult = true,
  feedback: AnalysisHistoryDetail['feedback'] = null,
  sourceSite: string | null = null,
  fetchMode: string | null = null,
): AnalysisHistoryDetail {
  return {
    id: 'history-1', status, createdAt: '2026-07-19T12:00:00Z',
    input: { resumeText: 'resume', jdInputType: sourceSite === 'jobkorea' ? 'JOBKOREA_URL' : 'TEXT', jdText: 'jd', sourceUrl: null, sourceSite, fetchMode },
    result: hasResult ? {
      diagnosis: { score: 84, summary: '요약', strengths: [], improvements: [], sourceText: '원문' },
      match: null,
    } : null,
    failure: status === 'FAILED' ? { code: 'INTERNAL_ERROR', message: '실패' } : null,
    feedback,
  }
}

function renderView(selectedHistory: AnalysisHistoryDetail) {
  return render(
    <AnalysisHistoryView
      histories={[]}
      selectedHistory={selectedHistory}
      isLoading={false}
      error=""
      onLoad={async () => undefined}
      onSelect={async () => undefined}
      onDelete={async () => undefined}
      onExport={vi.fn()}
    />,
  )
}

describe('AnalysisHistoryView 내보내기', () => {
  afterEach(() => cleanup())

  it('성공 이력에서 내보내기 버튼을 활성화한다', () => {
    renderView(detail('SUCCEEDED'))
    expect(screen.getByRole('button', { name: '내보내기' })).toBeEnabled()
  })

  it('진행 중·실패 이력에서는 내보내기를 비활성화하고 안내한다', () => {
    const { rerender } = renderView(detail('RUNNING'))
    expect(screen.getByRole('button', { name: '내보내기' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('분석이 완료된 이력만 내보낼 수 있습니다.')

    rerender(
      <AnalysisHistoryView
        histories={[]}
        selectedHistory={detail('FAILED')}
        isLoading={false}
        error=""
        onLoad={async () => undefined}
        onSelect={async () => undefined}
        onDelete={async () => undefined}
        onExport={vi.fn()}
      />,
    )
    expect(screen.getByRole('button', { name: '내보내기' })).toBeDisabled()
  })

  it('저장 결과가 없으면 내보내기를 비활성화한다', () => {
    renderView(detail('SUCCEEDED', false))
    expect(screen.getByRole('button', { name: '내보내기' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('저장된 분석 결과가 없어 내보낼 수 없습니다.')
  })

  it('성공 이력의 내보내기 클릭을 부모에 위임한다', async () => {
    const onExport = vi.fn()
    const user = userEvent.setup()
    render(
      <AnalysisHistoryView
        histories={[]}
        selectedHistory={detail('SUCCEEDED')}
        isLoading={false}
        error=""
        onLoad={async () => undefined}
        onSelect={async () => undefined}
        onDelete={async () => undefined}
        onExport={onExport}
      />,
    )

    await user.click(screen.getByRole('button', { name: '내보내기' }))
    expect(onExport).toHaveBeenCalledOnce()
  })

  it('잡코리아 OCR 이력은 출처와 OCR 저장 사실을 표시한다', () => {
    renderView(detail('SUCCEEDED', true, null, 'jobkorea', 'image-ocr'))

    expect(screen.getByRole('heading', { name: '잡코리아' })).toBeInTheDocument()
    expect(screen.getByText('이미지 공고를 OCR로 인식해 저장한 JD')).toBeInTheDocument()
  })
})

describe('이전 분석 이력', () => {
  afterEach(() => cleanup())

  it.each([false, true])('이전 전용 필드 유무(%s)에 관계없이 지원하는 결과를 표시하고 내보낸다', (legacyFields) => {
    const history = {
      ...detail('SUCCEEDED'),
      result: {
        diagnosis: { score: 84, summary: '진단 요약', strengths: [], improvements: [], sourceText: '원문' },
        match: {
          matchingScore: 79, summary: '적합도 요약', strengths: [], gaps: [], suggestions: [],
          matchedKeywords: [], partialKeywords: [], missingKeywords: ['Kubernetes'],
        },
        ...(legacyFields ? { ats: { atsScore: 72 }, keyword: { label: '이전 키워드 분석' } } : {}),
      },
    }
    renderView(history)

    expect(screen.getByRole('heading', { name: '이력서 진단' })).toBeInTheDocument()
    expect(screen.getByText('79점')).toBeInTheDocument()
    expect(screen.queryByText(/ATS|이전 키워드 분석|72점/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '내보내기' })).toBeEnabled()
    expect(buildAnalysisHistoryMarkdown(history)).toContain('Kubernetes')
    expect(buildAnalysisHistoryMarkdown(history)).not.toMatch(/ATS|이전 키워드 분석|72점/)
  })

  it('JD 적합도 이력은 결과 화면과 같은 점수·보강할 점 우선 구성으로 표시한다', () => {
    renderView({
      ...detail('SUCCEEDED'),
      result: {
        diagnosis: null,
        match: {
          matchingScore: 79, summary: '적합도 요약', strengths: ['운영 경험'], gaps: ['테스트 근거 부족'], suggestions: ['테스트 성과 보강'],
          matchedKeywords: [], partialKeywords: [], missingKeywords: ['Kubernetes'],
        },
      },
    })

    const hero = screen.getByRole('region', { name: '분석 점수 요약' })
    expect(within(hero).getByText('79점')).toBeInTheDocument()
    expect(within(hero).getByText('적합도 요약')).toBeInTheDocument()
    const order = ['보강할 점과 제안', '누락 키워드', '강점'].map((name) => screen.getByRole('heading', { name }))
    expect(order[0].compareDocumentPosition(order[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(order[1].compareDocumentPosition(order[2]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(hero.compareDocumentPosition(screen.getByRole('heading', { name: '제출한 JD' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('기존 의견을 보여주고 새 피드백 제출과 재시도를 제공하지 않는다', () => {
    renderView(detail('SUCCEEDED', true, {
      rating: 'DISLIKE',
      comment: '아쉬웠어요',
      updatedAt: '2026-07-21T12:00:00Z',
    }))

    expect(screen.getByText('아쉬웠어요')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '피드백 보내기' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '재시도' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '삭제' })).toBeEnabled()
  })
})
