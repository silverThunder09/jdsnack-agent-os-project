import type {
  ApiErrorCode,
  AnalysisInput,
  AnalysisResult,
  AnalysisHistoryDetail,
  AnalysisHistorySummary,
  ApiError,
  ApiResponse,
  AtsPreviewOutcome,
  AtsPreviewResult,
  DiagnoseOutcome,
  DiagnoseRequest,
  DiagnosisResult,
  InterviewFeedback,
  InterviewFeedbackRequest,
  InterviewPreviewOutcome,
  InterviewPreviewRequest,
  InterviewPreviewResult,
  JdFetchOutcome,
  JdFetchResult,
  ResumeFileCheckResult,
  MatchPreviewOutcome,
  MatchPreviewRequest,
  MatchPreviewResult,
  SentencePreviewOutcome,
  SentencePreviewResult,
} from '../types/diagnosis'
import type { CoverLetterRequest, CoverLetterResult } from '../types/coverLetter'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''
const NETWORK_ERROR_MESSAGE = '네트워크 연결을 확인해주세요.'
const DEFAULT_SERVER_ERROR_MESSAGE = '서버 오류가 발생했습니다. 잠시 후 다시 시도해주세요.'

export class NetworkError extends Error {
  constructor(message = NETWORK_ERROR_MESSAGE) {
    super(message)
    this.name = 'NetworkError'
  }
}

export class ApiContractError extends Error {
  readonly code: ApiError['code']
  readonly metadata: ApiError['metadata']

  constructor(error: ApiError) {
    super(error.message)
    this.name = 'ApiContractError'
    this.code = error.code
    this.metadata = error.metadata
  }
}

const KNOWN_ERROR_CODES: ApiErrorCode[] = [
  'AUTHENTICATION_REQUIRED',
  'EMPTY_RESUME',
  'TEXT_TOO_SHORT',
  'TEXT_TOO_LONG',
  'EMPTY_JD',
  'JD_TEXT_TOO_SHORT',
  'JD_TEXT_TOO_LONG',
  'INVALID_JD_URL',
  'JD_FETCH_EMPTY_CONTENT',
  'JD_FETCH_UNSUPPORTED_SOURCE',
  'JD_FETCH_FAILED',
  'UNSUPPORTED_FILE_TYPE',
  'FILE_TEXT_EXTRACTION_FAILED',
  'GEMINI_API_KEY_MISSING',
  'GEMINI_API_REQUEST_FAILED',
  'GEMINI_API_RESPONSE_INVALID',
  'AI_QUOTA_EXCEEDED',
  'FIXTURE_NOT_FOUND',
  'AI_ANALYSIS_NOT_ENABLED',
  'JD_MATCH_PREVIEW_NOT_ENABLED',
  'MOCK_INTERVIEW_NOT_ENABLED',
  'INTERVIEW_QUESTION_GENERATION_FAILED',
  'COVER_LETTER_NOT_ENABLED',
  'INVALID_COVER_LETTER_INPUT',
  'INVALID_ANALYSIS_INPUT',
  'ANALYSIS_HISTORY_NOT_FOUND',
  'INTERNAL_ERROR',
]

export async function analyzeResume(input: AnalysisInput, file: File | null): Promise<AnalysisResult> {
  let body: BodyInit = JSON.stringify(input)
  let headers: HeadersInit | undefined = { 'Content-Type': 'application/json' }
  if (file) {
    const form = new FormData()
    form.append('resumeFile', file)
    form.append('input', new Blob([body], { type: 'application/json' }))
    body = form
    headers = undefined
  }

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/analysis`, { method: 'POST', credentials: 'include', headers, body })
  } catch {
    throw new NetworkError()
  }
  const payload = await parseJson<AnalysisResult>(response)
  if (response.ok && payload?.success && payload.data) return payload.data
  throw payload?.error ? new ApiContractError(payload.error) : new Error(DEFAULT_SERVER_ERROR_MESSAGE)
}

/** 현재 분석 결과의 이력서 본문으로 자기소개서 문항별 경험 후보·개요·초안을 받는다. */
export async function generateCoverLetter(request: CoverLetterRequest): Promise<CoverLetterResult> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/analysis/cover-letter`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(request),
    })
  } catch {
    throw new NetworkError()
  }
  const payload = await parseJson<CoverLetterResult>(response)
  if (response.ok && payload?.success && payload.data) {
    const answers = Array.isArray(payload.data.answers) ? payload.data.answers : []
    return {
      answers: answers.map((answer) => ({
        ...answer,
        experiences: Array.isArray(answer.experiences) ? answer.experiences : [],
        outline: Array.isArray(answer.outline) ? answer.outline : [],
        draft: typeof answer.draft === 'string' ? answer.draft : '',
      })),
    }
  }
  throw payload?.error ? new ApiContractError(payload.error) : new Error(DEFAULT_SERVER_ERROR_MESSAGE)
}

export async function checkResumeFile(file: File, signal: AbortSignal): Promise<ResumeFileCheckResult> {
  const body = new FormData()
  body.append('resumeFile', file)

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/analysis/resume-file-check`, {
      method: 'POST', credentials: 'include', body, signal,
    })
  } catch {
    throw new NetworkError()
  }
  const payload = await parseJson<ResumeFileCheckResult>(response)
  const status = payload?.data?.status
  if (response.ok && payload?.success && payload.data && (status === 'READY' || status === 'LOW_EXTRACTABLE_TEXT')) {
    return payload.data
  }
  throw payload?.error ? new ApiContractError(payload.error) : new Error(DEFAULT_SERVER_ERROR_MESSAGE)
}

async function parseJson<T>(response: Response): Promise<ApiResponse<T> | null> {
  try {
    return (await response.json()) as ApiResponse<T>
  } catch {
    return null
  }
}

function normalizeOutcome(
  payload: ApiResponse<DiagnosisResult> | null,
): DiagnoseOutcome | null {
  if (payload?.success && payload.data) {
    return {
      kind: 'success',
      result: payload.data,
    }
  }

  if (!payload?.error || !KNOWN_ERROR_CODES.includes(payload.error.code)) {
    return null
  }

  if (payload.error.code === 'AI_ANALYSIS_NOT_ENABLED') {
    return {
      kind: 'not-enabled',
      code: payload.error.code,
      message: payload.error.message,
    }
  }

  if (
    payload.error.code === 'EMPTY_RESUME' ||
    payload.error.code === 'TEXT_TOO_SHORT' ||
    payload.error.code === 'TEXT_TOO_LONG'
  ) {
    return {
      kind: 'validation-error',
      code: payload.error.code,
      message: payload.error.message,
    }
  }

  return {
    kind: 'error',
    code: payload.error.code,
    message: payload.error.message,
  }
}

export async function diagnoseResume(
  request: DiagnoseRequest,
): Promise<DiagnoseOutcome> {
  let response: Response

  try {
    response = await fetch(`${API_BASE_URL}/api/diagnose`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(request),
    })
  } catch {
    throw new NetworkError()
  }

  const payload = await parseJson<DiagnosisResult>(response)
  const outcome = normalizeOutcome(payload)

  if (outcome) {
    return outcome
  }

  throw new Error(payload?.error?.message ?? DEFAULT_SERVER_ERROR_MESSAGE)
}

export async function diagnoseResumeFile(file: File): Promise<DiagnoseOutcome> {
  const formData = new FormData()
  formData.append('resumeFile', file)

  let response: Response

  try {
    response = await fetch(`${API_BASE_URL}/api/diagnose/file`, {
      method: 'POST',
      credentials: 'include',
      body: formData,
    })
  } catch {
    throw new NetworkError()
  }

  const payload = await parseJson<DiagnosisResult>(response)
  const outcome = normalizeOutcome(payload)

  if (outcome) {
    return outcome
  }

  throw new Error(payload?.error?.message ?? DEFAULT_SERVER_ERROR_MESSAGE)
}

export async function previewMatch(
  request: MatchPreviewRequest,
): Promise<MatchPreviewOutcome> {
  let response: Response

  try {
    response = await fetch(`${API_BASE_URL}/api/match/preview`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(request),
    })
  } catch {
    throw new NetworkError()
  }

  const payload = await parseJson<MatchPreviewResult>(response)

  if (payload?.success && payload.data) {
    return {
      kind: 'success',
      result: {
        ...payload.data,
        matchedKeywords: Array.isArray(payload.data.matchedKeywords)
          ? payload.data.matchedKeywords
          : [],
        partialKeywords: Array.isArray(payload.data.partialKeywords)
          ? payload.data.partialKeywords
          : [],
        missingKeywords: Array.isArray(payload.data.missingKeywords)
          ? payload.data.missingKeywords
          : [],
      },
    }
  }

  if (!payload?.error || !KNOWN_ERROR_CODES.includes(payload.error.code)) {
    throw new Error(payload?.error?.message ?? DEFAULT_SERVER_ERROR_MESSAGE)
  }

  if (
    payload.error.code === 'EMPTY_JD' ||
    payload.error.code === 'JD_TEXT_TOO_SHORT' ||
    payload.error.code === 'JD_TEXT_TOO_LONG' ||
    payload.error.code === 'INVALID_JD_URL'
  ) {
    return {
      kind: 'validation-error',
      code: payload.error.code,
      message: payload.error.message,
    }
  }

  return {
    kind: 'error',
    code: payload.error.code,
    message: payload.error.message,
  }
}

export async function previewAts(
  request: MatchPreviewRequest,
): Promise<AtsPreviewOutcome> {
  let response: Response

  try {
    response = await fetch(`${API_BASE_URL}/api/ats/preview`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(request),
    })
  } catch {
    throw new NetworkError()
  }

  const payload = await parseJson<AtsPreviewResult>(response)
  if (payload?.success && payload.data) {
    return {
      kind: 'success',
      result: {
        ...payload.data,
        strengths: Array.isArray(payload.data.strengths) ? payload.data.strengths : [],
        risks: Array.isArray(payload.data.risks) ? payload.data.risks : [],
        suggestions: Array.isArray(payload.data.suggestions) ? payload.data.suggestions : [],
        matchedKeywords: Array.isArray(payload.data.matchedKeywords) ? payload.data.matchedKeywords : [],
        missingKeywords: Array.isArray(payload.data.missingKeywords) ? payload.data.missingKeywords : [],
        formatChecks: Array.isArray(payload.data.formatChecks) ? payload.data.formatChecks : [],
      },
    }
  }

  if (!payload?.error || !KNOWN_ERROR_CODES.includes(payload.error.code)) {
    throw new Error(payload?.error?.message ?? DEFAULT_SERVER_ERROR_MESSAGE)
  }

  if (
    payload.error.code === 'EMPTY_RESUME' ||
    payload.error.code === 'TEXT_TOO_SHORT' ||
    payload.error.code === 'TEXT_TOO_LONG' ||
    payload.error.code === 'EMPTY_JD' ||
    payload.error.code === 'JD_TEXT_TOO_SHORT' ||
    payload.error.code === 'JD_TEXT_TOO_LONG' ||
    payload.error.code === 'INVALID_JD_URL'
  ) {
    return {
      kind: 'validation-error',
      code: payload.error.code,
      message: payload.error.message,
    }
  }

  return {
    kind: 'error',
    code: payload.error.code,
    message: payload.error.message,
  }
}

export async function previewSentence(
  request: MatchPreviewRequest,
): Promise<SentencePreviewOutcome> {
  let response: Response

  try {
    response = await fetch(`${API_BASE_URL}/api/sentence/preview`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(request),
    })
  } catch {
    throw new NetworkError()
  }

  const payload = await parseJson<SentencePreviewResult>(response)
  if (payload?.success && payload.data) {
    return {
      kind: 'success',
      result: {
        ...payload.data,
        edits: Array.isArray(payload.data.edits) ? payload.data.edits : [],
      },
    }
  }

  if (!payload?.error || !KNOWN_ERROR_CODES.includes(payload.error.code)) {
    throw new Error(payload?.error?.message ?? DEFAULT_SERVER_ERROR_MESSAGE)
  }

  if (
    payload.error.code === 'EMPTY_RESUME' ||
    payload.error.code === 'TEXT_TOO_SHORT' ||
    payload.error.code === 'TEXT_TOO_LONG' ||
    payload.error.code === 'EMPTY_JD' ||
    payload.error.code === 'JD_TEXT_TOO_SHORT' ||
    payload.error.code === 'JD_TEXT_TOO_LONG' ||
    payload.error.code === 'INVALID_JD_URL'
  ) {
    return {
      kind: 'validation-error',
      code: payload.error.code,
      message: payload.error.message,
    }
  }

  return {
    kind: 'error',
    code: payload.error.code,
    message: payload.error.message,
  }
}

export async function fetchJdFromUrl(jdUrl: string): Promise<JdFetchOutcome> {
  let response: Response

  try {
    response = await fetch(`${API_BASE_URL}/api/jd/fetch`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ jdUrl }),
    })
  } catch {
    throw new NetworkError()
  }

  const payload = await parseJson<JdFetchResult>(response)

  if (payload?.error?.code === 'AI_QUOTA_EXCEEDED') throw new ApiContractError(payload.error)

  if (payload?.success && payload.data) {
    return {
      kind: 'success',
      result: payload.data,
    }
  }

  if (!payload?.error || !KNOWN_ERROR_CODES.includes(payload.error.code)) {
    throw new Error(payload?.error?.message ?? DEFAULT_SERVER_ERROR_MESSAGE)
  }

  if (payload.error.code === 'INVALID_JD_URL') {
    return {
      kind: 'validation-error',
      code: payload.error.code,
      message: payload.error.message,
    }
  }

  return {
    kind: 'error',
    code: payload.error.code,
    message: payload.error.message,
  }
}

export async function previewInterview(
  request: InterviewPreviewRequest,
): Promise<InterviewPreviewOutcome> {
  let response: Response

  try {
    response = await fetch(`${API_BASE_URL}/api/interview/preview`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(request),
    })
  } catch {
    throw new NetworkError()
  }

  const payload = await parseJson<InterviewPreviewResult>(response)

  if (payload?.error?.code === 'AI_QUOTA_EXCEEDED') throw new ApiContractError(payload.error)

  if (payload?.success && payload.data) {
    return {
      kind: 'success',
      result: payload.data,
    }
  }

  if (!payload?.error || !KNOWN_ERROR_CODES.includes(payload.error.code)) {
    throw new Error(payload?.error?.message ?? DEFAULT_SERVER_ERROR_MESSAGE)
  }

  if (
    payload.error.code === 'EMPTY_RESUME' ||
    payload.error.code === 'TEXT_TOO_SHORT' ||
    payload.error.code === 'TEXT_TOO_LONG'
  ) {
    return {
      kind: 'validation-error',
      code: payload.error.code,
      message: payload.error.message,
    }
  }

  if (payload.error.code === 'MOCK_INTERVIEW_NOT_ENABLED') {
    return {
      kind: 'not-enabled',
      code: payload.error.code,
      message: payload.error.message,
    }
  }

  return {
    kind: 'error',
    code: payload.error.code,
    message: payload.error.message,
  }
}

export async function requestInterviewFeedback(request: InterviewFeedbackRequest): Promise<InterviewFeedback> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/api/interview/feedback`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(request),
    })
  } catch {
    throw new NetworkError()
  }

  const payload = await parseJson<InterviewFeedback>(response)
  if (response.ok && payload?.success && payload.data) return payload.data
  throw payload?.error ? new ApiContractError(payload.error) : new Error(DEFAULT_SERVER_ERROR_MESSAGE)
}

export async function listAnalysisHistories(): Promise<AnalysisHistorySummary[]> {
  let response: Response

  try {
    response = await fetch(`${API_BASE_URL}/api/analysis-histories`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    })
  } catch {
    throw new NetworkError()
  }

  const payload = await parseJson<AnalysisHistorySummary[]>(response)
  if (payload?.success && payload.data) {
    return payload.data
  }

  throw new Error(payload?.error?.message ?? DEFAULT_SERVER_ERROR_MESSAGE)
}

export async function getAnalysisHistory(historyId: string): Promise<AnalysisHistoryDetail> {
  let response: Response

  try {
    response = await fetch(`${API_BASE_URL}/api/analysis-histories/${historyId}`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
    })
  } catch {
    throw new NetworkError()
  }

  const payload = await parseJson<AnalysisHistoryDetail>(response)
  if (payload?.success && payload.data) {
    return payload.data
  }

  throw new Error(payload?.error?.message ?? DEFAULT_SERVER_ERROR_MESSAGE)
}

export async function deleteAnalysisHistory(historyId: string): Promise<void> {
  let response: Response

  try {
    response = await fetch(`${API_BASE_URL}/api/analysis-histories/${historyId}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    })
  } catch {
    throw new NetworkError()
  }

  if (response.ok) {
    return
  }

  const payload = await parseJson<unknown>(response)
  throw new Error(payload?.error?.message ?? DEFAULT_SERVER_ERROR_MESSAGE)
}
