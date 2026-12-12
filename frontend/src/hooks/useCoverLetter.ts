import { useState } from 'react'
import { ApiContractError, NetworkError, generateCoverLetter } from '../services/api'
import { quotaExceededMessage } from '../features/analysis/quotaMessage'
import type { CoverLetterAnswer, CoverLetterRequest } from '../types/coverLetter'

const DEFAULT_ERROR_MESSAGE = '자기소개서 초안을 만들지 못했습니다. 잠시 후 다시 시도해주세요.'

/** 자기소개서 초안 요청 상태. 입력과 응답은 화면 메모리에만 둔다. */
export function useCoverLetter() {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [answers, setAnswers] = useState<CoverLetterAnswer[] | null>(null)
  const [error, setError] = useState('')

  const submit = async (request: CoverLetterRequest) => {
    setIsSubmitting(true)
    setError('')
    setAnswers(null)
    try {
      const result = await generateCoverLetter(request)
      setAnswers(result.answers)
    } catch (caught) {
      if (caught instanceof ApiContractError) {
        setError(caught.code === 'AI_QUOTA_EXCEEDED' ? quotaExceededMessage(caught, 'analysis') : caught.message)
      } else if (caught instanceof NetworkError) {
        setError(caught.message)
      } else {
        setError(DEFAULT_ERROR_MESSAGE)
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  return { answers, error, isSubmitting, submit }
}
