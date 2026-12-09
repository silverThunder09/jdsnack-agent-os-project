export type AiCallFeature = 'DIAGNOSIS' | 'MATCH' | 'SENTENCE' | 'INTERVIEW' | 'JD_OCR' | 'COVER_LETTER'
export type AiCallStatus = 'SUCCESS' | 'FAILURE'

export type AiUsageFeatureRow = {
  feature: AiCallFeature
  callCount: number
  costUsd: number
  totalTokens: number
  avgLatencyMs: number
}

export type AiUsageModelRow = {
  model: string
  callCount: number
  costUsd: number
}

export type AiUsageSummary = {
  from: string
  to: string
  todayCostUsd: number
  periodCostUsd: number
  krwPerUsd: number | null
  callCount: number
  failureCount: number
  failureRate: number
  uncostedCallCount: number
  byFeature: AiUsageFeatureRow[]
  byModel: AiUsageModelRow[]
}

export type AiUsageDaily = {
  date: string
  callCount: number
  failureCount: number
  costUsd: number
  totalTokens: number
}

export type AiCallItem = {
  callId: string
  createdAt: string
  feature: AiCallFeature
  model: string
  promptVersion: string | null
  promptTokens: number | null
  outputTokens: number | null
  thinkingTokens: number | null
  cachedTokens: number | null
  latencyMs: number
  status: AiCallStatus
  failureCode: string | null
  httpStatus: number | null
  costUsd: number | null
  userRef: string | null
}

export type AiCallPage = {
  items: AiCallItem[]
  page: number
  size: number
  totalCount: number
}

export type AiCallFilter = {
  feature?: AiCallFeature | ''
  status?: AiCallStatus | ''
  page?: number
}
