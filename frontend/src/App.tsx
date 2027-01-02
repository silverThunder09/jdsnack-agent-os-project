import type { ChangeEvent, DragEvent } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { AppShell, type AppView } from './components/AppShell'
import { AuthGate } from './components/AuthGate'
import { useAuthGate } from './components/AuthGateContext'
import { PublicHome } from './components/PublicHome'
import { useInterviewPreview } from './hooks/useInterviewPreview'
import { extractJdUrl, useJdFetch, validateJdText } from './hooks/useJdFetch'
import { useAnalysisProgress } from './hooks/useAnalysisProgress'
import { useResumeFileCheck } from './hooks/useResumeFileCheck'
import { AnalysisInputView } from './features/analysis/AnalysisInputView'
import { AnalysisResultView } from './features/analysis/AnalysisResultView'
import { CoverLetterSection } from './features/analysis/CoverLetterSection'
import { ExampleResultView } from './features/analysis/ExampleResultView'
import { ResumeCompareView } from './features/analysis/ResumeCompareView'
import {
  exportSentences, fillSentence, locateSentenceEdits, nextUndecided,
  type SentenceEditState, type SentenceEditStates, type SentenceFills,
} from './features/analysis/sentenceEdits'
import { InterviewPreparation, InterviewWorkspace } from './features/analysis/InterviewWorkspace'
import { InterviewQuestionsView } from './features/analysis/InterviewQuestionsView'
import { orderInterviewQuestions } from './features/analysis/interviewQuestions'
import { AgentInboxView } from './features/agent-inbox/AgentInboxView'
import { AiUsageDashboard } from './features/admin/AiUsageDashboard'
import { FaqPage } from './features/faq/FaqPage'
import { LegalPage } from './features/legal/LegalPage'
import { legalPathOf } from './features/legal/legalDocuments'
import { ApiContractError, analyzeResume, previewSentence } from './services/api'
import {
  buildResultMarkdown,
  getAnalysisReadiness,
  todayStamp,
  type AnalysisInputStep,
  type JdTab,
  type ResumeInputTab,
} from './features/analysis/analysisUtils'
import type { AnalysisRunInfo } from './features/analysis/AnalysisProgress'
import { ANALYSIS_FEATURE_TASK_KEYS, type AnalysisTaskKey } from './features/analysis/analysisProgressState'
import { quotaExceededMessage } from './features/analysis/quotaMessage'
import type { AnalysisResult, ApiErrorCode, InterviewAnalysisContext, InterviewPreviewRequest, ResultState, SentenceEdit } from './types/diagnosis'
import type { AgentJobPosting } from './types/agentInbox'
import './App.css'

const ANALYSIS_ERROR_GUIDANCE: Partial<Record<ApiErrorCode, string>> = {
  EMPTY_RESUME: '이력서 내용을 다시 입력해주세요.',
  TEXT_TOO_SHORT: '이력서 내용을 50자 이상 입력해주세요.',
  TEXT_TOO_LONG: '이력서 내용을 10,000자 이내로 줄여주세요.',
  EMPTY_JD: '채용 공고 내용을 다시 입력해주세요.',
  JD_TEXT_TOO_SHORT: '채용 공고 내용을 50자 이상 입력해주세요.',
  JD_TEXT_TOO_LONG: '채용 공고 내용을 10,000자 이내로 줄여주세요.',
  UNSUPPORTED_FILE_TYPE: 'PDF 또는 DOCX 파일로 교체해주세요.',
  FILE_TEXT_EXTRACTION_FAILED: '파일을 확인하거나 다른 PDF/DOCX 파일로 교체해주세요.',
}

const ADMIN_PATH = '/admin/ai-usage'
const INBOX_PATH = '/agent-inbox'

type SentenceTask =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; edits: SentenceEdit[] }
  | { status: 'error'; message: string; code?: ApiErrorCode }

function initialView(): AppView {
  if (window.location.pathname === ADMIN_PATH) return 'admin'
  if (window.location.pathname === INBOX_PATH) return 'inbox'
  return 'home'
}

/** 관리자 화면과 에이전트 추천함만 주소를 가진다. 다른 화면으로 가면 루트 주소로 돌린다. */
function syncViewPath(view: AppView): void {
  const path = view === 'admin' ? ADMIN_PATH : view === 'inbox' ? INBOX_PATH : '/'
  if (window.location.pathname !== path) {
    window.history.pushState(window.history.state, '', path)
  }
}

function getInterviewContext(match: AnalysisResult['match'] | undefined): InterviewAnalysisContext | undefined {
  const result = match?.result
  if (result && (result.gaps.length > 0 || result.missingKeywords.length > 0)) {
    return { gaps: result.gaps, missingKeywords: result.missingKeywords }
  }
}

function AuthenticatedApp() {
  const { user, dailyAnalysisLimit, remainingAnalysisCount, refreshRemaining, logout } = useAuthGate()
  const [currentView, setCurrentView] = useState<AppView>(initialView)
  const [inputStep, setInputStep] = useState<AnalysisInputStep>(1)
  const [jdTab, setJdTab] = useState<JdTab>('link')
  const [jdUrl, setJdUrl] = useState('')
  const [jdText, setJdText] = useState('')
  const [resumeInputTab, setResumeInputTab] = useState<ResumeInputTab>('file')
  const [resumeText, setResumeText] = useState('')
  const [resumeFile, setResumeFile] = useState<File | null>(null)
  const [includeInterview, setIncludeInterview] = useState(false)
  const { fileCheck, checkFile } = useResumeFileCheck()
  const [isDragging, setIsDragging] = useState(false)
  const [formError, setFormError] = useState('')
  const [jobTitle, setJobTitle] = useState('')
  const [practiceStart, setPracticeStart] = useState(0)
  const [analysisResumeType, setAnalysisResumeType] = useState<InterviewPreviewRequest['resumeSource']['type']>('TEXT')
  const resultRef = useRef<HTMLElement>(null)

  const [analysisResult, setAnalysisResult] = useState<AnalysisResult | null>(null)
  const [analysisJobTitle, setAnalysisJobTitle] = useState('')
  const [analysisRunInfo, setAnalysisRunInfo] = useState<AnalysisRunInfo>({})
  const [analysisJdText, setAnalysisJdText] = useState('')
  const [analysisJdUrl, setAnalysisJdUrl] = useState('')
  const [sentenceTask, setSentenceTask] = useState<SentenceTask>({ status: 'idle' })
  const [sentenceStates, setSentenceStates] = useState<SentenceEditStates>({})
  const [sentenceFills, setSentenceFills] = useState<SentenceFills>({})
  const [fixIndex, setFixIndex] = useState<number | null>(null)
  const sentenceLoad = useRef<Promise<SentenceEdit[]> | null>(null)
  const { fetchJd, isFetchingJd, jdFetchState, resetJdFetchState } = useJdFetch()
  const { isSubmitting: isInterviewSubmitting, result: interviewResult, submit: submitInterview, resetResult: resetInterviewResult } = useInterviewPreview()
  const { reset: resetAnalysisProgress, start: startAnalysisProgress, state: analysisProgress, updateTask: updateAnalysisTask } = useAnalysisProgress()
  const analysisRunStarted = useRef(false)

  useEffect(() => () => { analysisRunStarted.current = false }, [])

  const trimmedJd = jdText.trim()
  const hasResumeSource = Boolean(analysisResult?.resumeText)
  const interviewAnalysisContext = getInterviewContext(analysisResult?.match)
  const interviewDuties = analysisResult?.match?.result?.responsibilities
  const orderedInterview = useMemo<ResultState>(() => (interviewResult.interviewPreview
    ? { ...interviewResult, interviewPreview: orderInterviewQuestions(interviewResult.interviewPreview) }
    : interviewResult), [interviewResult])
  const interviewPreview = orderedInterview.interviewPreview
  const sentenceEdits = sentenceTask.status === 'success' ? sentenceTask.edits : undefined
  const filledEdits = useMemo(() => sentenceEdits?.map((edit, index) => (
    { ...edit, improved: fillSentence(edit, sentenceFills[index]) }
  )), [sentenceEdits, sentenceFills])
  const exportedSentences = useMemo(() => sentenceEdits && exportSentences(sentenceEdits, sentenceFills), [sentenceEdits, sentenceFills])
  const resultResumeText = analysisResult?.resumeText ?? ''
  const sentenceLocations = useMemo(() => locateSentenceEdits(resultResumeText, sentenceEdits ?? []), [resultResumeText, sentenceEdits])
  const resultFor = (key: Exclude<AnalysisTaskKey, 'resume'>): ResultState => {
    const task = analysisProgress.tasks[key]
    if (task?.status === 'failed' || task?.status === 'skipped') {
      return { status: 'error', title: '분석을 완료하지 못했습니다', message: task.message ?? '', code: task.code }
    }
    if (task?.status === 'succeeded') return { status: 'success', title: '', message: '' }
    return { status: 'loading', title: '분석 결과를 기다리고 있습니다', message: '' }
  }
  const previewResult = { ...resultFor('match'), matchPreview: analysisResult?.match?.result ?? undefined }

  const readiness = getAnalysisReadiness({
    jdText,
    resumeFile: resumeInputTab === 'file' ? resumeFile : null,
    resumeText: resumeInputTab === 'text' ? resumeText : '',
  })
  const isCheckingResumeFile = resumeInputTab === 'file' && fileCheck.status === 'checking'
  const isResumeFileReady = fileCheck.status === 'ready'
  const resumeFileTextLength = fileCheck.status === 'ready' ? fileCheck.textLength : undefined
  const resumeFilePages = fileCheck.status === 'ready' ? fileCheck.pageCount : undefined
  if (resumeInputTab === 'file' && fileCheck.message) readiness.resume = fileCheck.message

  useEffect(() => {
    if (currentView === 'result') resultRef.current?.focus()
  }, [currentView])

  const canOpenResult = analysisProgress.status !== 'idle'
  const lockedViews: Partial<Record<AppView, string>> = {
    ...(canOpenResult ? {} : { result: '분석을 한 번 하면 볼 수 있어요' }),
    ...(hasResumeSource ? {} : { interview: '분석을 한 번 하면 할 수 있어요' }),
  }

  function navigate(view: AppView) {
    if (view !== 'result') setFixIndex(null)
    setCurrentView(view)
    syncViewPath(view)
  }

  const handleExportResult = () => {
    const match = previewResult.matchPreview
    if (!match && !exportedSentences) return
    const blob = new Blob([buildResultMarkdown(match, exportedSentences)], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `jdsnack-분석결과-${todayStamp()}.md`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
  }

  const handleJdUrlChange = (value: string) => {
    setJdUrl(value)
    resetJdFetchState()
    setFormError('')
  }
  const handleJdTextChange = (value: string) => {
    setJdText(value)
    resetJdFetchState()
    setFormError('')
  }
  const handleJdLinkNext = async () => {
    setFormError('')
    if (jdFetchState.status === 'fetched' && !readiness.jd) {
      setInputStep(2)
      return
    }
    await fetchJd(jdUrl, (fetched) => {
      setJdText(fetched.jdText)
      const jdError = validateJdText(fetched.jdText)
      if (jdError) setFormError(jdError)
      else setInputStep(2)
    })
  }
  const setFile = (file: File | null) => {
    setResumeFile(file)
    setFormError('')
    checkFile(file)
  }
  const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    setFile(event.currentTarget.files?.[0] ?? null)
    event.currentTarget.value = ''
  }
  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(false)
    const dropped = event.dataTransfer.files?.[0]
    if (dropped) setFile(dropped)
  }
  const handleResumeTextChange = (value: string) => { setResumeText(value); setFormError('') }
  const handleResumeInputTabChange = (tab: ResumeInputTab) => {
    if (tab === resumeInputTab) return
    setResumeInputTab(tab)
    setFormError('')
    checkFile(tab === 'file' ? resumeFile : null)
  }

  const handleSelectStep = (step: AnalysisInputStep) => {
    if (step > 1 && isFetchingJd) return
    if (step > 1 && readiness.jd) {
      setInputStep(1)
      setFormError(readiness.jd)
      return
    }
    setFormError('')
    setInputStep(step)
  }

  const handleStartAnalysis = async () => {
    if (analysisRunStarted.current || analysisProgress.status === 'running') return
    const inputError = readiness.jd ?? readiness.resume
    if (inputError) {
      setInputStep(readiness.jd ? 1 : 2)
      setFormError(inputError)
      return
    }

    setFormError('')
    analysisRunStarted.current = true
    resetInterviewResult()
    setPracticeStart(0)
    setJobTitle(jdFetchState.result?.title ?? '')
    setAnalysisResult(null)
    setAnalysisJobTitle(jdFetchState.result?.title ?? '')
    setAnalysisRunInfo({
      dutyCount: jdFetchState.result?.sectionCounts?.responsibilities,
      resumeLength: resumeInputTab === 'file' ? resumeFileTextLength : resumeText.trim().length,
      resumePages: resumeInputTab === 'file' ? resumeFilePages : undefined,
      includeInterview,
    })
    setAnalysisJdText(trimmedJd)
    setAnalysisResumeType(resumeInputTab === 'file' ? 'FILE' : 'TEXT')
    resetSentence()
    const runId = startAnalysisProgress()
    setCurrentView('result')
    updateAnalysisTask(runId, 'resume', 'running')
    try {
      const analysisJdUrl = jdFetchState.result?.sourceUrl || extractJdUrl(jdUrl)
      setAnalysisJdUrl(analysisJdUrl ?? '')
      const response = await analyzeResume({
        jdText: trimmedJd,
        ...(analysisJdUrl ? { jdUrl: analysisJdUrl } : {}),
        ...(resumeInputTab === 'text' ? { resumeText } : {}),
      }, resumeInputTab === 'file' ? resumeFile : null)
      setAnalysisResult(response)
      updateAnalysisTask(runId, 'resume', 'succeeded')
      for (const key of ANALYSIS_FEATURE_TASK_KEYS) {
        const task = response[key]
        updateAnalysisTask(runId, key, task?.result ? 'succeeded' : 'failed', {
          code: task?.error?.code,
          message: task?.error?.message,
        })
      }
      if (analysisRunStarted.current && includeInterview && response.resumeText) {
        const analysisContext = getInterviewContext(response.match)
        void submitInterview({
          resumeSource: { type: resumeInputTab === 'file' ? 'FILE' : 'TEXT', value: response.resumeText },
          jobTitle: jdFetchState.result?.title,
          jdText: trimmedJd,
          ...(analysisContext ? { analysisContext } : {}),
        })
      }
    } catch (error) {
      const code = error instanceof ApiContractError ? error.code : undefined
      const message = error instanceof ApiContractError && code === 'AI_QUOTA_EXCEEDED'
        ? quotaExceededMessage(error, 'analysis')
        : (code && ANALYSIS_ERROR_GUIDANCE[code]) || (error instanceof Error ? error.message : '이력서를 분석하지 못했습니다.')
      updateAnalysisTask(runId, 'resume', 'failed', { message, code })
      for (const key of ANALYSIS_FEATURE_TASK_KEYS) {
        updateAnalysisTask(runId, key, 'skipped', { message: '이력서 분석이 완료되지 않아 실행하지 못했습니다.' })
      }
    } finally {
      analysisRunStarted.current = false
      void refreshRemaining()
    }
  }

  function resetSentence() {
    setSentenceTask({ status: 'idle' })
    setSentenceStates({})
    setSentenceFills({})
    setFixIndex(null)
    sentenceLoad.current = null
  }

  /** 추천함에서 가져온 공고로 분석 입력을 채우고 새 분석 화면으로 넘긴다. */
  const handleUseAgentPosting = (posting: AgentJobPosting) => {
    setFormError('')
    resetJdFetchState()
    setInputStep(1)
    setJdUrl(posting.sourceUrl)
    if (posting.description) {
      setJdTab('paste')
      setJdText(posting.description)
    } else {
      setJdTab('link')
    }
    navigate('home')
  }

  const handleNewAnalysis = () => {
    navigate('home')
    setInputStep(1)
    setFormError('')
    setAnalysisResult(null)
    setAnalysisJdText('')
    setAnalysisJdUrl('')
    resetSentence()
    setResumeText('')
    setFile(null)
    setIncludeInterview(false)
    resetInterviewResult()
    analysisRunStarted.current = false
    resetAnalysisProgress()
  }

  /** 문장 첨삭은 사용자가 문장 고치기를 누를 때 한 번만 요청하고, 같은 분석에서는 받은 결과를 다시 쓴다. */
  const loadSentence = (): Promise<SentenceEdit[]> => {
    if (sentenceTask.status === 'success') return Promise.resolve(sentenceTask.edits)
    if (sentenceLoad.current) return sentenceLoad.current
    const resumeSourceText = analysisResult?.resumeText
    if (!resumeSourceText) {
      return Promise.reject(new Error('이력서 본문을 찾지 못했어요. 새 분석을 시작해 주세요.'))
    }
    setSentenceTask({ status: 'loading' })
    const request = previewSentence({
      resumeText: resumeSourceText,
      jdText: analysisJdText,
      ...(analysisJdUrl ? { jdUrl: analysisJdUrl } : {}),
    }).then((result) => {
      // 기다리는 사이 새 분석을 시작했으면 이전 분석의 문장을 섞지 않는다.
      if (sentenceLoad.current !== request) return []
      sentenceLoad.current = null
      setSentenceTask({ status: 'success', edits: result.edits })
      return result.edits
    }, (error: unknown) => {
      if (sentenceLoad.current !== request) return []
      sentenceLoad.current = null
      const code = error instanceof ApiContractError ? error.code : undefined
      const message = error instanceof ApiContractError && code === 'AI_QUOTA_EXCEEDED'
        ? quotaExceededMessage(error, 'analysis')
        : (code && ANALYSIS_ERROR_GUIDANCE[code]) || (error instanceof Error ? error.message : '문장 첨삭을 불러오지 못했습니다.')
      setSentenceTask({ status: 'error', message, code })
      throw new Error(message)
    })
    sentenceLoad.current = request
    // 분석 뒤 30분이 지난 요청은 분석 횟수를 쓴다.
    void request.catch(() => {}).then(refreshRemaining)
    return request
  }

  const handleInterviewSubmit = () => {
    if (!analysisResult?.resumeText || isInterviewSubmitting) return
    void submitInterview({
      resumeSource: { type: analysisResumeType, value: analysisResult.resumeText },
      jobTitle: jobTitle.trim() || undefined,
      jdText: analysisJdText,
      ...(interviewAnalysisContext ? { analysisContext: interviewAnalysisContext } : {}),
    })
  }

  const handleOpenQuestions = () => {
    navigate('questions')
    if (interviewResult.status === 'idle') handleInterviewSubmit()
  }

  const handleStartFixing = async () => {
    navigate('result')
    const edits = await loadSentence().catch(() => [])
    if (edits.length) setFixIndex(nextUndecided(edits.length, sentenceStates, -1) ?? 0)
  }

  const goToNextSentence = (states: SentenceEditStates) => {
    if (!sentenceEdits || fixIndex === null) return
    const next = nextUndecided(sentenceEdits.length, states, fixIndex)
    if (next === undefined) navigate('resume')
    else setFixIndex(next)
  }

  const handleFillSentence = (blankIndex: number, value: string) => {
    if (fixIndex === null) return
    const values = Array.from(sentenceEdits?.[fixIndex]?.blanks ?? [], (_, index) => (
      index === blankIndex ? value : sentenceFills[fixIndex]?.[index] ?? ''))
    setSentenceFills({ ...sentenceFills, [fixIndex]: values })
  }

  const handleDecideSentence = (state: SentenceEditState) => {
    if (fixIndex === null) return
    const states = { ...sentenceStates, [fixIndex]: state }
    setSentenceStates(states)
    goToNextSentence(states)
  }

  const undecidedCount = sentenceEdits?.filter((_, index) => !sentenceStates[index]).length
  const fixLabel = sentenceTask.status === 'loading' ? '고칠 문장 찾는 중'
    : undecidedCount === undefined ? '문장 고치기'
      : undecidedCount > 0 ? `고칠 문장 ${undecidedCount}개 고치기` : undefined

  const handleStartPractice = (questionIndex: number) => {
    setPracticeStart(questionIndex)
    navigate('interview')
  }

  return (
    <AppShell
      account={{ name: user?.displayName, dailyAnalysisLimit, remainingAnalysisCount }}
      currentView={currentView}
      lockedViews={lockedViews}
      showAdminMenu={user?.role === 'ADMIN'}
      onNavigate={navigate}
      onLogout={() => void logout()}
    >
      {currentView === 'home' && (
        <AnalysisInputView {...{
          jdTab, setJdTab, jdUrl, jdText, resumeInputTab, setResumeInputTab: handleResumeInputTabChange, resumeText,
          setResumeText: handleResumeTextChange, resumeFile, isCheckingResumeFile, isResumeFileReady, resumeFileTextLength,
          resumeFilePages, remainingAnalysisCount,
          isDragging, setIsDragging, readiness, formError, isFetchingJd, jdFetchState, handleJdUrlChange, handleJdTextChange,
          handleJdLinkNext, handleFileInput, handleDrop, handleStartAnalysis, inputStep, handleSelectStep, includeInterview,
          setIncludeInterview, onOpenExample: () => navigate('example'),
        }} />
      )}
      {currentView === 'example' && <ExampleResultView onStart={() => navigate('home')} />}
      {currentView === 'result' && (
        <AnalysisResultView
          {...{ previewResult, resultRef, analysisProgress }}
          runInfo={analysisRunInfo}
          remainingAnalysisCount={remainingAnalysisCount}
          jobTitle={analysisJobTitle || '직접 붙여넣은 공고'}
          hasResume={hasResumeSource}
          fixing={{
            status: sentenceTask.status,
            edits: sentenceEdits,
            exported: exportedSentences,
            fills: sentenceFills,
            message: sentenceTask.status === 'error' ? sentenceTask.message : undefined,
            states: sentenceStates,
            index: fixIndex,
            applicable: new Set(sentenceLocations.map(({ index }) => index)),
            startLabel: fixLabel ?? (sentenceEdits?.length ? '고친 이력서 보기' : undefined),
            start: () => { if (fixLabel) void handleStartFixing(); else navigate('resume') },
            select: setFixIndex,
            fill: handleFillSentence,
            decide: handleDecideSentence,
            undo: () => { if (fixIndex !== null) setSentenceStates({ ...sentenceStates, [fixIndex]: undefined }) },
            next: () => goToNextSentence(sentenceStates),
            hasNext: Boolean(sentenceEdits && fixIndex !== null
              && nextUndecided(sentenceEdits.length, sentenceStates, fixIndex) !== undefined),
          }}
          questions={interviewPreview?.questions}
          onOpenQuestions={handleOpenQuestions}
          onOpenCoverLetter={() => navigate('cover')}
          onOpenResume={() => navigate('resume')}
          onExport={handleExportResult}
          onPrint={() => window.print()}
          onNewAnalysis={handleNewAnalysis}
          onGoHome={() => navigate('home')}
        />
      )}
      {currentView === 'resume' && (
        <ResumeCompareView resumeText={resultResumeText} edits={filledEdits} locations={sentenceLocations} states={sentenceStates}
          fixLabel={fixLabel} onFix={() => void handleStartFixing()} onBack={() => navigate('result')}
          onSelect={(index) => { navigate('result'); setFixIndex(index) }} />
      )}
      {/* 초안과 입력은 다른 화면을 보고 돌아와도 남아 있도록 숨겨만 둔다. 새 분석을 시작하면 비운다. */}
      {resultResumeText && <div className="kept-view" hidden={currentView !== 'cover'} key={analysisProgress.runId}>
        <CoverLetterSection resumeText={resultResumeText} onBack={() => navigate('result')}
          onRequestEnd={() => void refreshRemaining()} />
      </div>}
      {currentView === 'questions' && (
        <InterviewQuestionsView result={orderedInterview} duties={interviewDuties} onBack={() => navigate('result')}
          onGenerate={handleInterviewSubmit} onPractice={handleStartPractice} />
      )}
      {currentView === 'interview' && (interviewPreview?.questions.length
        ? <InterviewWorkspace preview={interviewPreview} initialIndex={practiceStart} jobTitle={jobTitle.trim()}
          resumeText={resultResumeText} jdText={analysisJdText} duties={interviewDuties} onBack={() => navigate('questions')} />
        : <InterviewPreparation jobTitle={jobTitle} setJobTitle={setJobTitle} postingTitle={analysisJobTitle || '직접 붙여넣은 공고'}
          match={analysisResult?.match?.result ?? undefined} onGenerate={handleInterviewSubmit} onBack={() => navigate('result')}
          result={interviewResult} />)}
      {currentView === 'inbox' && <AgentInboxView onUsePosting={handleUseAgentPosting} onBack={() => navigate('home')} />}
      {currentView === 'admin' && <AiUsageDashboard onGoHome={() => navigate('home')} />}
    </AppShell>
  )
}

function AppContent() {
  const { status } = useAuthGate()
  return status === 'authenticated' ? <AuthenticatedApp /> : <PublicHome />
}

export default function App() {
  const legalPath = legalPathOf(window.location.pathname)
  if (legalPath) return <LegalPage path={legalPath} />
  if (window.location.pathname.replace(/\/$/, '') === '/faq') return <AuthGate><FaqPage /></AuthGate>
  return <AuthGate><AppContent /></AuthGate>
}
