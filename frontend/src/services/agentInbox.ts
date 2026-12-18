import { ApiContractError, NetworkError } from './api'
import type { ApiErrorCode } from '../types/diagnosis'
import type {
  AgentInboxKeyCreated,
  AgentInboxKeyStatus,
  AgentJobPosting,
  AgentPostingBulkResult,
  AgentPostingListItem,
  AgentPostingPage,
  AgentPostingQuery,
} from '../types/agentInbox'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''
const DEFAULT_SERVER_ERROR_MESSAGE = '서버 오류가 발생했습니다. 잠시 후 다시 시도해주세요.'

interface ApiEnvelope<T> {
  success: boolean
  data?: T
  error?: { code: string; message: string }
}

async function parseJson<T>(response: Response): Promise<ApiEnvelope<T> | null> {
  try {
    return (await response.json()) as ApiEnvelope<T>
  } catch {
    return null
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      credentials: 'include',
      headers: { Accept: 'application/json', ...init.headers },
    })
  } catch {
    throw new NetworkError()
  }

  const payload = await parseJson<T>(response)
  if (payload?.success && payload.data !== undefined) return payload.data

  if (payload?.error) {
    throw new ApiContractError({ code: payload.error.code as ApiErrorCode, message: payload.error.message })
  }

  throw new Error(DEFAULT_SERVER_ERROR_MESSAGE)
}

/** 추천함 목록 한 페이지. 커서로 다음 페이지를 이어 받는다. */
export async function fetchAgentPostings(query: AgentPostingQuery = {}): Promise<AgentPostingPage> {
  const params = new URLSearchParams()
  if (query.status) params.set('status', query.status)
  if (query.q) params.set('q', query.q)
  if (query.cursor) params.set('cursor', query.cursor)
  if (query.limit !== undefined) params.set('limit', String(query.limit))
  const suffix = params.size > 0 ? `?${params.toString()}` : ''

  const page = await request<AgentPostingPage>(`/api/agent-inbox/postings${suffix}`, {
    headers: { Accept: 'application/json' },
  })
  if (!page || !Array.isArray(page.items)) {
    throw new Error(DEFAULT_SERVER_ERROR_MESSAGE)
  }
  return page
}

/**
 * 로그인한 사용자의 추천함 공고 목록. 최신 수신 순서다.
 * 한 번에 최대 100건까지만 오므로 100건을 넘는 추천함은 커서로 더 받는다(`fetchAgentPostings`).
 */
export async function listAgentPostings(): Promise<AgentPostingListItem[]> {
  const page = await fetchAgentPostings({ limit: 100 })
  return page.items
}

/** 공고 한 건의 전체 값. 주요업무·자격요건·기술스택처럼 목록에 없는 항목을 받는다. */
export async function getAgentPosting(postingId: string): Promise<AgentJobPosting> {
  return request<AgentJobPosting>(`/api/agent-inbox/postings/${postingId}`, {
    headers: { Accept: 'application/json' },
  })
}

/** 추천함의 공고를 `가져감`으로 표시한다. 이미 가져간 공고를 다시 요청해도 같은 결과다. */
export async function importAgentPosting(postingId: string): Promise<AgentJobPosting> {
  return request<AgentJobPosting>(`/api/agent-inbox/postings/${postingId}/import`, { method: 'POST' })
}

/** 고른 공고를 한 번에 `분석함`으로 옮긴다. 다른 사용자의 id가 섞이면 서버가 거절한다. */
export async function importAgentPostings(postingIds: string[]): Promise<AgentPostingBulkResult> {
  return request<AgentPostingBulkResult>('/api/agent-inbox/postings/bulk-import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ postingIds }),
  })
}

/** 고른 공고를 한 번에 지운다. 다른 사용자의 id가 섞이면 서버가 거절한다. */
export async function deleteAgentPostings(postingIds: string[]): Promise<AgentPostingBulkResult> {
  return request<AgentPostingBulkResult>('/api/agent-inbox/postings/bulk-delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ postingIds }),
  })
}

/** 마감일이 지난 내 공고를 한 번에 지운다. */
export async function purgeExpiredAgentPostings(): Promise<AgentPostingBulkResult> {
  return request<AgentPostingBulkResult>('/api/agent-inbox/postings/purge-expired', { method: 'POST' })
}

export async function deleteAgentPosting(postingId: string): Promise<void> {
  await requestEmpty(`/api/agent-inbox/postings/${postingId}`, { method: 'DELETE' })
}

export async function getAgentInboxKey(): Promise<AgentInboxKeyStatus> {
  return request<AgentInboxKeyStatus>('/api/agent-inbox/key', { headers: { Accept: 'application/json' } })
}

/** 연결 키를 새로 발급한다. 기존 키는 폐기되며 원문은 이 응답에서만 돌아온다. */
export async function createAgentInboxKey(): Promise<AgentInboxKeyCreated> {
  return request<AgentInboxKeyCreated>('/api/agent-inbox/key', { method: 'POST' })
}

export async function deleteAgentInboxKey(): Promise<void> {
  await requestEmpty('/api/agent-inbox/key', { method: 'DELETE' })
}

async function requestEmpty(path: string, init: RequestInit = {}): Promise<void> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      credentials: 'include',
      headers: { Accept: 'application/json' },
    })
  } catch {
    throw new NetworkError()
  }

  if (response.ok) return

  const payload = await parseJson<unknown>(response)
  const error = (payload as ApiEnvelope<unknown> | null)?.error
  if (error) {
    throw new ApiContractError({ code: error.code as ApiErrorCode, message: error.message })
  }

  throw new Error(DEFAULT_SERVER_ERROR_MESSAGE)
}
