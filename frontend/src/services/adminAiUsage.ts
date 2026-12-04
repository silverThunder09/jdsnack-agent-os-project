import type { ApiResponse } from '../types/diagnosis'
import type { AiCallFilter, AiCallPage, AiUsageDaily, AiUsageSummary } from '../types/adminAiUsage'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''
const BASE_PATH = '/api/admin/ai-usage'
export const ADMIN_PAGE_SIZE = 50

export type AdminApiErrorCode = 'AUTHENTICATION_REQUIRED' | 'ADMIN_FORBIDDEN' | 'INVALID_ADMIN_QUERY' | 'NETWORK' | 'UNKNOWN'

export class AdminApiError extends Error {
  readonly code: AdminApiErrorCode

  constructor(code: AdminApiErrorCode, message: string) {
    super(message)
    this.name = 'AdminApiError'
    this.code = code
  }
}

async function getJson<T>(path: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') query.set(key, String(value))
  }
  const url = `${API_BASE_URL}${BASE_PATH}${path}${query.toString() ? `?${query.toString()}` : ''}`

  let response: Response
  try {
    response = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' } })
  } catch {
    throw new AdminApiError('NETWORK', '네트워크 연결을 확인해주세요.')
  }

  let payload: ApiResponse<T> | null
  try {
    payload = (await response.json()) as ApiResponse<T>
  } catch {
    payload = null
  }
  if (response.ok && payload?.success && payload.data !== undefined && payload.data !== null) {
    return payload.data
  }

  const code = payload?.error?.code
  const known: AdminApiErrorCode[] = ['AUTHENTICATION_REQUIRED', 'ADMIN_FORBIDDEN', 'INVALID_ADMIN_QUERY']
  const adminCode = known.find((candidate) => candidate === code)
    ?? (response.status === 403 ? 'ADMIN_FORBIDDEN' : response.status === 401 ? 'AUTHENTICATION_REQUIRED' : 'UNKNOWN')
  throw new AdminApiError(adminCode, payload?.error?.message ?? '관리자 데이터를 불러오지 못했습니다.')
}

export function fetchAiUsageSummary(): Promise<AiUsageSummary> {
  return getJson<AiUsageSummary>('/summary')
}

export function fetchAiUsageDaily(): Promise<AiUsageDaily[]> {
  return getJson<AiUsageDaily[]>('/daily')
}

export function fetchAiCalls(filter: AiCallFilter = {}): Promise<AiCallPage> {
  return getJson<AiCallPage>('/calls', {
    feature: filter.feature,
    status: filter.status,
    page: filter.page ?? 0,
    size: ADMIN_PAGE_SIZE,
  })
}
