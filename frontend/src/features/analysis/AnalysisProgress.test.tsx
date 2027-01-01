import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { AnalysisProgress } from './AnalysisProgress'
import { createAnalysisProgressState, updateAnalysisTask } from './analysisProgressState'

describe('AnalysisProgress', () => {
  afterEach(() => cleanup())

  it('실제 값만 붙여 지금 하는 일을 알리고 가짜 진행률은 보여 주지 않는다', () => {
    const state = updateAnalysisTask(createAnalysisProgressState(1), 'resume', 'running')

    render(<AnalysisProgress state={state} info={{ dutyCount: 5, resumeLength: 3200, includeInterview: true }} />)

    expect(screen.getByRole('region', { name: '분석 진행 상태' })).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByRole('heading', { name: '이력서에서 근거를 찾고 있어요' })).toBeInTheDocument()
    expect(screen.getAllByRole('listitem').map(({ textContent }) => textContent)).toEqual([
      '공고 읽기주요업무 5개', '이력서 읽기3,200자', '주요업무마다 근거 찾기진행 중', '면접 예상 질문 만들기기다리는 중',
    ])
    expect(screen.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow')
    expect(screen.queryByText(/%/)).not.toBeInTheDocument()
  })

  it('#702 PDF 쪽수를 받으면 글자 수 대신 쪽수를 붙인다', () => {
    const state = updateAnalysisTask(createAnalysisProgressState(1), 'resume', 'running')
    render(<AnalysisProgress state={state} info={{ resumeLength: 3200, resumePages: 2 }} />)
    expect(screen.getByText('이력서 읽기').closest('li')).toHaveTextContent('이력서 읽기2쪽')
  })

  it('모르는 값은 비워 두고, 끝나면 결과 화면에 자리를 넘긴다', () => {
    let state = createAnalysisProgressState(1)
    const { rerender } = render(<AnalysisProgress state={updateAnalysisTask(state, 'resume', 'running')} />)
    expect(screen.queryByText(/주요업무 \d+개/)).not.toBeInTheDocument()
    expect(screen.queryByText('면접 예상 질문 만들기')).not.toBeInTheDocument()

    for (const key of ['resume', 'match'] as const) state = updateAnalysisTask(state, key, 'succeeded')
    rerender(<AnalysisProgress state={state} />)
    expect(screen.queryByRole('region', { name: '분석 진행 상태' })).not.toBeInTheDocument()
  })

  it('shows quota guidance instead of the generic analysis failure', () => {
    let state = createAnalysisProgressState(1)
    state = updateAnalysisTask(state, 'resume', 'failed', {
      code: 'AI_QUOTA_EXCEEDED',
      message: '오늘 사용할 수 있는 AI 분석 횟수를 초과했습니다. 남은 횟수: 0/20회. 다음 이용 가능 시각: 2026. 9. 18. 오전 12:00',
    })
    state = updateAnalysisTask(state, 'match', 'skipped', { message: '이력서 분석이 완료되지 않아 실행하지 못했습니다.' })

    render(<AnalysisProgress state={state} />)

    expect(screen.getByText(/남은 횟수: 0\/20회/)).toBeInTheDocument()
    expect(screen.queryByText('이력서 분석을 완료하지 못했습니다. 입력을 확인한 뒤 새 분석을 시작해 주세요.')).not.toBeInTheDocument()
  })
})
