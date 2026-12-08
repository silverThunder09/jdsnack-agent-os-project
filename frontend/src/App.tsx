import type { ChangeEvent, DragEvent } from 'react'
import { useEffect, useRef, useState } from 'react'
import { AppShell, type AppView } from './components/AppShell'
import { AuthGate, AuthLoginAction, AuthLogoutAction } from './components/AuthGate'
import { useAuthGate } from './components/AuthGateContext'
import { useInterviewPreview } from './hooks/useInterviewPreview'
import { useMatchPreview } from './hooks/useMatchPreview'
import { useAnalysisHistory } from './hooks/useAnalysisHistory'
import { useAnalysisProgress } from './hooks/useAnalysisProgress'
import { useResumeFileCheck } from './hooks/useResumeFileCheck'
import { AnalysisInputView } from './features/analysis/AnalysisInputView'
import { AnalysisResultView } from './features/analysis/AnalysisResultView'
import { InterviewWorkspace } from './features/analysis/InterviewWorkspace'
import { AnalysisHistoryView } from './features/analysis/AnalysisHistoryView'
import { AnalysisQualityPrototype } from './features/analysis/AnalysisQualityPrototype'
import { AiUsageDashboard } from './features/admin/AiUsageDashboard'
import { ApiContractError, analyzeResume } from './services/api'
import {
  buildResultMarkdown,
  buildAnalysisHistoryMarkdown,
  analysisHistoryExportFileName,
  getAnalysisReadiness,
  todayStamp,
  type AnalysisInputStep,
  type AnalysisPhase,
  type JdTab,
  type ResumeInputTab,
} from './features/analysis/analysisUtils'
import { ANALYSIS_FEATURE_TASK_KEYS, type AnalysisTaskKey } from './features/analysis/analysisProgressState'
import type { AnalysisResult, ApiErrorCode, InterviewAnalysisContext, ResultState } from './types/diagnosis'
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

function quotaExceededMessage(error: ApiContractError): string {
  const metadata = error.metadata
  const usageMessage = typeof metadata?.remaining === 'number' && typeof metadata.limit === 'number'
    ? ` 남은 횟수: ${metadata.remaining}/${metadata.limit}회.`
    : ''
  const resetDate = metadata?.resetAt ? new Date(metadata.resetAt) : null
  const resetMessage = resetDate && !Number.isNaN(resetDate.getTime())
    ? ` 다음 이용 가능 시각: ${new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }).format(resetDate)}`
    : ''
  return `${error.message}${usageMessage}${resetMessage}`
}

const ADMIN_PATH = '/admin/ai-usage'

function initialView(): AppView {
  return window.location.pathname === ADMIN_PATH ? 'admin' : 'home'
}

/** 관리자 화면만 주소(/admin/ai-usage)를 가진다. 다른 화면으로 가면 루트 주소로 돌린다. */
function syncViewPath(view: AppView): void {
  const path = view === 'admin' ? ADMIN_PATH : '/'
  if (window.location.pathname !== path) {
    window.history.pushState(window.history.state, '', path)
  }
}

function PublicHomeApp() {
  const { openLogin } = useAuthGate()
  const [isSidebarOpen, setIsSidebarOpen] = useState(false)

  return (
    <AppShell
      topbarAction={<AuthLoginAction />}
      currentView="home"
      isSidebarOpen={isSidebarOpen}
      isAuthenticated={false}
      onNavigate={() => setIsSidebarOpen(false)}
      onToggleSidebar={() => setIsSidebarOpen((current) => !current)}
    >
      <section className="public-home" aria-label="JDSnack 공개 홈">
        <div className="public-home__content">
          <span className="public-home__eyebrow">JDSnack</span>
          <h1>합격을 위한<br />분석을 시작해보세요</h1>
          <p>이력서와 채용 공고를 함께 살펴보고,<br />지원 전에 보완할 점을 찾아드릴게요.</p>
          <button type="button" className="public-home__cta" onClick={openLogin}>로그인하고 분석 시작하기</button>
        </div>
      </section>
    </AppShell>
  )
}

function AuthenticatedApp() {
  const { user } = useAuthGate()
  const [currentView, setCurrentView] = useState<AppView>(initialView)
  const [isSidebarOpen, setIsSidebarOpen] = useState(false)
  const [analysisPhase, setAnalysisPhase] = useState<AnalysisPhase>('input')
  const [inputStep, setInputStep] = useState<AnalysisInputStep>(1)
  const [jdTab, setJdTab] = useState<JdTab>('link')
  const [jdUrl, setJdUrl] = useState('')
  const [jdText, setJdText] = useState('')
  const [resumeInputTab, setResumeInputTab] = useState<ResumeInputTab>('file')
  const [resumeText, setResumeText] = useState('')
  const [resumeFile, setResumeFile] = useState<File | null>(null)
  const { fileCheck, checkFile } = useResumeFileCheck()
  const [isDragging, setIsDragging] = useState(false)
  const [formError, setFormError] = useState('')
  const [jobTitle, setJobTitle] = useState('')
  const resultRef = useRef<HTMLElement>(null)

  const [analysisResult, setAnalysisResult] = useState<AnalysisResult | null>(null)
  const { fetchJd, isFetchingJd, jdFetchState } = useMatchPreview()
  const { isSubmitting: isInterviewSubmitting, result: interviewResult, submit: submitInterview } = useInterviewPreview()
  const { histories, selectedHistory, isLoading: isHistoryLoading, error: historyError, load: loadHistories, select: selectHistory, remove: removeHistory } = useAnalysisHistory()
  const { reset: resetAnalysisProgress, start: startAnalysisProgress, state: analysisProgress, updateTask: updateAnalysisTask } = useAnalysisProgress()
  const analysisRunStarted = useRef(false)

  const trimmedJd = jdText.trim()
  const hasResumeSource = Boolean(analysisResult?.resumeText)
  const matchForInterview = analysisResult?.match?.result
  const interviewAnalysisContext: InterviewAnalysisContext | undefined =
    matchForInterview && (matchForInterview.gaps.length > 0 || matchForInterview.missingKeywords.length > 0)
      ? { gaps: matchForInterview.gaps, missingKeywords: matchForInterview.missingKeywords }
      : undefined
  const resultFor = (key: Exclude<AnalysisTaskKey, 'resume'>): ResultState => {
    const task = analysisProgress.tasks[key]
    if (task?.status === 'failed' || task?.status === 'skipped') {
      return { status: 'error', title: '분석을 완료하지 못했습니다', message: task.message ?? '', code: task.code }
    }
    if (task?.status === 'succeeded') return { status: 'success', title: '', message: '' }
    return { status: 'loading', title: '분석 결과를 기다리고 있습니다', message: '' }
  }
  const previewResult = { ...resultFor('match'), matchPreview: analysisResult?.match?.result ?? undefined }
  const sentenceResult = { ...resultFor('sentence'), sentencePreview: analysisResult?.sentence?.result ?? undefined }

  const readiness = getAnalysisReadiness({
    jdText,
    resumeFile: resumeInputTab === 'file' ? resumeFile : null,
    resumeText: resumeInputTab === 'text' ? resumeText : '',
  })
  const isCheckingResumeFile = resumeInputTab === 'file' && fileCheck.status === 'checking'
  if (resumeInputTab === 'file' && fileCheck.message) readiness.resume = fileCheck.message

  useEffect(() => {
    if (analysisPhase === 'result') resultRef.current?.focus()
  }, [analysisPhase])

  const handleResetInput = () => {
    setJdText('')
    setJdUrl('')
    setResumeText('')
    setFile(null)
    setResumeInputTab('file')
    setFormError('')
    setInputStep(1)
  }

  const handleExportResult = () => {
    const match = previewResult.matchPreview
    const sentence = sentenceResult.sentencePreview
    if (!match && !sentence) return
    const blob = new Blob([buildResultMarkdown(match, sentence)], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `jdsnack-분석결과-${todayStamp()}.md`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
  }

  const handleExportHistory = () => {
    if (!selectedHistory) return
    const markdown = buildAnalysisHistoryMarkdown(selectedHistory)
    if (!markdown) return
    const blob = new Blob([markdown], { type: 'text/markdown' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = analysisHistoryExportFileName(selectedHistory)
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
  }

  const handleJdUrlChange = (value: string) => { setJdUrl(value); setFormError('') }
  const handleJdTextChange = (value: string) => { setJdText(value); setFormError('') }
  const handleJdFetch = async () => { await fetchJd(jdUrl, { onFetched: (fetched) => setJdText(fetched.jdText) }) }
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
    if (step === 2 && readiness.jd) {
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
    setAnalysisResult(null)
    const runId = startAnalysisProgress()
    setAnalysisPhase('result')
    updateAnalysisTask(runId, 'resume', 'running')
    try {
      const response = await analyzeResume({
        jdText: trimmedJd,
        ...(jdUrl.trim() ? { jdUrl: jdUrl.trim() } : {}),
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
    } catch (error) {
      const code = error instanceof ApiContractError ? error.code : undefined
      const message = error instanceof ApiContractError && code === 'AI_QUOTA_EXCEEDED'
        ? quotaExceededMessage(error)
        : (code && ANALYSIS_ERROR_GUIDANCE[code]) || (error instanceof Error ? error.message : '이력서를 분석하지 못했습니다.')
      updateAnalysisTask(runId, 'resume', 'failed', { message, code })
      for (const key of ANALYSIS_FEATURE_TASK_KEYS) {
        updateAnalysisTask(runId, key, 'skipped', { message: '이력서 분석이 완료되지 않아 실행하지 못했습니다.' })
      }
    }
  }

  const handleNewAnalysis = () => {
    setAnalysisPhase('input')
    setInputStep(1)
    setFormError('')
    setAnalysisResult(null)
    setResumeText('')
    setFile(null)
    analysisRunStarted.current = false
    resetAnalysisProgress()
  }

  const handleInterviewSubmit = async () => {
    const resumeSource = analysisResult?.resumeText ?? ''
    await submitInterview({
      resumeSource: { type: 'FILE', value: resumeSource },
      jobTitle: jobTitle.trim(),
      jdText: trimmedJd,
      ...(interviewAnalysisContext ? { analysisContext: interviewAnalysisContext } : {}),
    })
  }

  const handlePrepareInterview = () => {
    setCurrentView('interview')
    syncViewPath('interview')
  }

  return (
    <AppShell
      topbarAction={<AuthLogoutAction />}
      currentView={currentView}
      isSidebarOpen={isSidebarOpen}
      showAdminMenu={user?.role === 'ADMIN'}
      onNavigate={(view) => { setCurrentView(view); syncViewPath(view); setIsSidebarOpen(false); if (view === 'history') void loadHistories() }}
      onToggleSidebar={() => setIsSidebarOpen((current) => !current)}
    >
      {currentView === 'home' ? (
        analysisPhase === 'input' ? (
        <AnalysisInputView {...{ jdTab, setJdTab, jdUrl, jdText, trimmedJd, resumeInputTab, setResumeInputTab: handleResumeInputTabChange, resumeText, setResumeText: handleResumeTextChange, resumeFile, isCheckingResumeFile, isDragging, setIsDragging, readiness, formError, isFetchingJd, jdFetchState, handleJdUrlChange, handleJdTextChange, handleJdFetch, handleFileInput, handleDrop, setFile, handleStartAnalysis, handleResetInput, inputStep, handleSelectStep }} />
        ) : (
          <div className="analysis-flow-result">
            <AnalysisResultView {...{ previewResult, sentenceResult, resultRef, handleExportResult, handlePrintResult: () => window.print(), handleNewAnalysis, analysisProgress, handlePrepareInterview: hasResumeSource ? handlePrepareInterview : undefined }} />
          </div>
        )
      ) : currentView === 'admin' ? (
        <AiUsageDashboard onGoHome={() => { setCurrentView('home'); syncViewPath('home') }} />
      ) : currentView === 'interview' ? (
        <InterviewWorkspace {...{ jobTitle, setJobTitle, hasResumeSource, trimmedJd, analysisContext: interviewAnalysisContext, isInterviewSubmitting, handleInterviewSubmit, interviewResult }} />
      ) : (
        <AnalysisHistoryView
          histories={histories}
          selectedHistory={selectedHistory}
          isLoading={isHistoryLoading}
          error={historyError}
          onLoad={loadHistories}
          onSelect={selectHistory}
          onDelete={removeHistory}
          onExport={handleExportHistory}
        />
      )}
    </AppShell>
  )
}

function AppContent() {
  const { status } = useAuthGate()
  const isQualityPrototype = import.meta.env.DEV && new URLSearchParams(window.location.search).get('prototype') === 'analysis-quality'
  if (isQualityPrototype) return <AnalysisQualityPrototype />
  return status === 'authenticated' ? <AuthenticatedApp /> : <PublicHomeApp />
}

export default function App() {
  return <AuthGate><AppContent /></AuthGate>
}
