import type { ChangeEvent, Dispatch, DragEvent, SetStateAction } from 'react'
import { useEffect, useRef } from 'react'
import type { JdFetchState } from '../../hooks/useMatchPreview'
import { ACCURACY_TIPS, ANALYSIS_FLOW_STEPS, ANALYSIS_OPTIONS, type AnalysisFlowStep, type AnalysisInputStep, type AnalysisOptionKey, type JdTab, type ResumeInputTab, formatFileSize, JD_MAX_LENGTH, getAnalysisReadiness, getStepError } from './analysisUtils'
import { AnalysisStepper } from './AnalysisStepper'
import { UiIcon } from '../../components/UiIcon'
import type { SavedResumesState } from '../../hooks/useSavedResumes'
import type { SavedResumeSummary } from '../../types/diagnosis'
import { SavedResumeList, SaveResumeForm } from './SavedResumePanel'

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
  isDragging: boolean
  setIsDragging: Dispatch<SetStateAction<boolean>>
  options: Record<AnalysisOptionKey, boolean>
  formError: string
  prevalidationReasons: string[]
  canStart: boolean
  isFetchingJd: boolean
  jdFetchState: JdFetchState
  handleJdUrlChange: (value: string) => void
  handleJdTextChange: (value: string) => void
  handleJdFetch: () => Promise<void>
  handleFileInput: (event: ChangeEvent<HTMLInputElement>) => void
  handleDrop: (event: DragEvent<HTMLDivElement>) => void
  setFile: (file: File | null) => void
  toggleOption: (key: AnalysisOptionKey) => void
  handleStartAnalysis: () => Promise<void>
  handleResetInput: () => void
  inputStep: AnalysisInputStep
  handleNextStep: () => void
  handlePrevStep: () => void
  handleSelectStep: (step: AnalysisInputStep) => void
  savedResumes: Pick<SavedResumesState, 'resumes' | 'isLoading' | 'error' | 'isSaving' | 'saveError' | 'saveNotice'>
  selectedSavedResume: SavedResumeSummary | null
  handleSaveResume: (name: string) => Promise<boolean>
  handleUseSavedResume: (resume: SavedResumeSummary) => void
  handleRenameSavedResume: (id: string, name: string) => Promise<boolean>
  handleDeleteSavedResume: (resume: SavedResumeSummary) => Promise<void>
}

export function AnalysisInputView(props: AnalysisInputViewProps) {
  const { jdTab, setJdTab, jdUrl, jdText, trimmedJd, resumeInputTab, setResumeInputTab, resumeText, setResumeText, resumeFile, isDragging, setIsDragging, options, formError, prevalidationReasons, canStart, isFetchingJd, jdFetchState, handleJdUrlChange, handleJdTextChange, handleJdFetch, handleFileInput, handleDrop, setFile, toggleOption, handleStartAnalysis, handleResetInput, inputStep, handleNextStep, handlePrevStep, handleSelectStep, savedResumes, selectedSavedResume, handleSaveResume, handleUseSavedResume, handleRenameSavedResume, handleDeleteSavedResume } = props
  const selectedOptions = ANALYSIS_OPTIONS.filter((option) => options[option.key])
  const selectedCount = selectedOptions.length
  const readiness = getAnalysisReadiness({
    resumeFile: resumeInputTab === 'file' ? resumeFile : null,
    resumeText: resumeInputTab === 'text' ? resumeText : '',
    ...(resumeInputTab === 'saved' ? { savedResumeId: selectedSavedResume?.id ?? null } : {}),
    jdText,
    selectedOptionCount: selectedCount,
  })
  const steps = [
    { label: '채용 공고 입력', ready: !readiness.jd },
    { label: '이력서 입력', ready: !readiness.resume },
    { label: '분석 항목 선택', ready: !readiness.options },
  ]
  const readyCount = steps.filter((step) => step.ready).length
  const isInputStepValid = (step: AnalysisInputStep) => !getStepError(step, readiness)
  const canSelectStep = (step: AnalysisFlowStep) => {
    if (step === 4) return false
    if (step < inputStep) return true
    for (let previous = 1; previous < step; previous += 1) {
      if (!isInputStepValid(previous as AnalysisInputStep)) return false
    }
    return true
  }
  const stepLabel = ANALYSIS_FLOW_STEPS.find((item) => item.step === inputStep)?.label ?? ''

  // 단계가 바뀌면 새 단계 제목으로 포커스를 옮겨 키보드·스크린리더 사용자가 위치를 잃지 않게 한다.
  const stepHeadingRef = useRef<HTMLHeadingElement>(null)
  const previousStep = useRef(inputStep)
  useEffect(() => {
    if (previousStep.current === inputStep) return
    previousStep.current = inputStep
    stepHeadingRef.current?.focus()
  }, [inputStep])

  const jdSourceLabel = jdUrl.trim() && jdFetchState.status === 'fetched' ? '링크에서 불러온 본문' : '직접 입력한 본문'
  const resumeSummary = resumeInputTab === 'saved'
    ? (selectedSavedResume ? `저장된 이력서 · ${selectedSavedResume.name}` : '선택한 저장 이력서 없음')
    : resumeInputTab === 'file'
      ? (resumeFile ? `${resumeFile.name} · ${formatFileSize(resumeFile.size)}` : '파일 없음')
      : `텍스트 입력 · ${resumeText.trim().length.toLocaleString()}자`
  const canSaveCurrentResume = (resumeInputTab === 'text' && resumeText.trim().length > 0) || (resumeInputTab === 'file' && Boolean(resumeFile))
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
        isStepDone={(step) => step !== 4 && ([1, 2, 3] as const).filter((previous) => previous <= step).every(isInputStepValid)}
        canSelectStep={canSelectStep}
        onSelectStep={(step) => { if (step !== 4) handleSelectStep(step) }}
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
              <button type="button" role="tab" aria-selected={resumeInputTab === 'saved'} className={resumeInputTab === 'saved' ? 'input-tab input-tab--active' : 'input-tab'} onClick={() => setResumeInputTab('saved')}>
                저장된 이력서
              </button>
            </div>
            {resumeInputTab === 'saved' ? (
              <SavedResumeList
                resumes={savedResumes.resumes}
                selectedId={selectedSavedResume?.id ?? null}
                isLoading={savedResumes.isLoading}
                error={savedResumes.error}
                onUse={handleUseSavedResume}
                onRename={handleRenameSavedResume}
                onDelete={handleDeleteSavedResume}
              />
            ) : resumeInputTab === 'text' ? (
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
                  <input id="resume-file" className="sr-only" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={handleFileInput} />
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
            {canSaveCurrentResume ? (
              <SaveResumeForm isSaving={savedResumes.isSaving} error={savedResumes.saveError} notice={savedResumes.saveNotice} onSave={handleSaveResume} />
            ) : null}
            {stepError}
          </section>
          ) : null}

          {inputStep === 3 ? (
          <section className="step-card" aria-label="분석 옵션 선택">
            <h2 className="step-card__title" ref={stepHeadingRef} tabIndex={-1}>
              <span className="step-badge">03</span> 분석 옵션 선택
              <span className="step-card__count">{selectedCount}개 선택됨</span>
            </h2>
            <p className="step-card__desc">필요한 분석 항목을 선택하세요. 선택한 항목에 따라 분석 결과가 제공됩니다.</p>
            <div className="option-grid">
              {ANALYSIS_OPTIONS.map((option) => (
                <label
                  key={option.key}
                  className={`option-card${options[option.key] ? ' option-card--checked' : ''}`}
                >
                  <input
                    type="checkbox"
                    checked={options[option.key]}
                    onChange={() => toggleOption(option.key)}
                  />
                  <span className="option-card__body">
                    <span className="option-card__title">
                      {option.label}
                      {option.recommended ? <span className="option-tag option-tag--rec">추천</span> : null}
                      {!option.enabled ? <span className="option-tag option-tag--soon">준비중</span> : null}
                    </span>
                    <span className="option-card__desc">{option.description}</span>
                  </span>
                </label>
              ))}
            </div>

            <section className="confirm-summary" aria-label="입력 내용 확인">
              <h3>입력 내용 확인</h3>
              <dl>
                <div className="confirm-summary__row">
                  <dt>채용 공고</dt>
                  <dd>{jdSourceLabel} · {trimmedJd.length.toLocaleString()}자</dd>
                  <button type="button" className="text-button" aria-label="채용 공고 수정" onClick={() => handleSelectStep(1)}>수정</button>
                </div>
                <div className="confirm-summary__row">
                  <dt>이력서</dt>
                  <dd>{resumeSummary}</dd>
                  <button type="button" className="text-button" aria-label="이력서 수정" onClick={() => handleSelectStep(2)}>수정</button>
                </div>
                <div className="confirm-summary__row">
                  <dt>분석 항목</dt>
                  <dd>{selectedCount > 0 ? selectedOptions.map((option) => option.label).join(', ') : '선택한 항목 없음'}</dd>
                </div>
              </dl>
            </section>

            {stepError}
            {!canStart ? (
              <div className="gate-reasons" role="status" aria-live="polite">
                <p>분석 시작 전 확인이 필요합니다.</p>
                <ul>
                  {prevalidationReasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
          ) : null}

          <div className="step-nav" aria-label={`${stepLabel} 단계 이동`} role="group">
            {inputStep > 1 ? (
              <button type="button" className="ghost-button step-nav__prev" onClick={handlePrevStep}>
                ← 이전
              </button>
            ) : null}
            {inputStep < 3 ? (
              <button type="button" className="cta-button step-nav__next" onClick={handleNextStep} disabled={inputStep === 1 && isFetchingJd}>
                다음 →
              </button>
            ) : (
              <button
                type="button"
                className="cta-button step-nav__next"
                disabled={!canStart}
                aria-disabled={!canStart}
                onClick={handleStartAnalysis}
              >
                {'분석 시작하기 →'}
              </button>
            )}
          </div>
        </div>

        <aside className="start-rail" aria-label="분석 안내">
          <section className="rail-card readiness-card" aria-label="분석 준비">
            <div className="readiness-card__header">
              <h2>분석 준비</h2>
              <span role="status">{readyCount} / 3 완료</span>
            </div>
            <progress className="readiness-progress" aria-label="입력 준비 상태" value={readyCount} max={3} />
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
