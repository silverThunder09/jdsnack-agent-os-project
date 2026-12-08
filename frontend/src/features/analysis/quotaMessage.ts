import type { ApiContractError } from '../../services/api'

/** 일일 AI 한도 초과(429) 응답의 남은 횟수와 다음 이용 가능 시각을 안내 문구로 만든다. */
export function quotaExceededMessage(error: ApiContractError): string {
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
