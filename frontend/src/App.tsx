import type { ChangeEvent, DragEvent } from 'react'
import { useEffect, useRef, useState } from 'react'
import { AppShell, type AppView } from './components/AppShell'
import { AuthGate, AuthLogoutAction } from './components/AuthGate'
import { useAuthGate } from './components/AuthGateContext'
import { PublicHome } from './components/PublicHome'
import { useInterviewPreview } from './hooks/useInterviewPreview'
import { extractJdUrl, useJdFetch } from './hooks/useJdFetch'
import { useAnalysisHistory } from './hooks/useAnalysisHistory'
import { useAnalysisProgress } from './hooks/useAnalysisProgress'
import { useResumeFileCheck } from './hooks/useResumeFileCheck'
import { AnalysisInputView } from './features/analysis/AnalysisInputView'
import { AnalysisResultView } from './features/analysis/AnalysisResultView'
import { SentenceWorkspace } from './features/analysis/SentenceWorkspace'
import { SENTENCE_WORKSPACE_PATH } from './features/analysis/sentenceWorkspaceTransfer'
import { InterviewPreparation, InterviewWorkspace } from './features/analysis/InterviewWorkspace'
import { InterviewQuestionsDialog } from './features/analysis/InterviewQuestionsDialog'
import { AnalysisHistoryView } from './features/analysis/AnalysisHistoryView'
import { AnalysisQualityPrototype } from './features/analysis/AnalysisQualityPrototype'
import { AgentInboxView } from './features/agent-inbox/AgentInboxView'
import { AiUsageDashboard } from './features/admin/AiUsageDashboard'
import { ApiContractError, analyzeResume, previewSentence } from './services/api'
import {
  buildResultMarkdown,
  buildAnalysisHistoryMarkdown,
  analysisHistoryExportFileName,
  getAnalysisReadiness,
  todayStamp,
  type AnalysisInputStep,
  type JdTab,
  type ResumeInputTab,
} from './features/analysis/analysisUtils'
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
  const { user } = useAuthGate()
  const [currentView, setCurrentView] = useState<AppView>(initialView)
  const [navigationMessage, setNavigationMessage] = useState('')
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
  const [interviewDialogOpen, setInterviewDialogOpen] = useState(false)
  const [practiceStart, setPracticeStart] = useState(0)
  const [analysisResumeType, setAnalysisResumeType] = useState<InterviewPreviewRequest['resumeSource']['type']>('TEXT')
  const resultRef = useRef<HTMLElement>(null)

  const [analysisResult, setAnalysisResult] = useState<AnalysisResult | null>(null)
  const [analysisLabels, setAnalysisLabels] = useState({ jobTitle: '', resumeName: '' })
  const [analysisJdText, setAnalysisJdText] = useState('')
  const [analysisJdUrl, setAnalysisJdUrl] = useState('')
  const [sentenceTask, setSentenceTask] = useState<SentenceTask>({ status: 'idle' })
  const sentenceLoad = useRef<Promise<SentenceEdit[]> | null>(null)
  const { fetchJd, isFetchingJd, jdFetchState, resetJdFetchState } = useJdFetch()
  const { isSubmitting: isInterviewSubmitting, result: interviewResult, submit: submitInterview, resetResult: resetInterviewResult } = useInterviewPreview()
  const { histories, selectedHistory, isLoading: isHistoryLoading, error: historyError, load: loadHistories, select: selectHistory, remove: removeHistory } = useAnalysisHistory()
  const { reset: resetAnalysisProgress, start: startAnalysisProgress, state: analysisProgress, updateTask: updateAnalysisTask } = useAnalysisProgress()
  const analysisRunStarted = useRef(false)

  useEffect(() => () => { analysisRunStarted.current = false }, [])

  const trimmedJd = jdText.trim()
  const hasResumeSource = Boolean(analysisResult?.resumeText)
  const interviewAnalysisContext = getInterviewContext(analysisResult?.match)
  const interviewDuties = analysisResult?.match?.result?.responsibilities
  const interviewPreview = interviewResult.interviewPreview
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
  if (resumeInputTab === 'file' && fileCheck.message) readiness.resume = fileCheck.message

  useEffect(() => {
    if (currentView === 'result') resultRef.current?.focus()
  }, [currentView])

  function navigate(view: AppView) {
    const needsAnalysis = (view === 'result' && analysisProgress.status === 'idle')
      || (view === 'interview' && !hasResumeSource)
    const nextView = needsAnalysis ? 'home' : view
    setNavigationMessage(needsAnalysis ? '먼저 새 분석을 시작해 주세요.' : '')
    setInterviewDialogOpen(false)
    setCurrentView(nextView)
    syncViewPath(nextView)
    if (nextView === 'history') void loadHistories()
  }

  const handleResetInput = () => {
    setJdText('')
    setJdUrl('')
    resetJdFetchState()
    setResumeText('')
    setFile(null)
    setResumeInputTab('file')
    setIncludeInterview(false)
    setFormError('')
    setInputStep(1)
  }

  const handleExportResult = () => {
    const match = previewResult.matchPreview
    const sentence = sentenceTask.status === 'success' ? { edits: sentenceTask.edits } : undefined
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
  const handleJdFetch = async () => {
    setFormError('')
    await fetchJd(jdUrl, (fetched) => setJdText(fetched.jdText))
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
    if (step === 3 && readiness.resume) {
      setInputStep(2)
      setFormError(readiness.resume)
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
    setJobTitle('')
    setAnalysisResult(null)
    setAnalysisLabels({
      jobTitle: jdFetchState.result?.title || '채용 공고',
      resumeName: resumeInputTab === 'file' ? resumeFile?.name || '내 이력서' : '직접 입력한 이력서',
    })
    setAnalysisJdText(trimmedJd)
    setAnalysisResumeType(resumeInputTab === 'file' ? 'FILE' : 'TEXT')
    setSentenceTask({ status: 'idle' })
    sentenceLoad.current = null
    const runId = startAnalysisProgress()
    setNavigationMessage('')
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
    }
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
    setSentenceTask({ status: 'idle' })
    sentenceLoad.current = null
    setResumeText('')
    setFile(null)
    setIncludeInterview(false)
    resetInterviewResult()
    analysisRunStarted.current = false
    resetAnalysisProgress()
  }

  /** 문장 첨삭은 사용자가 결과 화면에서 해당 화면을 열 때 한 번만 요청하고, 같은 분석에서는 받은 결과를 다시 쓴다. */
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
      sentenceLoad.current = null
      setSentenceTask({ status: 'success', edits: result.edits })
      return result.edits
    }, (error: unknown) => {
      sentenceLoad.current = null
      const code = error instanceof ApiContractError ? error.code : undefined
      const message = error instanceof ApiContractError && code === 'AI_QUOTA_EXCEEDED'
        ? quotaExceededMessage(error, 'analysis')
        : (code && ANALYSIS_ERROR_GUIDANCE[code]) || (error instanceof Error ? error.message : '문장 첨삭을 불러오지 못했습니다.')
      setSentenceTask({ status: 'error', message, code })
      throw new Error(message)
    })
    sentenceLoad.current = request
    return request
  }

  const handleInterviewSubmit = () => {
    if (!analysisResult?.resumeText || isInterviewSubmitting) return
    void submitInterview({
      resumeSource: { type: analysisResumeType, value: analysisResult.resumeText },
      jobTitle: jobTitle.trim() || (analysisLabels.jobTitle === '채용 공고' ? undefined : analysisLabels.jobTitle),
      jdText: analysisJdText,
      ...(interviewAnalysisContext ? { analysisContext: interviewAnalysisContext } : {}),
    })
  }

  const handlePrepareInterview = () => {
    setInterviewDialogOpen(true)
    if (interviewResult.status === 'idle') handleInterviewSubmit()
  }

  const handleStartPractice = (questionIndex: number) => {
    setPracticeStart(questionIndex)
    navigate('interview')
  }

  return (
    <AppShell
      topbarAction={<AuthLogoutAction />}
      currentView={currentView}
      showAdminMenu={user?.role === 'ADMIN'}
      onNavigate={navigate}
    >
      {currentView === 'home' ? (
        <>
          {navigationMessage && <p role="status">{navigationMessage}</p>}
          <AnalysisInputView {...{ jdTab, setJdTab, jdUrl, jdText, resumeInputTab, setResumeInputTab: handleResumeInputTabChange, resumeText, setResumeText: handleResumeTextChange, resumeFile, isCheckingResumeFile, isResumeFileReady, resumeFileTextLength, isDragging, setIsDragging, readiness, formError, isFetchingJd, jdFetchState, handleJdUrlChange, handleJdTextChange, handleJdFetch, handleFileInput, handleDrop, setFile, handleStartAnalysis, handleResetInput, inputStep, handleSelectStep, includeInterview, setIncludeInterview }} />
        </>
      ) : currentView === 'result' ? (
        <>
          <AnalysisResultView
            {...{ previewResult, resultRef, handleExportResult, handleNewAnalysis, analysisProgress, loadSentence }}
            sentenceStatus={sentenceTask.status}
            sentenceEdits={sentenceTask.status === 'success' ? sentenceTask.edits : undefined}
            sentenceMessage={sentenceTask.status === 'error' ? sentenceTask.message : undefined}
            handlePrintResult={() => window.print()}
            handlePrepareInterview={hasResumeSource ? handlePrepareInterview : undefined}
            interviewQuestionCount={interviewPreview?.questions.length}
            resumeText={analysisResult?.resumeText}
            analysisLabels={analysisLabels}
          />
          {interviewDialogOpen && <InterviewQuestionsDialog result={interviewResult} duties={interviewDuties}
            onClose={() => setInterviewDialogOpen(false)} onGenerate={handleInterviewSubmit} onPractice={handleStartPractice} />}
        </>
      ) : currentView === 'admin' ? (
        <AiUsageDashboard onGoHome={() => navigate('home')} />
      ) : currentView === 'inbox' ? (
        <AgentInboxView onUsePosting={handleUseAgentPosting} />
      ) : currentView === 'interview' ? (
        interviewPreview?.questions.length && analysisResult?.resumeText
          ? <InterviewWorkspace preview={interviewPreview} initialIndex={practiceStart}
            jobTitle={analysisLabels.jobTitle === '채용 공고' ? jobTitle.trim() : analysisLabels.jobTitle}
            resumeText={analysisResult.resumeText} jdText={analysisJdText} duties={interviewDuties} />
          : <InterviewPreparation jobTitle={jobTitle} setJobTitle={setJobTitle} analysisContext={interviewAnalysisContext}
            onGenerate={handleInterviewSubmit} result={interviewResult} />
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
  return status === 'authenticated' ? <AuthenticatedApp /> : <PublicHome />
}

export default function App() {
  if (window.location.pathname === SENTENCE_WORKSPACE_PATH) return <SentenceWorkspace />
  return <AuthGate><AppContent /></AuthGate>
}
