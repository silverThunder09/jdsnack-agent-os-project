import { ApiContractError, NetworkError } from './api'
import type { ApiErrorCode } from '../types/diagnosis'
import type {
  AgentInboxKeyCreated,
  AgentInboxKeyStatus,
  AgentJobPosting,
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

/** 로그인한 사용자의 추천함 공고 목록. 최신 수신 순서다. */
export async function listAgentPostings(): Promise<AgentJobPosting[]> {
  const postings = await request<AgentJobPosting[]>('/api/agent-inbox/postings', {
    headers: { Accept: 'application/json' },
  })
  return Array.isArray(postings) ? postings : []
}

/** 추천함의 공고를 `가져감`으로 표시한다. 이미 가져간 공고를 다시 요청해도 같은 결과다. */
export async function importAgentPosting(postingId: string): Promise<AgentJobPosting> {
  return request<AgentJobPosting>(`/api/agent-inbox/postings/${postingId}/import`, { method: 'POST' })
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
