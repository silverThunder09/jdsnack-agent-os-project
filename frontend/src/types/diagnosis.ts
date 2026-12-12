export type AnalysisStatus = 'idle' | 'loading' | 'success' | 'not-enabled' | 'error'
export type ResumeInputMode = 'text' | 'pdf' | 'docx'

export type ApiErrorCode =
  | 'AUTHENTICATION_REQUIRED'
  | 'EMPTY_RESUME'
  | 'TEXT_TOO_SHORT'
  | 'TEXT_TOO_LONG'
  | 'EMPTY_JD'
  | 'JD_TEXT_TOO_SHORT'
  | 'JD_TEXT_TOO_LONG'
  | 'INVALID_JD_URL'
  | 'JD_FETCH_EMPTY_CONTENT'
  | 'JD_FETCH_UNSUPPORTED_SOURCE'
  | 'JD_FETCH_FAILED'
  | 'UNSUPPORTED_FILE_TYPE'
  | 'FILE_TEXT_EXTRACTION_FAILED'
  | 'GEMINI_API_KEY_MISSING'
  | 'GEMINI_API_REQUEST_FAILED'
  | 'GEMINI_API_RESPONSE_INVALID'
  | 'AI_QUOTA_EXCEEDED'
  | 'FIXTURE_NOT_FOUND'
  | 'AI_ANALYSIS_NOT_ENABLED'
  | 'JD_MATCH_PREVIEW_NOT_ENABLED'
  | 'MOCK_INTERVIEW_NOT_ENABLED'
  | 'INTERVIEW_QUESTION_GENERATION_FAILED'
  | 'INTERVIEW_FEEDBACK_NOT_ENABLED'
  | 'COVER_LETTER_NOT_ENABLED'
  | 'INVALID_COVER_LETTER_INPUT'
  | 'INVALID_ANALYSIS_INPUT'
  | 'ANALYSIS_HISTORY_NOT_FOUND'
  | 'ANALYSIS_NOT_COMPLETED'
  | 'INVALID_FEEDBACK_INPUT'
  | 'INTERNAL_ERROR'

export interface DiagnoseRequest {
  resumeText: string
}

export interface DiagnosisResult {
  score: number
  summary: string
  strengths: string[]
  improvements: string[]
  sourceText: string
}

export interface MatchPreviewRequest {
  resumeSource: {
    type: 'TEXT' | 'FILE'
    value: string
  }
  jdText: string
  jdUrl?: string
}

export interface JdSections {
  responsibilities: string
  qualifications: string
  preferredQualifications: string
  experience: string
}

export interface MatchPreviewResult {
  matchingScore: number
  summary: string
  strengths: string[]
  gaps: string[]
  suggestions: string[]
  matchedKeywords: string[]
  partialKeywords: string[]
  missingKeywords: string[]
  jdSections?: MatchJdSections
  headline?: string
  responsibilities?: MatchResponsibility[]
  preferred?: MatchPreferred[]
  requirements?: MatchRequirement[]
  experience?: MatchExperience
  techStack?: MatchTechStack
}

export interface MatchResponsibility {
  item: string
  verdict: 'DONE' | 'SIMILAR' | 'NO_EVIDENCE'
  evidence: string[]
  advice: string
}

export interface MatchPreferred {
  item: string
  verdict: 'MET' | 'PARTIAL' | 'NOT_MET'
  evidence: string[]
}

export interface MatchRequirement {
  item: string
  status: 'MET' | 'NOT_MET' | 'UNKNOWN'
  evidence: string[]
}

export interface MatchExperience {
  resumeMonths: number | null
  requiredMinYears: number | null
  requiredMaxYears: number | null
  status: 'WITHIN' | 'BELOW' | 'ABOVE' | 'UNKNOWN'
  warning: string | null
}

export interface MatchTechStack {
  matched: string[]
  similar: { jd: string; resume: string }[]
  missing: string[]
}

export interface MatchJdSections {
  responsibilities: string[]
  requirements: string[]
  preferred: string[]
  techStack: string[]
  basics: {
    employmentType: string | null
    experience: { text: string; minYears: number | null; maxYears: number | null } | null
    location: string | null
    deadline: string | null
  }
  source: 'HEADING' | 'AI' | 'MIXED'
}

export interface AtsFormatCheck {
  label: string
  passed: boolean
  message: string
}

export interface AtsPreviewResult {
  atsScore: number
  summary: string
  strengths: string[]
  risks: string[]
  suggestions: string[]
  matchedKeywords: string[]
  missingKeywords: string[]
  formatChecks: AtsFormatCheck[]
}

export interface SentenceEdit {
  original: string
  improved: string
  reason: string
  responsibility?: string
}

export interface SentencePreviewResult {
  edits: SentenceEdit[]
}

export interface InterviewPreviewRequest {
  resumeSource: {
    type: 'TEXT' | 'FILE'
    value: string
  }
  jobTitle?: string
  jdText?: string
  analysisContext?: InterviewAnalysisContext
}

export interface InterviewAnalysisContext {
  gaps: string[]
  missingKeywords: string[]
}

export type InterviewEvidenceType = 'GAP' | 'MISSING_KEYWORD' | 'RESUME'

export interface InterviewEvidence {
  type: InterviewEvidenceType
  text: string
}

export interface InterviewQuestion {
  question: string
  category: 'experience' | 'technical' | 'behavioral'
  keypoints: string
  evidence?: InterviewEvidence
}

export interface InterviewPreviewResult {
  questions: InterviewQuestion[]
  strategy: string
  summary: string
}

export interface InterviewFeedbackRequest {
  question: string
  answer: string
  resumeText: string
  jdText?: string
}

export interface InterviewFeedback {
  good: string
  add: string
  caution: string
}

export interface JdFetchResult {
  jdText: string
  sourceUrl: string
  title: string
  fetchMode: string
  sourceSite: string
  sections?: Partial<JdSections>
  sectionCounts?: {
    responsibilities: number
    requirements: number
    preferred: number
    techStack: number
  }
}

export type ResumeFileCheckResult =
  | { status: 'READY'; textLength?: number }
  | { status: 'LOW_EXTRACTABLE_TEXT' }

export type JdInputType = 'TEXT' | 'SARAMIN_URL' | 'JOBKOREA_URL' | 'WANTED_URL'
export type JdSourceSite = 'saramin' | 'jobkorea' | 'wanted'

export interface AnalysisHistorySummary {
  id: string
  status: 'RUNNING' | 'SUCCEEDED' | 'FAILED'
  createdAt: string
  jdLabel: string
  jdSourceUrl: string | null
  summary: string | null
}

export interface AnalysisHistoryDetail {
  id: string
  status: 'RUNNING' | 'SUCCEEDED' | 'FAILED'
  createdAt: string
  input: {
    resumeText: string
    jdInputType: JdInputType
    jdText: string
    sourceUrl: string | null
    sourceSite: string | null
    fetchMode: string | null
  }
  result: {
    diagnosis: DiagnosisResult | null
    match: MatchPreviewResult | null
  } | null
  failure: ApiError | null
  feedback: AnalysisHistoryFeedback | null
}

export type AnalysisFeedbackRating = 'LIKE' | 'DISLIKE'

export interface AnalysisHistoryFeedback {
  rating: AnalysisFeedbackRating
  comment: string | null
  updatedAt: string
}

export interface ApiError {
  code: ApiErrorCode
  message: string
  metadata?: {
    quotaType?: 'ANALYSIS' | 'INTERVIEW' | 'JD_OCR'
    retryAfter?: number
    limit?: number
    remaining?: number
    resetAt?: string
  }
}

export interface AnalysisRequestOutcome {
  ok: boolean
  message?: string
  code?: ApiErrorCode
}

export interface ApiResponse<T> {
  success: boolean
  data: T | null
  error?: ApiError | null
  timestamp: string
}

export type DiagnoseOutcome =
  | {
      kind: 'success'
      result: DiagnosisResult
    }
  | {
      kind: 'not-enabled' | 'validation-error' | 'error'
      code: ApiErrorCode
      message: string
    }

export type MatchPreviewOutcome =
  | {
      kind: 'success'
      result: MatchPreviewResult
    }
  | {
      kind: 'validation-error' | 'error'
      code: ApiErrorCode
      message: string
    }

export type AtsPreviewOutcome =
  | {
      kind: 'success'
      result: AtsPreviewResult
    }
  | {
      kind: 'validation-error' | 'error'
      code: ApiErrorCode
      message: string
    }

export type SentencePreviewOutcome =
  | {
      kind: 'success'
      result: SentencePreviewResult
    }
  | {
      kind: 'validation-error' | 'error'
      code: ApiErrorCode
      message: string
    }

export type InterviewPreviewOutcome =
  | {
      kind: 'success'
      result: InterviewPreviewResult
    }
  | {
      kind: 'validation-error' | 'not-enabled' | 'error'
      code: ApiErrorCode
      message: string
    }

export type JdFetchOutcome =
  | {
      kind: 'success'
      result: JdFetchResult
    }
  | {
      kind: 'validation-error' | 'error'
      code: ApiErrorCode
      message: string
    }

export interface ResultState {
  status: AnalysisStatus
  title: string
  message: string
  code?: ApiErrorCode
  diagnosis?: DiagnosisResult
  matchPreview?: MatchPreviewResult
  atsPreview?: AtsPreviewResult
  sentencePreview?: SentencePreviewResult
  interviewPreview?: InterviewPreviewResult
}

export interface AnalysisInput {
  resumeText?: string
  jdText: string
  jdUrl?: string
}

interface AnalysisTask<T> {
  result: T | null
  error: ApiError | null
}

export interface AnalysisResult {
  resumeText: string
  match: AnalysisTask<MatchPreviewResult>
  sentence: AnalysisTask<SentencePreviewResult>
}
