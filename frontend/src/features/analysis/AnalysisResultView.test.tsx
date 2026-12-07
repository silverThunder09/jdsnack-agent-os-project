import { cleanup, render, screen, within } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type { MatchPreviewResult, ResultState } from '../../types/diagnosis'
import { AnalysisResultView } from './AnalysisResultView'
import { createIdleAnalysisProgressState } from './analysisProgressState'

function match(overrides: Partial<MatchPreviewResult> = {}): MatchPreviewResult {
  return {
    matchingScore: 72,
    summary: '요약',
    strengths: ['강점'],
    gaps: ['배포 경험 근거가 약합니다.', 'Kafka 경험이 보이지 않습니다.'],
    suggestions: ['제안'],
    matchedKeywords: [],
    partialKeywords: [],
    missingKeywords: [],
    ...overrides,
  }
}

function renderView(matchPreview: MatchPreviewResult) {
  const previewResult: ResultState = { status: 'success', title: '완료', message: '완료', matchPreview }
  const idle: ResultState = { status: 'idle', title: '', message: '' }
  render(
    <AnalysisResultView
      submittedOptions={{ jdMatch: true, ats: false, sentence: false, keyword: false }}
      previewResult={previewResult}
      atsResult={idle}
      sentenceResult={idle}
      resultRef={createRef<HTMLElement>()}
      handleExportResult={() => {}}
      handlePrintResult={() => {}}
      handleNewAnalysis={() => {}}
      analysisProgress={createIdleAnalysisProgressState()}
    />,
  )
  return screen.getByRole('heading', { name: 'Gap' }).closest('section') as HTMLElement
}

describe('JD 적합도 Gap 보강 (TC-306-01, TC-306-02)', () => {
  afterEach(() => cleanup())

  it('각 Gap에 JD 근거와 이력서 수정 예시를, 근거 없는 Gap에는 보강 방법 안내를 구분해 표시한다', () => {
    const section = renderView(match({
      gapDetails: [
        { jdEvidence: 'CI/CD 파이프라인 운영 경험', rewriteExamples: ['GitHub Actions로 배포 절차를 자동화했습니다.', '배포 실패 시 롤백 절차를 문서화했습니다.'], improvementAdvice: null },
        { jdEvidence: 'Kafka 기반 이벤트 처리', rewriteExamples: [], improvementAdvice: '실제 경험을 확인하고 없다면 실습으로 근거를 만드세요.' },
      ],
    }))

    const items = within(section).getAllByRole('listitem').filter((item) => item.classList.contains('gap-item'))
    expect(items).toHaveLength(2)
    expect(within(items[0]).getByText('CI/CD 파이프라인 운영 경험')).toBeInTheDocument()
    expect(within(items[0]).getByText('이력서 수정 예시')).toBeInTheDocument()
    expect(within(items[0]).getByText('GitHub Actions로 배포 절차를 자동화했습니다.')).toBeInTheDocument()
    expect(within(items[0]).queryByText('이력서에 관련 경험이 없음: 보강 방법 제안')).not.toBeInTheDocument()

    expect(within(items[1]).getByText('Kafka 기반 이벤트 처리')).toBeInTheDocument()
    expect(within(items[1]).getByRole('note')).toHaveTextContent('이력서에 관련 경험이 없음: 보강 방법 제안')
    expect(within(items[1]).getByRole('note')).toHaveTextContent('실제 경험을 확인하고 없다면 실습으로 근거를 만드세요.')
    expect(within(items[1]).queryByText('이력서 수정 예시')).not.toBeInTheDocument()
  })

  it('gapDetails가 없는 이전 결과도 기존 Gap 문구만으로 오류 없이 표시한다', () => {
    const section = renderView(match())

    expect(within(section).getByText('배포 경험 근거가 약합니다.')).toBeInTheDocument()
    expect(within(section).getByText('Kafka 경험이 보이지 않습니다.')).toBeInTheDocument()
    expect(within(section).queryByText('JD 근거')).not.toBeInTheDocument()
  })
})
