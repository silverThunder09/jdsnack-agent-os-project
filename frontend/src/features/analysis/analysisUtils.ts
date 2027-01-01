import type { JdInputType, JdSourceSite, MatchPreviewResult, ResumeInputMode, SentencePreviewResult } from '../../types/diagnosis'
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

/** 밖으로 내보내는 결과물에 붙이는 생성형 AI 표시. */
export const AI_RESULT_NOTICE = '생성형 AI(Google Gemini)가 만든 내용이 들어 있습니다.'

export function buildResultMarkdown(
  match: MatchPreviewResult | undefined,
  sentence: (SentencePreviewResult & { unfilledCount?: number }) | undefined,
): string {
  const sections = ['# JDSnack 분석 결과', '', `> ${AI_RESULT_NOTICE}`, '']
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
    if (!sentence.edits.length && !sentence.unfilledCount) sections.push('첨삭할 문장이 없습니다.', '')
    sentence.edits.forEach((edit, index) => sections.push(
      `### 첨삭 ${index + 1}`, `- 원문: ${edit.original}`, `- 개선문: ${edit.improved}`, `- 개선 사유: ${edit.reason}`, '',
    ))
    if (sentence.unfilledCount) sections.push(`빈칸을 채우지 않은 문장 ${sentence.unfilledCount}개는 뺐습니다.`, '')
  }
  return sections.join('\n')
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

/** 1은 공고, 2는 이력서와 분석 시작. */
export type AnalysisInputStep = 1 | 2
export type AnalysisReadiness = ReturnType<typeof getAnalysisReadiness>
