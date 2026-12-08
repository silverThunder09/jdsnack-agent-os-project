import { ANALYSIS_FLOW_STEPS, type AnalysisInputStep } from './analysisUtils'

interface AnalysisStepperProps {
  currentStep: AnalysisInputStep
  isStepDone: (step: AnalysisInputStep) => boolean
  /** 지정하면 이동 가능한 단계를 버튼으로 표시한다. */
  canSelectStep?: (step: AnalysisInputStep) => boolean
  onSelectStep?: (step: AnalysisInputStep) => void
}

export function AnalysisStepper({ currentStep, isStepDone, canSelectStep, onSelectStep }: AnalysisStepperProps) {
  const current = ANALYSIS_FLOW_STEPS.find((item) => item.step === currentStep)
  return (
    <nav className="analysis-stepper" aria-label="분석 단계">
      <p className="analysis-stepper__status" aria-live="polite">
        <span className="analysis-stepper__count">{currentStep} / {ANALYSIS_FLOW_STEPS.length}단계</span>
        <span className="sr-only"> 현재 단계: </span>
        <span className="analysis-stepper__current">{current?.label}</span>
      </p>
      <ol className="analysis-stepper__list">
        {ANALYSIS_FLOW_STEPS.map(({ step, label }) => {
          const isCurrent = step === currentStep
          const isDone = !isCurrent && isStepDone(step)
          const state = isCurrent ? 'current' : isDone ? 'done' : 'todo'
          const content = (
            <>
              <span className="analysis-stepper__index" aria-hidden="true">{isDone ? '✓' : step}</span>
              <span className="analysis-stepper__label">{label}</span>
              <span className="sr-only">{isCurrent ? ' (현재 단계)' : isDone ? ' (완료)' : ' (미완료)'}</span>
            </>
          )
          const selectable = !isCurrent && onSelectStep && canSelectStep?.(step)
          return (
            <li key={step} className={`analysis-stepper__item analysis-stepper__item--${state}`}>
              {selectable ? (
                <button type="button" className="analysis-stepper__target" onClick={() => onSelectStep(step)}>
                  {content}
                </button>
              ) : (
                <span className="analysis-stepper__target" aria-current={isCurrent ? 'step' : undefined}>
                  {content}
                </span>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
