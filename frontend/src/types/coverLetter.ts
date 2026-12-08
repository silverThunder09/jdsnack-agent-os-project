export type CoverLetterStatus = 'READY' | 'INSUFFICIENT_EVIDENCE' | 'LIMIT_TOO_SHORT'

export interface CoverLetterQuestionInput {
  text: string
  maxLength: number
}

export interface CoverLetterRequest {
  resumeText: string
  questions: CoverLetterQuestionInput[]
}

export interface CoverLetterAnswer {
  question: string
  maxLength: number
  experiences: string[]
  outline: string[]
  draft: string
  status: CoverLetterStatus
}

export interface CoverLetterResult {
  answers: CoverLetterAnswer[]
}
