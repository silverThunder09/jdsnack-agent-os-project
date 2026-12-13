import { useRef, useState } from 'react'
import { quotaExceededMessage } from '../features/analysis/quotaMessage'
import { ApiContractError, fetchJdFromUrl, NetworkError, previewMatch } from '../services/api'
import type {
  ApiErrorCode,
  AnalysisRequestOutcome,
  JdFetchResult,
  MatchPreviewRequest,
  ResultState,
} from '../types/diagnosis'

const idleState: ResultState = {
  status: 'idle',
  title: 'JD 비교 미리보기 단계입니다',
  message:
    '이력서 다음 단계로 JD를 입력하면 키워드 기준 비교 미리보기를 먼저 확인할 수 있습니다.',
}

const loadingState: ResultState = {
  status: 'loading',
  title: 'JD 비교 미리보기를 생성하고 있습니다',
  message:
    'JD 본문과 링크 형식을 검증하고, 이력서와의 키워드 또는 AI 기준 비교 결과를 정리하고 있습니다.',
}

const textValidationMessages = {
  empty: 'JD 내용을 입력해주세요.',
  tooShort: 'JD 내용이 너무 짧습니다. 핵심 자격요건이 드러나도록 더 입력해주세요.',
  tooLong: 'JD 내용이 너무 깁니다. 핵심 본문만 정리해서 입력해주세요.',
}

const invalidUrlMessage = '올바른 JD 링크 형식을 입력해주세요.'

export type JdFetchStatus = 'idle' | 'fetching' | 'fetched' | 'fetch-error'

export interface JdFetchState {
  status: JdFetchStatus
  title: string
  message: string
  result?: JdFetchResult
}

const jdFetchIdleState: JdFetchState = {
  status: 'idle',
  title: 'JD 링크에서 본문을 불러올 수 있습니다',
  message:
    '채용공고 링크를 넣고 불러오기를 누르면 자동 수집을 먼저 시도합니다. 실패하면 아래 JD 본문 칸에 직접 붙여넣으면 됩니다.',
}

const jdFetchLoadingState: JdFetchState = {
  status: 'fetching',
  title: 'JD 링크에서 본문을 불러오고 있습니다',
  message:
    '사람인·잡코리아 정적 HTML을 먼저 확인하고, 이미지형 공고는 OCR fallback으로 인식합니다. 실패하면 직접 붙여넣기 안내로 이어집니다.',
}

function getJdFetchErrorMessage(code: ApiErrorCode, fallbackMessage: string): string {
  if (code === 'JD_FETCH_UNSUPPORTED_SOURCE') {
    return '이 링크에서는 JD 본문을 확실히 추출하지 못했습니다. JD 내용 칸에 핵심 본문을 직접 붙여넣어 주세요.'
  }

  if (code === 'JD_FETCH_EMPTY_CONTENT') {
    return '링크는 읽었지만 JD 본문이 충분하지 않았습니다. 주요 업무와 자격요건을 직접 붙여넣어 주세요.'
  }

  if (code === 'JD_FETCH_FAILED') {
    return 'JD 링크를 지금은 읽어오지 못했습니다. 잠시 후 다시 시도하거나 JD 본문을 직접 붙여넣어 주세요.'
  }

  if (code === 'INVALID_JD_URL') {
    return invalidUrlMessage
  }

  return fallbackMessage
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export function validateJdText(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) {
    return textValidationMessages.empty
  }

  if (trimmed.length < 50) {
    return textValidationMessages.tooShort
  }

  if (trimmed.length > 10_000) {
    return textValidationMessages.tooLong
  }

  return ''
}

export function validateJdUrl(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) {
    return ''
  }

  return isValidHttpUrl(trimmed) ? '' : invalidUrlMessage
}

export function useMatchPreview() {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isFetchingJd, setIsFetchingJd] = useState(false)
  const [jdTextError, setJdTextError] = useState('')
  const [jdUrlError, setJdUrlError] = useState('')
  const [result, setResult] = useState<ResultState>(idleState)
  const [jdFetchState, setJdFetchState] = useState<JdFetchState>(jdFetchIdleState)
  const jdFetchVersion = useRef(0)

  const clearErrors = () => {
    setJdTextError('')
    setJdUrlError('')
  }

  const resetResult = () => {
    setResult(idleState)
  }

  const resetJdFetchState = () => {
    jdFetchVersion.current += 1
    setIsFetchingJd(false)
    setJdFetchState(jdFetchIdleState)
  }

  const handleValidationError = (code: ApiErrorCode, message: string): AnalysisRequestOutcome => {
    if (
      code === 'EMPTY_JD' ||
      code === 'JD_TEXT_TOO_SHORT' ||
      code === 'JD_TEXT_TOO_LONG'
    ) {
      setJdTextError(message)
    }

    if (code === 'INVALID_JD_URL') {
      setJdUrlError(message)
    }

    setResult({
      status: 'error',
      title: 'JD 입력 확인이 필요합니다',
      message,
      code,
    })
    return { ok: false, message, code }
  }

  const submit = async (request: MatchPreviewRequest): Promise<AnalysisRequestOutcome> => {
    const nextTextError = validateJdText(request.jdText)
    const nextUrlError = validateJdUrl(request.jdUrl ?? '')

    clearErrors()

    if (nextTextError || nextUrlError) {
      setJdTextError(nextTextError)
      setJdUrlError(nextUrlError)
      setResult({
        status: 'error',
        title: 'JD 입력 확인이 필요합니다',
        message: nextTextError || nextUrlError,
      })
      return { ok: false, message: nextTextError || nextUrlError }
    }

    setIsSubmitting(true)
    setResult(loadingState)

    try {
      const outcome = await previewMatch(request)

      if (outcome.kind === 'success') {
        setResult({
          status: 'success',
          title: 'JD 비교 미리보기를 만들었습니다',
          message: outcome.result.summary,
          matchPreview: outcome.result,
        })
        return { ok: true }
      }

      if (outcome.kind === 'validation-error') {
        return handleValidationError(outcome.code, outcome.message)
      }

      if (outcome.kind === 'error') {
        const isGeminiError =
          outcome.code === 'GEMINI_API_KEY_MISSING' ||
          outcome.code === 'GEMINI_API_REQUEST_FAILED' ||
          outcome.code === 'GEMINI_API_RESPONSE_INVALID'

        setResult({
          status: 'error',
          title: isGeminiError
            ? 'JD AI 매칭을 완료하지 못했습니다'
            : 'JD 비교 요청을 완료하지 못했습니다',
          message: outcome.message,
          code: outcome.code,
        })
        return { ok: false, message: outcome.message, code: outcome.code }
      }

      setResult({
        status: 'error',
        title: 'JD 비교 요청을 완료하지 못했습니다',
        message: '예상하지 못한 응답 형식입니다.',
      })
      return { ok: false, message: '예상하지 못한 응답 형식입니다.' }
    } catch (error) {
      const message =
        error instanceof NetworkError
          ? error.message
          : '서버 오류가 발생했습니다. 잠시 후 다시 시도해주세요.'

      setResult({
        status: 'error',
        title: 'JD 비교 요청을 완료하지 못했습니다',
        message,
      })
      return { ok: false, message }
    } finally {
      setIsSubmitting(false)
    }
  }

  const fetchJd = async (
    jdUrl: string,
    handlers: {
      onFetched: (result: JdFetchResult) => void
      onBeforeChange?: () => void
    },
  ) => {
    const version = ++jdFetchVersion.current
    const nextUrlError = validateJdUrl(jdUrl)

    if (nextUrlError) {
      setIsFetchingJd(false)
      setJdUrlError(nextUrlError)
      setJdFetchState({
        status: 'fetch-error',
        title: 'JD 링크 형식을 확인해 주세요',
        message: nextUrlError,
      })
      return
    }

    clearErrors()
    handlers.onBeforeChange?.()
    setIsFetchingJd(true)
    setJdFetchState(jdFetchLoadingState)

    try {
      const outcome = await fetchJdFromUrl(jdUrl.trim())
      if (version !== jdFetchVersion.current) return

      if (outcome.kind === 'success') {
        handlers.onFetched(outcome.result)
        const fetchedWithOcr = outcome.result.fetchMode === 'image-ocr'
        setJdFetchState({
          status: 'fetched',
          result: outcome.result,
          title: 'JD 본문을 불러왔습니다',
          message: fetchedWithOcr
            ? '이미지형 채용 공고를 OCR로 인식해 본문을 채웠습니다. 인식 결과를 확인·수정한 뒤 비교를 진행해 주세요.'
            : '자동 수집된 본문을 비어 있는 JD 섹션에 채웠습니다. 필요하면 각 칸을 다듬은 뒤 비교를 진행해 주세요.',
        })
        return
      }

      const message = getJdFetchErrorMessage(outcome.code, outcome.message)
      if (outcome.code === 'INVALID_JD_URL') {
        setJdUrlError(message)
      }

      setJdFetchState({
        status: 'fetch-error',
        title: 'JD 링크에서 본문을 가져오지 못했습니다',
        message,
      })
    } catch (error) {
      if (version !== jdFetchVersion.current) return
      if (error instanceof ApiContractError && error.code === 'AI_QUOTA_EXCEEDED') {
        setJdFetchState({
          status: 'fetch-error',
          title: '공고 이미지 읽기 한도',
          message: `${quotaExceededMessage(error, 'jdOcr')} 공고 본문을 직접 붙여넣어 주세요.`,
        })
        return
      }
      const message =
        error instanceof NetworkError
          ? error.message
          : 'JD 링크를 읽는 중 서버 오류가 발생했습니다. 직접 붙여넣기로 이어서 진행해 주세요.'

      setJdFetchState({
        status: 'fetch-error',
        title: 'JD 링크에서 본문을 가져오지 못했습니다',
        message,
      })
    } finally {
      if (version === jdFetchVersion.current) setIsFetchingJd(false)
    }
  }

  return {
    clearErrors,
    fetchJd,
    isSubmitting,
    isFetchingJd,
    jdFetchState,
    jdTextError,
    jdUrlError,
    resetJdFetchState,
    resetResult,
    result,
    submit,
  }
}
