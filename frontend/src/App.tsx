import type { ChangeEvent, DragEvent } from 'react'
import { useEffect, useRef, useState } from 'react'
import { AppShell, type AppView } from './components/AppShell'
import { AuthGate, AuthLoginAction, AuthLogoutAction } from './components/AuthGate'
import { useAuthGate } from './components/AuthGateContext'
import { useInterviewPreview } from './hooks/useInterviewPreview'
import { useMatchPreview } from './hooks/useMatchPreview'
import { useAnalysisHistory } from './hooks/useAnalysisHistory'
import { useAnalysisProgress } from './hooks/useAnalysisProgress'
import { useSavedResumes } from './hooks/useSavedResumes'
import { AnalysisInputView } from './features/analysis/AnalysisInputView'
import { AnalysisResultView } from './features/analysis/AnalysisResultView'
import { AnalysisStepper } from './features/analysis/AnalysisStepper'
import { InterviewWorkspace } from './features/analysis/InterviewWorkspace'
import { AnalysisHistoryView } from './features/analysis/AnalysisHistoryView'
import { AnalysisQualityPrototype } from './features/analysis/AnalysisQualityPrototype'
import { AiUsageDashboard } from './features/admin/AiUsageDashboard'
import { ApiContractError, analyzeResume } from './services/api'
import {
  ANALYSIS_OPTIONS,
  ANALYSIS_OPTION_REQUIRED_MESSAGE,
  DEFAULT_OPTIONS,
  RESUME_REQUIRED_MESSAGE,
  UNSUPPORTED_RESUME_FILE_MESSAGE,
  buildResultMarkdown,
  buildAnalysisHistoryMarkdown,
  analysisHistoryExportFileName,
  clearSavedOptions,
  getAnalysisReadiness,
  getFirstInvalidStep,
  getPrevalidationReasons,
  getStepError,
  inferResumeMode,
  loadSavedOptions,
  saveOptions,
  todayStamp,
  type AnalysisInputStep,
  type AnalysisOptionKey,
  type AnalysisPhase,
  type JdTab,
  type ResumeInputTab,
} from './features/analysis/analysisUtils'
import { getAnalysisTaskKeys } from './features/analysis/analysisProgressState'
import type { AnalysisResult, ApiErrorCode, ResultState, SavedResumeSummary } from './types/diagnosis'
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
  const [selectedSavedResume, setSelectedSavedResume] = useState<SavedResumeSummary | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [options, setOptions] = useState<Record<AnalysisOptionKey, boolean>>(
    () => loadSavedOptions() ?? { ...DEFAULT_OPTIONS },
  )
  const [formError, setFormError] = useState('')
  const [submittedOptions, setSubmittedOptions] = useState<Record<AnalysisOptionKey, boolean>>({
    jdMatch: false, ats: false, sentence: false, keyword: false,
  })
  const [jobTitle, setJobTitle] = useState('')
  const resultRef = useRef<HTMLElement>(null)

  const [analysisResult, setAnalysisResult] = useState<AnalysisResult | null>(null)
  const { fetchJd, isFetchingJd, jdFetchState } = useMatchPreview()
  const { isSubmitting: isInterviewSubmitting, result: interviewResult, submit: submitInterview } = useInterviewPreview()
  const { histories, selectedHistory, isLoading: isHistoryLoading, error: historyError, load: loadHistories, select: selectHistory, remove: removeHistory } = useAnalysisHistory()
  const { reset: resetAnalysisProgress, start: startAnalysisProgress, state: analysisProgress, updateTask: updateAnalysisTask } = useAnalysisProgress()
  const savedResumes = useSavedResumes()
  const analysisRunStarted = useRef(false)

  const trimmedJd = jdText.trim()
  const hasResumeSource = Boolean(analysisResult?.resumeText)
  const resultFor = (key: 'match' | 'ats' | 'sentence'): ResultState => {
    const task = analysisProgress.tasks[key]
    if (task?.status === 'failed' || task?.status === 'skipped') {
      return { status: 'error', title: '분석을 완료하지 못했습니다', message: task.message ?? '', code: task.code }
    }
    if (task?.status === 'succeeded') return { status: 'success', title: '', message: '' }
    return { status: 'loading', title: '분석 결과를 기다리고 있습니다', message: '' }
  }
  const previewResult = { ...resultFor('match'), matchPreview: analysisResult?.match?.result ?? undefined }
  const atsResult = { ...resultFor('ats'), atsPreview: analysisResult?.ats?.result ?? undefined }
  const sentenceResult = { ...resultFor('sentence'), sentencePreview: analysisResult?.sentence?.result ?? undefined }
  const selectedOptionKeys = ANALYSIS_OPTIONS.filter((option) => options[option.key]).map((option) => option.key)
  const readinessInput = {
    resumeFile: resumeInputTab === 'file' ? resumeFile : null,
    resumeText: resumeInputTab === 'text' ? resumeText : '',
    ...(resumeInputTab === 'saved' ? { savedResumeId: selectedSavedResume?.id ?? null } : {}),
    jdText,
    selectedOptionCount: selectedOptionKeys.length,
  }
  const readiness = getAnalysisReadiness(readinessInput)
  const prevalidationReasons = getPrevalidationReasons(readinessInput)
  const canStart = prevalidationReasons.length === 0

  useEffect(() => {
    if (analysisPhase === 'result') resultRef.current?.focus()
  }, [analysisPhase])

  useEffect(() => {
    try {
      saveOptions(options)
    } catch {
      // localStorage 비가용 시 무시
    }
  }, [options])

  const handleResetInput = () => {
    setJdText('')
    setJdUrl('')
    setResumeText('')
    setResumeFile(null)
    setSelectedSavedResume(null)
    setResumeInputTab('file')
    setOptions({ ...DEFAULT_OPTIONS })
    setFormError('')
    setInputStep(1)
    try {
      clearSavedOptions()
    } catch {
      // localStorage 비가용 시 무시
    }
  }

  const handleExportResult = () => {
    const match = previewResult.matchPreview
    const ats = atsResult.atsPreview
    const sentence = sentenceResult.sentencePreview
    if (!match && !ats && !sentence) return
    const blob = new Blob([buildResultMarkdown(match, sentence, ats, submittedOptions)], { type: 'text/markdown;charset=utf-8' })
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
  const setFile = (file: File | null) => { setResumeFile(file); setFormError('') }
  const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => setFile(event.target.files?.[0] ?? null)
  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(false)
    const dropped = event.dataTransfer.files?.[0]
    if (dropped) setFile(dropped)
  }
  const toggleOption = (key: AnalysisOptionKey) => { setOptions((current) => ({ ...current, [key]: !current[key] })); setFormError('') }
  const handleResumeTextChange = (value: string) => { setResumeText(value); setFormError('') }
  const handleResumeInputTabChange = (tab: ResumeInputTab) => {
    setResumeInputTab(tab)
    setFormError('')
    savedResumes.clearSaveFeedback()
    // 저장 이력서 목록은 탭을 처음 열 때 불러온다.
    if (tab === 'saved' && !savedResumes.hasLoaded && !savedResumes.isLoading) void savedResumes.load()
  }
  const handleSaveResume = async (name: string) => {
    if (resumeInputTab === 'file') {
      if (!resumeFile) return false
      return Boolean(await savedResumes.save(name, { file: resumeFile }))
    }
    return Boolean(await savedResumes.save(name, { resumeText }))
  }
  // 저장된 이력서를 고르면 이력서 단계를 마치고 바로 분석 항목 단계로 이동한다.
  const handleUseSavedResume = (resume: SavedResumeSummary) => {
    setSelectedSavedResume(resume)
    setFormError('')
    setInputStep(3)
  }
  const handleRenameSavedResume = async (id: string, name: string) => {
    const renamed = await savedResumes.rename(id, name)
    if (renamed) setSelectedSavedResume((current) => (current?.id === id ? renamed : current))
    return Boolean(renamed)
  }
  const handleDeleteSavedResume = async (resume: SavedResumeSummary) => {
    if (!window.confirm(`‘${resume.name}’ 이력서를 영구 삭제할까요? 삭제 후에는 되돌릴 수 없습니다. 이전 분석 내역에는 영향을 주지 않습니다.`)) return
    if (await savedResumes.remove(resume.id)) {
      setSelectedSavedResume((current) => (current?.id === resume.id ? null : current))
    }
  }

  // 다음 단계 진입은 기존 시작 전 검증 규칙(getAnalysisReadiness)을 단계별로 재사용한다.
  const handleNextStep = () => {
    if (inputStep === 3) return
    const error = getStepError(inputStep, readiness)
    if (error) { setFormError(error); return }
    setFormError('')
    setInputStep((inputStep + 1) as AnalysisInputStep)
  }
  const handlePrevStep = () => {
    setFormError('')
    setInputStep((current) => (current > 1 ? (current - 1) as AnalysisInputStep : current))
  }
  const handleSelectStep = (step: AnalysisInputStep) => {
    if (step > inputStep) {
      for (let previous = inputStep; previous < step; previous += 1) {
        const error = getStepError(previous as AnalysisInputStep, readiness)
        if (error) { setInputStep(previous as AnalysisInputStep); setFormError(error); return }
      }
    }
    setFormError('')
    setInputStep(step)
  }

  const handleStartAnalysis = async () => {
    if (analysisRunStarted.current || analysisProgress.status === 'running') return
    if (resumeInputTab === 'file' && !resumeFile) { setInputStep(2); setFormError(RESUME_REQUIRED_MESSAGE); return }
    const mode = resumeFile ? inferResumeMode(resumeFile) : null
    if (resumeInputTab === 'file' && !mode) { setInputStep(2); setFormError(UNSUPPORTED_RESUME_FILE_MESSAGE); return }
    if (prevalidationReasons.length > 0) {
      setInputStep(getFirstInvalidStep(readiness) ?? 3)
      setFormError(prevalidationReasons[0] ?? ANALYSIS_OPTION_REQUIRED_MESSAGE)
      return
    }

    setFormError('')
    analysisRunStarted.current = true
    setSubmittedOptions({ ...options })
    setAnalysisResult(null)
    const runId = startAnalysisProgress(options)
    const featureKeys = getAnalysisTaskKeys(options).filter((key) => key !== 'resume')
    setAnalysisPhase('result')
    updateAnalysisTask(runId, 'resume', 'running')
    try {
      const response = await analyzeResume({
        jdText: trimmedJd,
        jdUrl: jdUrl.trim(),
        options,
        ...(resumeInputTab === 'text' ? { resumeText } : {}),
        ...(resumeInputTab === 'saved' && selectedSavedResume ? { savedResumeId: selectedSavedResume.id } : {}),
      }, resumeInputTab === 'file' ? resumeFile : null)
      setAnalysisResult(response)
      updateAnalysisTask(runId, 'resume', 'succeeded')
      for (const key of featureKeys) {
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
      for (const key of featureKeys) {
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
    setResumeFile(null)
    setSelectedSavedResume(null)
    analysisRunStarted.current = false
    resetAnalysisProgress()
  }

  const handleInterviewSubmit = async () => {
    const resumeSource = analysisResult?.resumeText ?? ''
    await submitInterview({ resumeSource: { type: 'FILE', value: resumeSource }, jobTitle: jobTitle.trim(), jdText: trimmedJd })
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
        <AnalysisInputView {...{ jdTab, setJdTab, jdUrl, jdText, trimmedJd, resumeInputTab, setResumeInputTab: handleResumeInputTabChange, resumeText, setResumeText: handleResumeTextChange, resumeFile, isDragging, setIsDragging, options, formError, prevalidationReasons, canStart, isFetchingJd, jdFetchState, handleJdUrlChange, handleJdTextChange, handleJdFetch, handleFileInput, handleDrop, setFile, toggleOption, handleStartAnalysis, handleResetInput, inputStep, handleNextStep, handlePrevStep, handleSelectStep, savedResumes, selectedSavedResume, handleSaveResume, handleUseSavedResume, handleRenameSavedResume, handleDeleteSavedResume }} />
        ) : (
          <div className="analysis-flow-result">
            <AnalysisStepper currentStep={4} isStepDone={(step) => step < 4} />
            <AnalysisResultView {...{ submittedOptions, previewResult, atsResult, sentenceResult, resultRef, handleExportResult, handlePrintResult: () => window.print(), handleNewAnalysis, analysisProgress }} />
          </div>
        )
      ) : currentView === 'admin' ? (
        <AiUsageDashboard onGoHome={() => { setCurrentView('home'); syncViewPath('home') }} />
      ) : currentView === 'interview' ? (
        <InterviewWorkspace {...{ jobTitle, setJobTitle, hasResumeSource, trimmedJd, isInterviewSubmitting, handleInterviewSubmit, interviewResult }} />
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
