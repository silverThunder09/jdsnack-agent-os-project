import type { ChangeEvent, Dispatch, DragEvent, SetStateAction } from 'react'
import { useEffect, useRef } from 'react'
import type { JdFetchState } from '../../hooks/useMatchPreview'
import type { AnalysisInputStep, AnalysisReadiness, JdTab, ResumeInputTab } from './analysisUtils'
import { ACCURACY_TIPS, ANALYSIS_FLOW_STEPS, formatFileSize, JD_MAX_LENGTH } from './analysisUtils'
import { AnalysisStepper } from './AnalysisStepper'
import { UiIcon } from '../../components/UiIcon'

interface AnalysisInputViewProps {
  jdTab: JdTab
  setJdTab: (tab: JdTab) => void
  jdUrl: string
  jdText: string
  trimmedJd: string
  resumeInputTab: ResumeInputTab
  setResumeInputTab: (tab: ResumeInputTab) => void
  resumeText: string
  setResumeText: (value: string) => void
  resumeFile: File | null
  isCheckingResumeFile: boolean
  isDragging: boolean
  setIsDragging: Dispatch<SetStateAction<boolean>>
  readiness: AnalysisReadiness
  formError: string
  isFetchingJd: boolean
  jdFetchState: JdFetchState
  handleJdUrlChange: (value: string) => void
  handleJdTextChange: (value: string) => void
  handleJdFetch: () => Promise<void>
  handleFileInput: (event: ChangeEvent<HTMLInputElement>) => void
  handleDrop: (event: DragEvent<HTMLDivElement>) => void
  setFile: (file: File | null) => void
  handleStartAnalysis: () => Promise<void>
  handleResetInput: () => void
  inputStep: AnalysisInputStep
  handleSelectStep: (step: AnalysisInputStep) => void
}

export function AnalysisInputView(props: AnalysisInputViewProps) {
  const { jdTab, setJdTab, jdUrl, jdText, trimmedJd, resumeInputTab, setResumeInputTab, resumeText, setResumeText, resumeFile, isCheckingResumeFile, isDragging, setIsDragging, readiness, formError, isFetchingJd, jdFetchState, handleJdUrlChange, handleJdTextChange, handleJdFetch, handleFileInput, handleDrop, setFile, handleStartAnalysis, handleResetInput, inputStep, handleSelectStep } = props
  const hasFileError = Boolean(resumeFile && readiness.resume && !isCheckingResumeFile)
  const steps = [
    { label: '채용 공고 입력', ready: !readiness.jd },
    { label: '이력서 입력', ready: !readiness.resume },
  ]
  const readyCount = steps.filter((step) => step.ready).length
  const stepLabel = ANALYSIS_FLOW_STEPS.find((item) => item.step === inputStep)?.label ?? ''

  // 단계가 바뀌면 새 단계 제목으로 포커스를 옮겨 키보드·스크린리더 사용자가 위치를 잃지 않게 한다.
  const stepHeadingRef = useRef<HTMLHeadingElement>(null)
  const previousStep = useRef(inputStep)
  useEffect(() => {
    if (previousStep.current === inputStep) return
    previousStep.current = inputStep
    stepHeadingRef.current?.focus()
  }, [inputStep])

  // 수집 성공 문구는 단계형 화면 기준으로 다시 안내한다(본문 확인·수정은 붙여넣기 탭에서).
  const jdFetchMessage = jdFetchState.status === 'fetched'
    ? `${jdFetchState.title}.${jdFetchState.message.includes('OCR') ? ' 이미지형 공고를 OCR로 인식했으니 인식 결과를 확인해 주세요.' : ''}`
    : jdFetchState.message
  const stepError = formError ? (
    <p className="form-error" role="alert">
      {formError}
    </p>
  ) : null

  return (
    <section className="start-page" aria-label="새로운 분석 시작">
      <header className="start-page__head">
        <p className="start-page__eyebrow">RESUME ANALYSIS</p>
        <h1>새로운 분석 시작</h1>
        <p className="start-page__sub">채용 공고와 이력서를 비교하고, 지원 전 보완할 점을 확인하세요.</p>
      </header>

      <AnalysisStepper
        currentStep={inputStep}
        isStepDone={(step) => step === 1 ? !readiness.jd : !readiness.jd && !readiness.resume}
        canSelectStep={(step) => step === 1 || (!readiness.jd && !isFetchingJd)}
        onSelectStep={handleSelectStep}
      />

      <div className="start-layout">
        <div className="start-main">
          {inputStep === 1 ? (
          <section className="step-card" aria-label="채용 공고 입력">
            <h2 className="step-card__title" ref={stepHeadingRef} tabIndex={-1}>
              <span className="step-badge">01</span> 채용 공고 (JD) 입력
            </h2>
            <div className="jd-tabs" role="tablist" aria-label="JD 입력 방식">
              <button
                type="button"
                role="tab"
                aria-selected={jdTab === 'link'}
                className={`jd-tab${jdTab === 'link' ? ' jd-tab--active' : ''}`}
                onClick={() => setJdTab('link')}
              >
                JD 링크
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={jdTab === 'paste'}
                className={`jd-tab${jdTab === 'paste' ? ' jd-tab--active' : ''}`}
                onClick={() => setJdTab('paste')}
              >
                JD 내용 붙여넣기
              </button>
            </div>

            {jdTab === 'link' ? (
              <div className="jd-link-row">
                <label className="field-label" htmlFor="jd-url">
                  채용 공고 URL
                </label>
                <div className="jd-link-controls">
                  <input
                    id="jd-url"
                    className="text-input"
                    type="url"
                    inputMode="url"
                    placeholder="https://careers.sample.com/jobs/123456"
                    value={jdUrl}
                    onChange={(event) => handleJdUrlChange(event.target.value)}
                  />
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={handleJdFetch}
                    disabled={isFetchingJd || !jdUrl.trim()}
                  >
                    {isFetchingJd ? '불러오는 중...' : 'JD 불러오기'}
                  </button>
                </div>
                <p className="field-help">지원 사이트: 사람인·잡코리아·원티드의 공개 채용공고(HTML 및 이미지 OCR). 불러오지 못하면 JD 본문을 직접 붙여넣어 주세요.</p>
                {jdFetchState.status !== 'idle' ? (
                  <p className={`field-help field-help--${jdFetchState.status}`} role={jdFetchState.status === 'fetch-error' ? 'alert' : 'status'}>
                    {jdFetchMessage}
                  </p>
                ) : null}
                {jdFetchState.status === 'fetch-error' ? (
                  <button type="button" className="ghost-button jd-recover-button" onClick={() => setJdTab('paste')}>
                    본문 직접 붙여넣기로 전환
                  </button>
                ) : null}
              </div>
            ) : null}

            {jdTab === 'paste' ? (
              <div className="jd-paste-row">
                <label className="field-label" htmlFor="jd-text">
                  JD 내용 붙여넣기
                </label>
                <textarea
                  id="jd-text"
                  className="text-area"
                  placeholder="채용 공고의 전체 내용을 복사하여 붙여넣어 주세요."
                  value={jdText}
                  onChange={(event) => handleJdTextChange(event.target.value)}
                  rows={8}
                  aria-invalid={Boolean(formError) || undefined}
                />
                <p className="char-count">
                  {jdText.length.toLocaleString()} / {JD_MAX_LENGTH.toLocaleString()}
                </p>
              </div>
            ) : null}

            {jdTab === 'link' && trimmedJd ? (
              <p className="field-help field-help--fetched">불러온 JD 본문이 준비되었습니다. ‘JD 내용 붙여넣기’ 탭에서 확인·수정할 수 있습니다.</p>
            ) : null}
            {stepError}
          </section>
          ) : null}

          {inputStep === 2 ? (
          <section className="step-card" aria-label="이력서 업로드">
            <h2 className="step-card__title" ref={stepHeadingRef} tabIndex={-1}>
              <span className="step-badge">02</span> 이력서 업로드
            </h2>
            <div className="input-tabs" role="tablist" aria-label="이력서 입력 방식">
              <button type="button" role="tab" aria-selected={resumeInputTab === 'text'} className={resumeInputTab === 'text' ? 'input-tab input-tab--active' : 'input-tab'} onClick={() => setResumeInputTab('text')}>
                텍스트 입력
              </button>
              <button type="button" role="tab" aria-selected={resumeInputTab === 'file'} className={resumeInputTab === 'file' ? 'input-tab input-tab--active' : 'input-tab'} onClick={() => setResumeInputTab('file')}>
                파일 업로드
              </button>
            </div>
            {resumeInputTab === 'text' ? (
              <>
                <label className="field-label" htmlFor="resume-text">이력서 내용</label>
                <textarea id="resume-text" className="text-area" placeholder="기존 이력서 내용을 붙여넣어 주세요." value={resumeText} onChange={(event) => setResumeText(event.target.value)} rows={8} aria-invalid={Boolean(formError) || undefined} />
                <p className="char-count">{resumeText.length.toLocaleString()} / 10,000</p>
              </>
            ) : (
              <div
                className={`dropzone${isDragging ? ' dropzone--active' : ''}`}
                onDragOver={(event) => {
                  event.preventDefault()
                  setIsDragging(true)
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
              >
                <span className="dropzone__icon"><UiIcon name="upload" /></span>
                <div className="dropzone__copy">
                  <p className="dropzone__title">이력서 파일을 선택하거나 드래그하세요</p>
                  <p className="dropzone__hint">PDF, DOCX · 최대 10MB</p>
                </div>
                <label className="file-select-button">파일 선택
                  <input id="resume-file" className="sr-only" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={handleFileInput} aria-describedby="resume-file-feedback" aria-invalid={hasFileError || undefined} />
                </label>
              </div>
            )}
            {resumeInputTab === 'file' && resumeFile ? (
              <div className="file-chip">
                <div className="file-chip__info">
                  <span className="file-chip__name">{resumeFile.name}</span>
                  <span className="file-chip__meta">{formatFileSize(resumeFile.size)}</span>
                </div>
                <button type="button" className="file-chip__remove" aria-label="파일 제거" onClick={() => setFile(null)}>
                  ✕
                </button>
              </div>
            ) : null}
            {stepError}
            {resumeInputTab === 'file' ? (
              <div id="resume-file-feedback" role="status">
                {readiness.resume && <p className={hasFileError ? 'form-error' : 'field-help'}>{readiness.resume}</p>}
              </div>
            ) : !formError && readiness.resume ? (
              <p className="field-help" role="status">{readiness.resume}</p>
            ) : null}
          </section>
          ) : null}

          <div className="step-nav" aria-label={`${stepLabel} 단계 이동`} role="group">
            {inputStep > 1 ? (
              <button type="button" className="ghost-button step-nav__prev" onClick={() => handleSelectStep(1)}>
                ← 이전
              </button>
            ) : null}
            {inputStep === 1 ? (
              <button type="button" className="cta-button step-nav__next" onClick={() => handleSelectStep(2)} disabled={isFetchingJd}>
                다음 →
              </button>
            ) : (
              <button
                type="button"
                className="cta-button step-nav__next"
                disabled={Boolean(readiness.jd || readiness.resume)}
                onClick={handleStartAnalysis}
              >
                분석 시작하기 →
              </button>
            )}
          </div>
        </div>

        <aside className="start-rail" aria-label="분석 안내">
          <section className="rail-card readiness-card" aria-label="분석 준비">
            <div className="readiness-card__header">
              <h2>분석 준비</h2>
              <span role="status">{readyCount} / {steps.length} 완료</span>
            </div>
            <progress className="readiness-progress" aria-label="입력 준비 상태" value={readyCount} max={steps.length} />
            <ul className="readiness-list">
              {steps.map((step) => (
                <li key={step.label} className={step.ready ? 'readiness-list__done' : ''}>
                  <UiIcon name={step.ready ? 'check-circle' : 'circle'} />
                  <span>{step.label}</span>
                  <span className="sr-only">{step.ready ? '완료' : '미완료'}</span>
                </li>
              ))}
            </ul>
            <div className="start-cta">
              <button type="button" className="text-button" onClick={handleResetInput}>
                입력 초기화
              </button>
            </div>
            <p className="start-footer"><UiIcon name="info" /> 본인 이력서에서 이름·연락처·주소를 가리고 제출해 주세요. 입력과 결과는 분석 내역에 저장하지 않으며, AI 분석 시 외부 AI 서비스로 전송될 수 있습니다.</p>
          </section>

          <section className="rail-card">
            <h3>분석 정확도를 높이는 팁</h3>
            <ul className="rail-tips">
              {ACCURACY_TIPS.map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ul>
          </section>

        </aside>
      </div>
    </section>
  )
}
