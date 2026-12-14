import type { AnalysisHistoryDetail, JdInputType, JdSourceSite, MatchPreviewResult, ResumeInputMode, SentencePreviewResult } from '../../types/diagnosis'
import { validateJdText } from '../../hooks/useJdFetch'
import { jdSectionContent } from './jdSectionContent'

export type JdTab = 'link' | 'paste'
export type ResumeInputTab = 'text' | 'file'

export const JD_MAX_LENGTH = 10_000
const RESUME_REQUIRED_MESSAGE = '이력서 파일을 올리거나 내용을 입력해 주세요.'
const UNSUPPORTED_RESUME_FILE_MESSAGE = '지원하지 않는 파일 형식입니다. PDF 또는 DOCX 파일을 올려 주세요.'

export const jdSourceNames = new Map([
  ['saramin', '사람인'],
  ['jobkorea', '잡코리아'],
  ['wanted', '원티드'],
])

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
    const recIds = parsed.searchParams.getAll('rec_idx')
    const mobileSaramin = host === 'm.saramin.co.kr' && parsed.pathname === '/job-search/view'
      && recIds.length === 1 && /^0*[1-9][0-9]*$/.test(recIds[0])
    if (host === 'saramin.co.kr' || host === 'www.saramin.co.kr' || mobileSaramin) {
      return { inputType: 'SARAMIN_URL', sourceSite: 'saramin' }
    }
    const mobileJobKorea = host === 'm.jobkorea.co.kr' && /^\/Recruit\/GI_Read\/0*[1-9][0-9]*\/?$/i.test(parsed.pathname)
    if (host === 'jobkorea.co.kr' || host === 'www.jobkorea.co.kr' || mobileJobKorea) {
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

function markdownList(items: string[] | null | undefined): string {
  return items?.length ? items.map((item) => `- ${item}`).join('\n') : '- (없음)'
}

function markdownInline(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/[\\`*_[\]<>~]/g, '\\$&')
}

function jdSectionsMarkdown(match: MatchPreviewResult): string[] {
  const { experienceText, lists, techGroups, conditions } = jdSectionContent(match)
  return [
    ...(match.headline ? [markdownInline(match.headline), ''] : []),
    ...(experienceText ? [markdownInline(experienceText), ''] : []),
    ...lists.flatMap(({ label, items }) => [
      `### ${label}`,
      ...items.flatMap(({ text, verdict, evidence, advice }) => [
        verdict ? `- ${markdownInline(text)} (${verdict})` : `- ${text}`,
        ...(evidence ?? []).map((quote) => `  > ${markdownInline(quote)}`),
        ...(advice ? [`  - ${markdownInline(advice)}`] : []),
      ]), '',
    ]),
    ...(techGroups.length ? [
      '### 기술 스택', '',
      ...techGroups.flatMap(({ label, items }) => [
        `#### ${label}`, ...items.map((item) => `- ${markdownInline(item)}`), '',
      ]),
    ] : []),
    ...(conditions.length ? ['### 기본 조건', ...conditions.map(({ label, value }) => `- ${label}: ${value}`), ''] : []),
  ]
}

export function buildResultMarkdown(
  match: MatchPreviewResult | undefined,
  sentence: SentencePreviewResult | undefined,
): string {
  const sections = ['# JDSnack 분석 결과', '']
  if (match) {
    sections.push(
      `## JD 적합도 점수: ${match.matchingScore}점`, '',
      '### 요약', match.summary, '',
      ...jdSectionsMarkdown(match),
      '### 강점', markdownList(match.strengths), '',
      '### Gap', markdownList(match.gaps), '',
      '### 제안', markdownList(match.suggestions), '',
      '### 누락 키워드', match.missingKeywords?.length
        ? markdownList(match.missingKeywords)
        : '누락 키워드가 없습니다.', '',
    )
  }
  if (sentence) {
    sections.push('## 문장 첨삭', '')
    if (!sentence.edits.length) sections.push('첨삭할 문장이 없습니다.', '')
    sentence.edits.forEach((edit, index) => sections.push(
      `### 첨삭 ${index + 1}`, `- 원문: ${edit.original}`, `- 개선문: ${edit.improved}`, `- 개선 사유: ${edit.reason}`, '',
    ))
  }
  return sections.join('\n')
}

export function buildAnalysisHistoryMarkdown(history: AnalysisHistoryDetail): string {
  if (history.status !== 'SUCCEEDED') return ''
  const diagnosis = history.result?.diagnosis
  const match = history.result?.match
  if (!diagnosis && !match) return ''

  const sections = ['# JDSnack 분석 결과', '', `- 이력 ID: ${history.id}`, `- 생성일: ${history.createdAt}`, '']
  if (diagnosis) {
    sections.push(
      `## 이력서 진단 점수: ${diagnosis.score}점`, '',
      '### 요약', diagnosis.summary, '',
      '### 강점', markdownList(diagnosis.strengths), '',
      '### 개선 제안', markdownList(diagnosis.improvements), '',
    )
  }
  if (match) {
    sections.push(
      `## JD 적합도 점수: ${match.matchingScore}점`, '',
      '### 요약', match.summary, '',
      ...jdSectionsMarkdown(match),
      '### 강점', markdownList(match.strengths), '',
      '### Gap', markdownList(match.gaps), '',
      '### 제안', markdownList(match.suggestions), '',
      '### 매칭 키워드', markdownList(match.matchedKeywords), '',
      '### 부분 매칭 키워드', markdownList(match.partialKeywords), '',
      '### 누락 키워드', markdownList(match.missingKeywords), '',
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

type AnalysisInput = { resumeFile: File | null; resumeText?: string; jdText: string }

export function getAnalysisReadiness({ resumeFile, resumeText = '', jdText }: AnalysisInput) {
  let resumeError: string | null = null
  if (!resumeFile && !resumeText.trim()) resumeError = RESUME_REQUIRED_MESSAGE
  else if (resumeFile && !inferResumeMode(resumeFile)) resumeError = UNSUPPORTED_RESUME_FILE_MESSAGE
  else if (!resumeFile && resumeText.trim().length < 50) resumeError = '이력서 내용이 너무 짧습니다. 최소 50자 이상 입력해주세요.'
  else if (!resumeFile && resumeText.trim().length > 10_000) resumeError = '이력서 내용이 너무 깁니다. 10,000자 이내로 입력해주세요.'
  return {
    resume: resumeError,
    jd: validateJdText(jdText) || null,
  }
}

export type AnalysisInputStep = 1 | 2 | 3
export type AnalysisReadiness = ReturnType<typeof getAnalysisReadiness>

export const ANALYSIS_FLOW_STEPS: { step: AnalysisInputStep; label: string }[] = [
  { step: 1, label: '공고' },
  { step: 2, label: '이력서' },
  { step: 3, label: '분석 옵션' },
]
