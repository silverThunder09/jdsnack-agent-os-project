import type { ApiContractError } from '../../services/api'

/** 일일 AI 한도 초과(429) 응답의 남은 횟수와 다음 이용 가능 시각을 안내 문구로 만든다. */
export function quotaExceededMessage(error: ApiContractError, scope?: 'analysis'): string {
  const metadata = error.metadata
  const isAnalysis = scope === 'analysis'
  const message = isAnalysis ? '오늘 분석 한도를 모두 썼어요.' : error.message
  const usageMessage = typeof metadata?.remaining === 'number' && typeof metadata.limit === 'number'
    ? ` 남은 횟수${isAnalysis ? '' : ':'} ${metadata.remaining}/${metadata.limit}회.`
    : ''
  const resetDate = metadata?.resetAt ? new Date(metadata.resetAt) : null
  const resetMessage = resetDate && !Number.isNaN(resetDate.getTime())
    ? ` 다음 이용 가능 시각: ${new Intl.DateTimeFormat('ko-KR', {
      dateStyle: 'medium', timeStyle: 'short', timeZone: isAnalysis ? 'Asia/Seoul' : undefined,
    }).format(resetDate)}${isAnalysis ? ' (한국 시간)' : ''}`
    : ''
  return `${message}${usageMessage}${resetMessage}`
}
