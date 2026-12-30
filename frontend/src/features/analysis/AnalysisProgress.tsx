import { LineIcon } from '../../components/LineIcon'
import type { AnalysisProgressState } from './analysisProgressState'

/** 진행 목록 옆에 붙는 실제 값. 받지 못한 값은 표시하지 않는다. */
export interface AnalysisRunInfo {
  dutyCount?: number
  resumeLength?: number
  resumePages?: number
  includeInterview?: boolean
}

type StepState = 'done' | 'now' | 'wait'

const stepStateLabels: Record<StepState, string> = { done: '완료', now: '진행 중', wait: '기다리는 중' }

function RunningSteps({ info }: { info: AnalysisRunInfo }) {
  const steps: { label: string; state: StepState; note?: string }[] = [
    { label: '공고 읽기', state: 'done', note: info.dutyCount ? `주요업무 ${info.dutyCount}개` : undefined },
    { label: '이력서 읽기', state: 'done', note: info.resumePages ? `${info.resumePages}쪽`
      : info.resumeLength ? `${info.resumeLength.toLocaleString('ko-KR')}자` : undefined },
    { label: '주요업무마다 근거 찾기', state: 'now' },
    ...(info.includeInterview ? [{ label: '면접 예상 질문 만들기', state: 'wait' as const }] : []),
  ]
  return (
    <ol className="line-list analysis-progress__steps">
      {steps.map(({ label, state, note }) => (
        <li key={label} data-state={state}>
          {state === 'done' ? <LineIcon name="check" strokeWidth={2.6} /> : <span className="analysis-progress__dot" aria-hidden="true" />}
          <span className="line-list__text">{label}</span>
          <small>{note ?? stepStateLabels[state]}</small>
        </li>
      ))}
    </ol>
  )
}

function failureMessage(state: AnalysisProgressState): string {
  const resume = state.tasks.resume
  if (resume?.status === 'failed') {
    return resume.message ?? '이력서 분석을 완료하지 못했습니다. 입력을 확인한 뒤 새 분석을 시작해 주세요.'
  }
  return state.tasks.match?.message ?? '잠시 후 새 분석을 시작해 주세요.'
}

export function AnalysisProgress({ state, info = {} }: { state: AnalysisProgressState; info?: AnalysisRunInfo }) {
  if (state.status === 'idle' || state.status === 'succeeded') return null
  const isRunning = state.status === 'running'

  return (
    <section className="analysis-progress" aria-label="분석 진행 상태" aria-live="polite" aria-busy={isRunning}>
      {isRunning ? <>
        <h1>이력서에서 <br className="phone-break" />근거를 찾고 있어요</h1>
        <p className="page-sub">30초쯤 걸려요.</p>
        <div className="analysis-progress__bar" role="progressbar" aria-label="분석 진행" />
        <RunningSteps info={info} />
        <p className="caption">이력서에 없는 경험은 ‘근거 없음’으로 알려 드려요.</p>
      </> : <>
        <h1>분석을 완료하지 못했습니다</h1>
        <p className="page-sub">{failureMessage(state)}</p>
      </>}
    </section>
  )
}
