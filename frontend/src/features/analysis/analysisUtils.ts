import type { AnalysisHistoryDetail, AtsPreviewResult, JdInputType, JdSourceSite, MatchGapDetail, MatchPreviewResult, ResumeInputMode, SentencePreviewResult } from '../../types/diagnosis'
import { validateJdText } from '../../hooks/useMatchPreview'

export type JdTab = 'link' | 'paste'
export type ResumeInputTab = 'text' | 'file'
export type AnalysisPhase = 'input' | 'result'
export type AnalysisOptionKey = 'jdMatch' | 'ats' | 'sentence' | 'keyword'

export const JD_MAX_LENGTH = 10_000
export const RESUME_REQUIRED_MESSAGE = '이력서 파일을 업로드해 주세요.'
export const UNSUPPORTED_RESUME_FILE_MESSAGE = '지원하지 않는 파일 형식입니다. PDF 또는 DOCX 파일을 올려 주세요.'
export const ANALYSIS_OPTION_REQUIRED_MESSAGE = '분석 항목을 1개 이상 선택해 주세요.'

export interface JdSourceMetadata {
  inputType: JdInputType
  sourceSite: JdSourceSite | null
}

export function inferJdSourceMetadata(value: string): JdSourceMetadata {
  const trimmed = value.trim()
  if (!trimmed) return { inputType: 'TEXT', sourceSite: null }

  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { inputType: 'TEXT', sourceSite: null }
    }

    const host = parsed.hostname.toLowerCase()
    if (host === 'saramin.co.kr' || host === 'www.saramin.co.kr') {
      return { inputType: 'SARAMIN_URL', sourceSite: 'saramin' }
    }
    if (host === 'jobkorea.co.kr' || host === 'www.jobkorea.co.kr') {
      return { inputType: 'JOBKOREA_URL', sourceSite: 'jobkorea' }
    }
    if ((host === 'wanted.co.kr' || host === 'www.wanted.co.kr') && /^\/wd\/[1-9]\d*\/?$/.test(parsed.pathname)) {
      return { inputType: 'WANTED_URL', sourceSite: 'wanted' }
    }
  } catch {
    // URL validation and source validation are handled by the backend.
  }

  return { inputType: 'TEXT', sourceSite: null }
}

export const ANALYSIS_OPTIONS: {
  key: AnalysisOptionKey
  label: string
  description: string
  recommended: boolean
  enabled: boolean
}[] = [
  { key: 'jdMatch', label: 'JD 적합도', description: '이력서와 JD의 핵심 키워드 및 역량 적합도를 분석합니다.', recommended: true, enabled: true },
  { key: 'ats', label: 'ATS 분석', description: 'ATS 통과 가능성과 포맷, 키워드 최적화 여부를 분석합니다.', recommended: true, enabled: true },
  { key: 'sentence', label: '문장 첨삭', description: '문장 표현, 가독성, 문법 및 전문성 향상을 제안합니다.', recommended: false, enabled: true },
  { key: 'keyword', label: '키워드 분석', description: '주요 키워드 누락 여부와 활용도를 분석합니다.', recommended: false, enabled: true },
]

export const PROGRESS_STEPS = [
  { title: '채용 공고(JD) 수집', description: '링크 또는 내용을 통해 JD를 분석합니다.' },
  { title: '이력서 파싱', description: '이력서의 경력, 스킬, 경험을 추출합니다.' },
  { title: 'AI 종합 분석', description: '적합도, ATS, 첨삭 등 항목별 분석 수행' },
  { title: '결과 제공', description: '맞춤형 인사이트와 개선안을 제공합니다.' },
]

export const ACCURACY_TIPS = [
  '원본 JD 전체 내용을 제공해 주세요.',
  '최신 이력서를 업로드해 주세요.',
  '경력 및 성과는 구체적으로 작성된 이력서일수록 정확도가 높아집니다.',
]

export const DEFAULT_OPTIONS: Record<AnalysisOptionKey, boolean> = {
  jdMatch: true,
  ats: true,
  sentence: true,
  keyword: true,
}

export function loadSavedOptions(): Record<AnalysisOptionKey, boolean> | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem('jdsnack.analysis-input')
    if (!raw) return null
    const parsed = JSON.parse(raw) as { options?: unknown }
    const savedOptions = (parsed.options ?? {}) as Partial<Record<AnalysisOptionKey, boolean>>
    return { ...DEFAULT_OPTIONS, ...savedOptions }
  } catch {
    return null
  }
}

export function saveOptions(options: Record<AnalysisOptionKey, boolean>) {
  window.localStorage.setItem('jdsnack.analysis-input', JSON.stringify({ options }))
}

export function clearSavedOptions() {
  window.localStorage.removeItem('jdsnack.analysis-input')
}

export const NO_RESUME_EVIDENCE_LABEL = '이력서에 관련 경험이 없음: 보강 방법 제안'

export interface MatchGapItem {
  gap: string
  detail: MatchGapDetail | null
}

function isGapDetail(value: unknown): value is MatchGapDetail {
  if (!value || typeof value !== 'object') return false
  const detail = value as Record<string, unknown>
  return typeof detail.jdEvidence === 'string'
    && detail.jdEvidence.trim().length > 0
    && (detail.rewriteExamples === undefined || Array.isArray(detail.rewriteExamples))
}

/** gaps와 gapDetails를 같은 순서로 묶는다. gapDetails가 없거나 형식이 맞지 않으면 기존 Gap 문구만 남긴다. */
export function matchGapItems(match: Pick<MatchPreviewResult, 'gaps' | 'gapDetails'>): MatchGapItem[] {
  const gaps = Array.isArray(match.gaps) ? match.gaps : []
  const details = Array.isArray(match.gapDetails) && match.gapDetails.length === gaps.length ? match.gapDetails : []
  return gaps.map((gap, index) => {
    const raw: unknown = details[index]
    if (!isGapDetail(raw)) return { gap, detail: null }
    const rewriteExamples = (raw.rewriteExamples ?? []).filter((example): example is string => typeof example === 'string' && example.trim().length > 0)
    const improvementAdvice = typeof raw.improvementAdvice === 'string' && raw.improvementAdvice.trim() ? raw.improvementAdvice : null
    return { gap, detail: { jdEvidence: raw.jdEvidence, rewriteExamples, improvementAdvice } }
  })
}

function gapMarkdown(match: Pick<MatchPreviewResult, 'gaps' | 'gapDetails'>): string {
  const items = matchGapItems(match)
  if (!items.length) return '- (없음)'
  return items.map(({ gap, detail }) => {
    const lines = [`- ${gap}`]
    if (!detail) return lines.join('\n')
    lines.push(`  - JD 근거: ${detail.jdEvidence}`)
    if (detail.rewriteExamples.length) {
      detail.rewriteExamples.forEach((example) => lines.push(`  - 이력서 수정 예시: ${example}`))
    } else {
      lines.push(`  - ${NO_RESUME_EVIDENCE_LABEL}: ${detail.improvementAdvice ?? '실제 경험을 확인해 보강해 보세요.'}`)
    }
    return lines.join('\n')
  }).join('\n')
}

export function buildResultMarkdown(
  match: MatchPreviewResult | undefined,
  sentence: SentencePreviewResult | undefined,
  ats: AtsPreviewResult | undefined,
  submittedOptions: Record<AnalysisOptionKey, boolean>,
): string {
  const list = (items: string[]) => (items.length ? items.map((item) => `- ${item}`).join('\n') : '- (없음)')
  const sections = ['# JDSnack 분석 결과', '']
  if (submittedOptions.jdMatch && match) sections.push(`## JD 적합도 점수: ${match.matchingScore}점`, '', '### 요약', match.summary, '', '### 강점', list(match.strengths), '', '### Gap', gapMarkdown(match), '', '### 제안', list(match.suggestions), '')
  if (submittedOptions.keyword && match) sections.push('## 키워드 분석', '', '### 매칭 키워드', list(match.matchedKeywords), '', '### 부분 매칭', list(match.partialKeywords), '', '### 누락 키워드', list(match.missingKeywords), '')
  if (submittedOptions.sentence) {
    sections.push('## 문장 첨삭', '')
    if (!sentence?.edits.length) sections.push('- (없음)', '')
    else sentence.edits.forEach((edit, index) => sections.push(`### 첨삭 ${index + 1}`, `- 원문: ${edit.original}`, `- 개선문: ${edit.improved}`, `- 개선 사유: ${edit.reason}`, ''))
  }
  if (submittedOptions.ats && ats) {
    sections.push(
      `## ATS 점수·포맷 진단: ${ats.atsScore}점`,
      '',
      '### 요약',
      ats.summary,
      '',
      '### 포맷 점검',
      ...ats.formatChecks.map((check) => `- ${check.passed ? '통과' : '보완'}: ${check.label} — ${check.message}`),
      '',
      '### 매칭 키워드',
      list(ats.matchedKeywords),
      '',
      '### 누락 키워드',
      list(ats.missingKeywords),
      '',
      '### 제안',
      list(ats.suggestions),
      '',
    )
  }
  return sections.join('\n')
}

export function buildAnalysisHistoryMarkdown(history: AnalysisHistoryDetail): string {
  if (history.status !== 'SUCCEEDED') return ''
  const diagnosis = history.result?.diagnosis
  const match = history.result?.match
  if (!diagnosis && !match) return ''

  const list = (items: string[]) => (items.length ? items.map((item) => `- ${item}`).join('\n') : '- (없음)')
  const sections = ['# JDSnack 분석 결과', '', `- 이력 ID: ${history.id}`, `- 생성일: ${history.createdAt}`, '']
  if (diagnosis) {
    sections.push(
      `## 이력서 진단 점수: ${diagnosis.score}점`, '',
      '### 요약', diagnosis.summary, '',
      '### 강점', list(diagnosis.strengths), '',
      '### 개선 제안', list(diagnosis.improvements), '',
    )
  }
  if (match) {
    sections.push(
      `## JD 적합도 점수: ${match.matchingScore}점`, '',
      '### 요약', match.summary, '',
      '### 강점', list(match.strengths), '',
      '### Gap', gapMarkdown(match), '',
      '### 제안', list(match.suggestions), '',
      '### 매칭 키워드', list(match.matchedKeywords), '',
      '### 부분 매칭 키워드', list(match.partialKeywords), '',
      '### 누락 키워드', list(match.missingKeywords), '',
    )
  }
  return sections.join('\n')
}

export function analysisHistoryExportFileName(history: AnalysisHistoryDetail): string {
  const createdAt = new Date(history.createdAt)
  const dateStamp = Number.isNaN(createdAt.getTime())
    ? todayStamp()
    : `${createdAt.getFullYear()}${String(createdAt.getMonth() + 1).padStart(2, '0')}${String(createdAt.getDate()).padStart(2, '0')}`
  return `jdsnack-분석결과-${history.id}-${dateStamp}.md`
}

export function todayStamp(): string {
  const date = new Date()
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`
}

export function inferResumeMode(file: File): ResumeInputMode | null {
  const name = file.name.toLowerCase()
  if (name.endsWith('.pdf')) return 'pdf'
  if (name.endsWith('.docx')) return 'docx'
  return null
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

type AnalysisInput = { resumeFile: File | null; resumeText?: string; jdText: string; selectedOptionCount: number }

export function getAnalysisReadiness({ resumeFile, resumeText = '', jdText, selectedOptionCount }: AnalysisInput) {
  let resumeError: string | null = null
  if (!resumeFile && !resumeText.trim()) resumeError = RESUME_REQUIRED_MESSAGE
  else if (resumeFile && !inferResumeMode(resumeFile)) resumeError = UNSUPPORTED_RESUME_FILE_MESSAGE
  else if (!resumeFile && resumeText.trim().length < 50) resumeError = '이력서 내용이 너무 짧습니다. 최소 50자 이상 입력해주세요.'
  else if (!resumeFile && resumeText.trim().length > 10_000) resumeError = '이력서 내용이 너무 깁니다. 10,000자 이내로 입력해주세요.'
  return {
    resume: resumeError,
    jd: validateJdText(jdText) || null,
    options: selectedOptionCount === 0 ? ANALYSIS_OPTION_REQUIRED_MESSAGE : null,
  }
}

export function getPrevalidationReasons(input: AnalysisInput): string[] {
  return Object.values(getAnalysisReadiness(input)).filter((reason): reason is string => reason !== null)
}

export type AnalysisInputStep = 1 | 2 | 3
export type AnalysisFlowStep = AnalysisInputStep | 4
export type AnalysisReadiness = ReturnType<typeof getAnalysisReadiness>

export const ANALYSIS_FLOW_STEPS: { step: AnalysisFlowStep; label: string }[] = [
  { step: 1, label: '채용 공고 입력' },
  { step: 2, label: '이력서 입력' },
  { step: 3, label: '분석 항목·최종 확인' },
  { step: 4, label: '분석 진행·결과' },
]

/** 해당 입력 단계를 통과하지 못하게 하는 첫 검증 오류. 없으면 null. */
export function getStepError(step: AnalysisInputStep, readiness: AnalysisReadiness): string | null {
  if (step === 1) return readiness.jd
  if (step === 2) return readiness.resume
  return readiness.options
}

/** 분석 시작 전 검증에 실패한 가장 앞 단계. 모두 통과하면 null. */
export function getFirstInvalidStep(readiness: AnalysisReadiness): AnalysisInputStep | null {
  for (const step of [1, 2, 3] as const) {
    if (getStepError(step, readiness)) return step
  }
  return null
}
