import type { ChangeEvent, Dispatch, DragEvent, SetStateAction } from 'react'
import { useEffect, useRef, useState } from 'react'
import { LineIcon } from '../../components/LineIcon'
import { PhoneBar } from '../../components/PhoneBar'
import type { JdFetchState } from '../../hooks/useJdFetch'
import type { AnalysisInputStep, AnalysisReadiness, JdTab, ResumeInputTab } from './analysisUtils'
import { formatFileSize, JD_MAX_LENGTH, jdSourceNames } from './analysisUtils'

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
  /** PDF만 받는다. DOCX는 정확한 쪽수를 알 수 없다. */
  resumeFilePages?: number
  remainingAnalysisCount?: number
  isDragging: boolean
  setIsDragging: Dispatch<SetStateAction<boolean>>
  readiness: AnalysisReadiness
  formError: string
  isFetchingJd: boolean
  jdFetchState: JdFetchState
  handleJdUrlChange: (value: string) => void
  handleJdTextChange: (value: string) => void
  /** 링크 화면의 `다음`. 아직 읽지 않은 링크면 공고를 읽은 뒤 이력서로 넘어간다. */
  handleJdLinkNext: () => Promise<void>
  handleFileInput: (event: ChangeEvent<HTMLInputElement>) => void
  handleDrop: (event: DragEvent<HTMLDivElement>) => void
  handleStartAnalysis: () => Promise<void>
  inputStep: AnalysisInputStep
  handleSelectStep: (step: AnalysisInputStep) => void
  includeInterview: boolean
  setIncludeInterview: (value: boolean) => void
  onOpenExample: () => void
}

const RESUME_MAX_LENGTH = 10_000

function CharCount({ value, max }: { value: string; max: number }) {
  return <p className="char-count">{value.length.toLocaleString('ko-KR')} / {max.toLocaleString('ko-KR')}자</p>
}

function JobSummary({ jdFetchState, jdText, onChange, onEditText }: {
  jdFetchState: JdFetchState
  jdText: string
  onChange: () => void
  onEditText: () => void
}) {
  const fetched = jdFetchState.result
  const counts = fetched?.sectionCounts
  const rows = counts && ([
    ['주요업무', counts.responsibilities], ['자격요건', counts.requirements],
    ['우대사항', counts.preferred], ['기술', counts.techStack],
  ] as const)
  return (
    <section className="input-job" aria-label="지원할 공고">
      <h2 className="field-label">지원할 공고</h2>
      <ul className="line-list">
        <li>
          <span className="line-list__text">
            <strong>{fetched?.title || '직접 붙여넣은 공고'}</strong>
            <small>{fetched
              ? jdSourceNames.get(fetched.sourceSite) ?? fetched.sourceSite
              : `${jdText.trim().length.toLocaleString('ko-KR')}자`}{counts && <span className="phone-only-inline">
              {' · '}주요업무 {counts.responsibilities}개, 자격요건 {counts.requirements}개</span>}</small>
          </span>
          <button type="button" className="link-button" aria-label="공고 바꾸기" onClick={onChange}>바꾸기</button>
        </li>
        <li>
          <span className="line-list__text">{fetched?.fetchMode === 'image-ocr'
            ? '이미지에서 읽은 본문이에요. 맞는지 확인해 주세요.'
            : '공고 본문'}</span>
          <button type="button" className="link-button" onClick={onEditText}>확인, 수정</button>
        </li>
      </ul>
      {rows && <div className="input-job__read wide-only">
        <h2 className="field-label">공고에서 읽은 내용</h2>
        <ul className="line-list line-list--compact">
          {rows.map(([label, count]) => <li key={label}><span className="line-list__text">{label}</span><small>{count}개</small></li>)}
        </ul>
      </div>}
    </section>
  )
}

export function AnalysisInputView({
  jdTab, setJdTab, jdUrl, jdText, resumeInputTab, setResumeInputTab, resumeText, setResumeText, resumeFile,
  isCheckingResumeFile, isResumeFileReady, resumeFileTextLength, resumeFilePages, remainingAnalysisCount, isDragging, setIsDragging, readiness, formError,
  isFetchingJd, jdFetchState, handleJdUrlChange, handleJdTextChange, handleJdLinkNext, handleFileInput, handleDrop,
  handleStartAnalysis, inputStep, handleSelectStep, includeInterview, setIncludeInterview,
  onOpenExample,
}: AnalysisInputViewProps) {
  // 붙여넣은 이력서는 `다음`을 눌러야 내용 확인 화면으로 바뀐다. 다시 들어왔을 때 이미 쓸 수 있는 글이면 바로 보여 준다.
  const [isWritingResume, setIsWritingResume] = useState(() => Boolean(readiness.resume))
  const headingRef = useRef<HTMLHeadingElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const hasJdFetchError = jdFetchState.status === 'fetch-error'
  const writingResume = resumeInputTab === 'text' && isWritingResume
  const screen = inputStep === 1 ? `jd-${jdTab}` : writingResume ? 'resume-text' : 'resume'
  const previousScreen = useRef(screen)

  useEffect(() => {
    if (previousScreen.current === screen) return
    previousScreen.current = screen
    headingRef.current?.focus()
  }, [screen])

  const errorMessage = formError && <p className="form-error" role="alert">{formError}</p>

  if (screen === 'jd-link') {
    return (
      <section className="page" aria-labelledby="input-title">
        <div className="columns">
          <div className="columns__main">
            <h1 id="input-title" ref={headingRef} tabIndex={-1}>어떤 공고에 <br className="phone-break" />지원하세요?</h1>
            <p className="page-sub">공고 링크를 붙여넣으면 주요업무를 나눠 읽어요.</p>
            <form id="jd-link-form" className="jd-link" onSubmit={(event) => { event.preventDefault(); void handleJdLinkNext() }}>
              <label className="field-label" htmlFor="jd-url">공고 링크</label>
              <div className="jd-link__row">
                <textarea id="jd-url" className="text-input" rows={1} inputMode="url" spellCheck={false}
                  placeholder="https://www.wanted.co.kr/wd/123456"
                  aria-describedby={hasJdFetchError ? 'jd-url-help jd-url-error' : 'jd-url-help'}
                  value={jdUrl} onChange={(event) => handleJdUrlChange(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                    event.preventDefault()
                    event.currentTarget.form?.requestSubmit()
                  }} />
                <div className="dock dock--inline">
                  <button type="submit" className="cta-button" disabled={isFetchingJd || !jdUrl.trim()}>
                    {isFetchingJd ? '공고 읽는 중' : '다음'}
                  </button>
                </div>
              </div>
            </form>
            <p id="jd-url-help" className="caption">원티드, 사람인, 잡코리아 링크를 읽을 수 있어요. 앱에서 공유한 글을 그대로 붙여넣어도 돼요.</p>
            {isFetchingJd && <p className="caption" role="status">공고 본문을 불러오고 있어요.</p>}
            {hasJdFetchError && <p id="jd-url-error" className="form-error" role="alert">{jdFetchState.message}</p>}
            {errorMessage}
          </div>
          <ul className="line-list columns__side input-links">
            <li>
              <span className="line-list__text">링크가 열리지 않으면</span>
              <button type="button" className="link-button" onClick={() => {
                setJdTab('paste')
                requestAnimationFrame(() => document.getElementById('jd-text')?.focus())
              }}>본문 붙여넣기</button>
            </li>
            <li>
              <span className="line-list__text">어떻게 나오는지 먼저 보려면</span>
              <button type="button" className="link-button" onClick={onOpenExample}>예시 결과</button>
            </li>
          </ul>
        </div>
      </section>
    )
  }

  if (screen === 'jd-paste') {
    return (
      <section className="page" aria-labelledby="input-title">
        <PhoneBar onBack={() => setJdTab('link')} />
        <div className="columns page__grow">
          <div className="columns__main">
            <h1 id="input-title" ref={headingRef} tabIndex={-1}>공고 본문을 <br className="phone-break" />붙여넣어 주세요</h1>
            <p className="page-sub">주요업무와 자격요건이 들어 있으면 돼요.</p>
            <label className="field-label input-field" htmlFor="jd-text">공고 내용</label>
            <textarea id="jd-text" className="text-area text-area--tall" value={jdText}
              onChange={(event) => handleJdTextChange(event.target.value)} aria-invalid={Boolean(formError) || undefined} />
            <CharCount value={jdText} max={JD_MAX_LENGTH} />
            {errorMessage}
          </div>
          <aside className="columns__side input-guide" aria-label="읽는 내용">
            <h2 className="field-label">이런 내용을 찾아 읽어요</h2>
            <ul className="line-list">
              {['주요업무', '자격요건', '우대사항', '기술 스택'].map((label) => <li key={label}>{label}</li>)}
            </ul>
          </aside>
        </div>
        <div className="dock" role="group" aria-label="다음 단계">
          <button type="button" className="cta-button" onClick={() => handleSelectStep(2)}>다음</button>
          <button type="button" className="ghost-button wide-only" onClick={() => setJdTab('link')}>링크로 넣기</button>
        </div>
      </section>
    )
  }

  const job = <JobSummary jdFetchState={jdFetchState} jdText={jdText} onChange={() => handleSelectStep(1)}
    onEditText={() => { setJdTab('paste'); handleSelectStep(1) }} />

  if (screen === 'resume-text') {
    return (
      <section className="page" aria-labelledby="input-title">
        <PhoneBar onBack={() => setResumeInputTab('file')} />
        <div className="columns page__grow">
          <div className="columns__main">
            <h1 id="input-title" ref={headingRef} tabIndex={-1}>이력서 본문을 <br className="phone-break" />붙여넣어 주세요</h1>
            <p className="page-sub">프로젝트와 맡은 일이 들어 있으면 돼요.</p>
            <label className="field-label input-field" htmlFor="resume-text">이력서 내용</label>
            <textarea id="resume-text" className="text-area text-area--tall" value={resumeText}
              onChange={(event) => setResumeText(event.target.value)} aria-invalid={Boolean(formError) || undefined} />
            <CharCount value={resumeText} max={RESUME_MAX_LENGTH} />
            {!formError && resumeText.trim() && readiness.resume && <p className="caption" role="status">{readiness.resume}</p>}
            {errorMessage}
          </div>
          <div className="columns__side wide-only">{job}</div>
        </div>
        <div className="dock" role="group" aria-label="다음 단계">
          <button type="button" className="cta-button" disabled={Boolean(readiness.resume)} onClick={() => setIsWritingResume(false)}>다음</button>
          <button type="button" className="ghost-button wide-only" onClick={() => setResumeInputTab('file')}>파일로 올리기</button>
        </div>
      </section>
    )
  }

  const usesText = resumeInputTab === 'text'
  const hasFileError = Boolean(resumeFile && readiness.resume && !isCheckingResumeFile)
  const fileMeta = isCheckingResumeFile || !resumeFile ? '' : isResumeFileReady && resumeFileTextLength !== undefined
    ? `${resumeFilePages ? `${resumeFilePages}쪽, ` : ''}${resumeFileTextLength.toLocaleString('ko-KR')}자 읽음` : formatFileSize(resumeFile.size)
  const startNote = remainingAnalysisCount === undefined ? '30초쯤 걸리고, 분석 1번을 써요'
    : remainingAnalysisCount > 0 ? `30초쯤 걸리고, 오늘 남은 ${remainingAnalysisCount}번 중 1번을 써요`
      : '오늘 분석을 모두 썼어요. 한국 시간 자정이 지나면 다시 할 수 있어요'
  const openWriting = () => { setIsWritingResume(true); setResumeInputTab('text') }

  return (
    <section className="page" aria-labelledby="input-title">
      <PhoneBar onBack={() => handleSelectStep(1)} />
      <div className="columns page__grow input-resume">
        <div className="columns__main">
          <h1 id="input-title" ref={headingRef} tabIndex={-1}>이력서를 <br className="phone-break" />올려 주세요</h1>
          <p className="page-sub">PDF나 Word, 10MB까지 올릴 수 있어요.</p>
        </div>
        <div className="columns__side input-resume__job">{job}</div>
        <section className="input-resume__file" aria-label="내 이력서">
          <h2 className="field-label phone-only">내 이력서</h2>
          <input ref={fileInputRef} id="resume-file" className="sr-only" type="file" aria-label="이력서 파일" tabIndex={-1}
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            onChange={handleFileInput} aria-describedby="resume-file-feedback" aria-invalid={hasFileError || undefined} />
          {usesText ? (
            <div className="file-card">
              <LineIcon name="file" size={22} strokeWidth={1.7} />
              <span className="line-list__text"><strong>직접 붙여넣은 이력서</strong><small>{resumeText.trim().length.toLocaleString('ko-KR')}자</small></span>
              <button type="button" className="link-button" aria-label="이력서 바꾸기" onClick={openWriting}>바꾸기</button>
            </div>
          ) : resumeFile ? (
            <div className="file-card">
              <LineIcon name="file" size={22} strokeWidth={1.7} />
              <span className="line-list__text"><strong>{resumeFile.name}</strong>{fileMeta && <small>{fileMeta}</small>}</span>
              <button type="button" className="link-button" aria-label="이력서 바꾸기" onClick={() => fileInputRef.current?.click()}>바꾸기</button>
            </div>
          ) : (
            <div className={isDragging ? 'dropzone dropzone--active' : 'dropzone'} onDragOver={(event) => {
              event.preventDefault()
              setIsDragging(true)
            }} onDragLeave={() => setIsDragging(false)} onDrop={handleDrop}>
              <p className="wide-only">파일을 여기에 끌어다 놓으세요</p>
              <button type="button" className="file-select-button" aria-describedby="resume-file-feedback"
                onClick={() => fileInputRef.current?.click()}>파일 고르기</button>
            </div>
          )}
          <div id="resume-file-feedback" role="status">
            {!usesText && resumeFile && readiness.resume && <p className={hasFileError ? 'form-error' : 'caption'}>{readiness.resume}</p>}
          </div>
          <ul className="line-list input-links">
            {!usesText && (!resumeFile || hasFileError) && <li>
              <span className="line-list__text">파일이 없으면</span>
              <button type="button" className="link-button" onClick={openWriting}>본문 붙여넣기</button>
            </li>}
            {(usesText || resumeFile) && <li>
              <label className="line-list__text" htmlFor="include-interview">면접 예상 질문도 받기</label>
              <input id="include-interview" type="checkbox" checked={includeInterview}
                onChange={(event) => setIncludeInterview(event.target.checked)} />
            </li>}
            <li><span className="line-list__text">이력서는 분석에만 쓰고 저장하지 않아요</span><LineIcon name="lock" size={16} /></li>
          </ul>
          <p className="caption">이름, 연락처, 주소는 가리고 올려 주세요. 분석할 때 외부 AI 서비스로 전송될 수 있어요.</p>
          {errorMessage}
        </section>
      </div>
      <div className="dock dock--note" role="group" aria-label="분석 시작">
        <button type="button" className="cta-button" disabled={Boolean(readiness.jd || readiness.resume)}
          onClick={() => void handleStartAnalysis()}>분석 시작</button>
        <p className="caption">{startNote}</p>
      </div>
    </section>
  )
}
