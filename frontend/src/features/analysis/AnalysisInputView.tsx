import type { ChangeEvent, Dispatch, DragEvent, SetStateAction } from 'react'
import { useEffect, useRef } from 'react'
import type { JdFetchState } from '../../hooks/useJdFetch'
import type { JdFetchResult } from '../../types/diagnosis'
import type { AnalysisInputStep, AnalysisReadiness, JdTab, ResumeInputTab } from './analysisUtils'
import { formatFileSize, JD_MAX_LENGTH, jdSourceNames } from './analysisUtils'
import { AnalysisStepper } from './AnalysisStepper'

interface AnalysisInputViewProps {
  jdTab: JdTab
  setJdTab: (tab: JdTab) => void
  jdUrl: string
  jdText: string
  resumeInputTab: ResumeInputTab
  setResumeInputTab: (tab: ResumeInputTab) => void
  resumeText: string
  setResumeText: (value: string) => void
  resumeFile: File | null
  isCheckingResumeFile: boolean
  isResumeFileReady: boolean
  resumeFileTextLength?: number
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
  includeInterview: boolean
  setIncludeInterview: (value: boolean) => void
}

const jdModes = [{ value: 'link', label: '공고 링크' }, { value: 'paste', label: '직접 붙여넣기' }] as const
const resumeModes = [{ value: 'file', label: '파일 올리기' }, { value: 'text', label: '직접 붙여넣기' }] as const
const headings = { 1: '지원할 공고', 2: '내 이력서', 3: '무엇을 받아 볼까요' }

function InputModeTabs<T extends string>({ name, modes, selected, onSelect }: {
  name: string
  modes: readonly [{ value: T; label: string }, { value: T; label: string }]
  selected: T
  onSelect: (value: T) => void
}) {
  return (
    <div className="jd-tabs" role="tablist" aria-label={name}>
      {modes.map(({ value, label }) => (
        <button key={value} id={`input-tab-${value}`} type="button" role="tab"
          aria-selected={selected === value} aria-controls="input-mode-panel"
          tabIndex={selected === value ? 0 : -1}
          className={selected === value ? 'jd-tab jd-tab--active' : 'jd-tab'}
          onClick={() => onSelect(value)}
          onKeyDown={(event) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
            event.preventDefault()
            const [first, last] = modes
            const target = event.key === 'Home' ? first : event.key === 'End' || value === first.value ? last : first
            onSelect(target.value)
            document.getElementById(`input-tab-${target.value}`)?.focus()
          }}>
          {label}
        </button>
      ))}
    </div>
  )
}

function JdFetchSummary({ result }: { result: JdFetchResult }) {
  const counts = result.sectionCounts
  return (
    <div className="jd-fetch-summary" role="status">
      <div className="start-status-row">
        <strong>{result.title || '채용 공고'}</strong>
        <span className="home-chip home-chip--success">불러왔어요</span>
      </div>
      <p className="field-help">{jdSourceNames.get(result.sourceSite) ?? result.sourceSite}</p>
      {result.fetchMode === 'image-ocr' && <p className="field-help">이미지형 공고의 인식 결과를 확인해 주세요.</p>}
      {counts && (
        <>
          <p className="field-help">공고에서 이렇게 나눠 읽었어요</p>
          <ul className="jd-fetch-counts">
            <li className="home-chip">주요업무 {counts.responsibilities}개</li>
            <li className="home-chip">자격요건 {counts.requirements}개</li>
            <li className="home-chip">우대사항 {counts.preferred}개</li>
            <li className="home-chip">기술 {counts.techStack}개</li>
          </ul>
        </>
      )}
    </div>
  )
}

export function AnalysisInputView({
  jdTab, setJdTab, jdUrl, jdText, resumeInputTab, setResumeInputTab, resumeText, setResumeText, resumeFile,
  isCheckingResumeFile, isResumeFileReady, resumeFileTextLength, isDragging, setIsDragging, readiness, formError,
  isFetchingJd, jdFetchState, handleJdUrlChange, handleJdTextChange, handleJdFetch, handleFileInput, handleDrop,
  setFile, handleStartAnalysis, handleResetInput, inputStep, handleSelectStep, includeInterview, setIncludeInterview,
}: AnalysisInputViewProps) {
  const hasFileError = Boolean(resumeFile && readiness.resume && !isCheckingResumeFile)
  const fetchedJd = jdFetchState.result
  const hasJdFetchError = jdFetchState.status === 'fetch-error'
  const stepHeadingRef = useRef<HTMLHeadingElement>(null)
  const previousStep = useRef(inputStep)
  useEffect(() => {
    if (previousStep.current === inputStep) return
    previousStep.current = inputStep
    stepHeadingRef.current?.focus()
  }, [inputStep])
  const activeMode = inputStep === 1 ? jdTab : resumeInputTab

  return (
    <section className="start-page" aria-labelledby="start-page-title">
      <header className="start-page__head">
        <h1 id="start-page-title">새 분석</h1>
        <p className="start-page__sub">공고와 이력서를 넣으면 공고의 주요업무마다 내 경험이 맞는지 비교해 드려요.</p>
      </header>

      <AnalysisStepper
        currentStep={inputStep}
        isStepDone={(step) => step < inputStep}
        canSelectStep={(step) => step === 1 || (!readiness.jd && !isFetchingJd && (step === 2 || !readiness.resume))}
        onSelectStep={handleSelectStep}
      />

      <div className="start-layout">
        <section className="step-card" aria-labelledby="analysis-step-title">
          <h2 id="analysis-step-title" className="step-card__title" ref={stepHeadingRef} tabIndex={-1}>{headings[inputStep]}</h2>
          {inputStep === 1 && <InputModeTabs name="공고 입력 방식" modes={jdModes} selected={jdTab} onSelect={setJdTab} />}
          {inputStep === 2 && <InputModeTabs name="이력서 입력 방식" modes={resumeModes} selected={resumeInputTab} onSelect={setResumeInputTab} />}
          {inputStep < 3 && (
            <div id="input-mode-panel" role="tabpanel" aria-labelledby={`input-tab-${activeMode}`}>
              {inputStep === 1 && jdTab === 'link' && (
                <>
                  <label className="field-label" htmlFor="jd-url">공고 주소</label>
                  <div className="jd-link-controls">
                    <textarea id="jd-url" className="text-input" rows={2} inputMode="url" spellCheck={false}
                      placeholder="https://www.wanted.co.kr/wd/123456"
                      aria-describedby={hasJdFetchError ? 'jd-url-help jd-url-error' : 'jd-url-help'}
                      value={jdUrl} onChange={(event) => handleJdUrlChange(event.target.value)} />
                    <button type="button" className="ghost-button" onClick={handleJdFetch} disabled={isFetchingJd || !jdUrl.trim()}>
                      {isFetchingJd ? '불러오는 중…' : '불러오기'}
                    </button>
                  </div>
                  <p id="jd-url-help" className="field-help">원티드, 사람인, 잡코리아 링크를 불러올 수 있어요. 모바일 상세 링크와 잡코리아 앱 공유 링크는 제목과 함께 붙여넣어도 돼요.</p>
                  {isFetchingJd && <p className="field-help" role="status">공고 본문을 불러오고 있어요.</p>}
                  {hasJdFetchError && (
                    <>
                      <p id="jd-url-error" className="form-error" role="alert">{jdFetchState.message}</p>
                      <button type="button" className="ghost-button jd-recover-button" onClick={() => {
                        setJdTab('paste')
                        requestAnimationFrame(() => document.getElementById('jd-text')?.focus())
                      }}>
                        본문 직접 붙여넣기로 전환
                      </button>
                    </>
                  )}
                  {fetchedJd && <JdFetchSummary result={fetchedJd} />}
                  {jdText.trim() && <p className="field-help">공고 본문은 ‘직접 붙여넣기’에서 확인하고 수정할 수 있어요.</p>}
                </>
              )}
              {inputStep === 1 && jdTab === 'paste' && (
                <>
                  <label className="field-label" htmlFor="jd-text">공고 내용</label>
                  <textarea id="jd-text" className="text-area" rows={8} value={jdText}
                    onChange={(event) => handleJdTextChange(event.target.value)} aria-invalid={Boolean(formError) || undefined} />
                  <p className="char-count">{jdText.length.toLocaleString()} / {JD_MAX_LENGTH.toLocaleString()}</p>
                </>
              )}
              {inputStep === 2 && resumeInputTab === 'text' && (
                <>
                  <label className="field-label" htmlFor="resume-text">이력서 내용</label>
                  <textarea id="resume-text" className="text-area" rows={8} value={resumeText}
                    onChange={(event) => setResumeText(event.target.value)} aria-invalid={Boolean(formError) || undefined} />
                  <p className="char-count">{resumeText.length.toLocaleString()} / 10,000</p>
                  {!formError && readiness.resume && <p className="field-help" role="status">{readiness.resume}</p>}
                </>
              )}
              {inputStep === 2 && resumeInputTab === 'file' && (
                <>
                  <div className={`dropzone${isDragging ? ' dropzone--active' : ''}`} onDragOver={(event) => {
                    event.preventDefault()
                    setIsDragging(true)
                  }} onDragLeave={() => setIsDragging(false)} onDrop={handleDrop}>
                    <div>
                      <p className="dropzone__title">PDF나 Word 파일을 끌어다 놓으세요</p>
                      <p className="dropzone__hint">10MB까지 올릴 수 있어요</p>
                    </div>
                    <label className="file-select-button">파일 고르기
                      <input id="resume-file" className="sr-only" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                        onChange={handleFileInput} aria-describedby="resume-file-feedback" aria-invalid={hasFileError || undefined} />
                    </label>
                  </div>
                  {resumeFile && (
                    <div className="file-chip">
                      <div className="file-chip__info">
                        <strong className="file-chip__name">{resumeFile.name}</strong>
                        <span className="file-chip__meta">{resumeFileTextLength === undefined ? formatFileSize(resumeFile.size) : `읽은 분량 ${resumeFileTextLength.toLocaleString()}자`}</span>
                      </div>
                      {isResumeFileReady && <span className="home-chip home-chip--success">읽었어요</span>}
                      <button type="button" className="text-button" onClick={() => setFile(null)}>파일 제거</button>
                    </div>
                  )}
                  <div id="resume-file-feedback" role="status">
                    {readiness.resume && <p className={hasFileError ? 'form-error' : 'field-help'}>{readiness.resume}</p>}
                  </div>
                </>
              )}
            </div>
          )}
          {inputStep === 2 && (
            <>
              <p className="field-help">이력서는 이번 분석에만 쓰고 서버에 저장하지 않아요. 다음 분석 때 다시 올려 주세요.</p>
              <p className="field-help">이름·연락처·주소를 가리고 제출해 주세요. 분석 시 외부 AI 서비스로 전송될 수 있어요.</p>
            </>
          )}
          {inputStep === 3 && (
            <>
              <ul className="analysis-options">
                <li><strong>공고 적합도</strong><span className="home-chip">기본</span></li>
                <li><strong>문장 첨삭</strong><span className="home-chip">기본</span></li>
                <li>
                  <label><input type="checkbox" checked={includeInterview} onChange={(event) => setIncludeInterview(event.target.checked)} />
                    면접 예상 질문
                  </label>
                </li>
              </ul>
              <p className="field-help">분석에는 30초쯤 걸려요. 분석 1회가 차감돼요.</p>
              {includeInterview && <p className="field-help">분석 뒤에 질문을 생성해요. 분석 결과에서 확인할 수 있어요.</p>}
            </>
          )}
          {formError && <p className="form-error" role="alert">{formError}</p>}
        </section>

        <aside className="rail-card start-rail" aria-labelledby="analysis-summary-title">
          <h2 id="analysis-summary-title">분석할 내용</h2>
          <dl>
            <div><dt>공고</dt><dd>{fetchedJd?.title || (jdText.trim() ? '직접 붙여넣기' : '입력 전')}</dd></div>
            <div><dt>이력서</dt><dd>{resumeInputTab === 'file' ? resumeFile?.name ?? '입력 전' : resumeText.trim() ? '직접 붙여넣기' : '입력 전'}</dd></div>
            <div><dt>받아 볼 것</dt><dd>공고 적합도, 문장 첨삭{includeInterview && ', 면접 예상 질문'}</dd></div>
          </dl>
          <button type="button" className="text-button" onClick={handleResetInput}>입력 초기화</button>
        </aside>
      </div>

      <div className="step-nav" aria-label="단계 이동" role="group">
        {inputStep > 1 && (
          <button type="button" className="ghost-button" onClick={() => handleSelectStep(inputStep === 3 ? 2 : 1)}>이전</button>
        )}
        {inputStep === 3 ? (
          <button type="button" className="cta-button step-nav__next" disabled={Boolean(readiness.jd || readiness.resume)}
            onClick={handleStartAnalysis}>분석 시작하기</button>
        ) : (
          <button type="button" className="cta-button step-nav__next"
            onClick={() => handleSelectStep(inputStep === 1 ? 2 : 3)}
            disabled={isFetchingJd || (inputStep === 2 && Boolean(readiness.resume))}>다음</button>
        )}
      </div>
    </section>
  )
}
