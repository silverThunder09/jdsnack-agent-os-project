import type { ApiContractError } from '../../services/api'

/** 일일 AI 한도 초과(429) 응답의 남은 횟수와 다음 이용 가능 시각을 안내 문구로 만든다. */
const quotaMessages = {
  analysis: '오늘 분석 한도를 모두 썼어요.',
  interview: '오늘 면접 한도를 모두 썼어요.',
  jdOcr: '오늘 공고 이미지 읽기 한도를 모두 썼어요.',
}

export function quotaExceededMessage(error: ApiContractError, scope: keyof typeof quotaMessages): string {
  const metadata = error.metadata
  const usageMessage = typeof metadata?.remaining === 'number' && typeof metadata.limit === 'number'
    ? ` 남은 횟수 ${metadata.remaining}/${metadata.limit}회.`
    : ''
  const resetDate = metadata?.resetAt ? new Date(metadata.resetAt) : null
  const resetMessage = resetDate && !Number.isNaN(resetDate.getTime())
    ? ` 다음 이용 가능 시각: ${new Intl.DateTimeFormat('ko-KR', {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Seoul',
    }).format(resetDate)} (한국 시간)`
    : ''
  return `${quotaMessages[scope]}${usageMessage}${resetMessage}`
}
