export type AgentPostingStatus = 'NEW' | 'IMPORTED'

/** AI 에이전트가 추천함에 넣은 공고 한 건. */
export interface AgentJobPosting {
  id: string
  agentName: string
  title: string
  companyName: string | null
  sourceUrl: string
  deadline: string | null
  description: string | null
  status: AgentPostingStatus
  createdAt: string
  importedAt: string | null
}

/** 발급 응답. key는 이 응답에서 한 번만 오고 브라우저에 저장하지 않는다. */
export interface AgentInboxKeyCreated {
  key: string
  prefix: string
  createdAt: string
}

export interface AgentInboxKeyStatus {
  hasKey: boolean
  prefix: string | null
  createdAt: string | null
  lastUsedAt: string | null
}

export const EMPTY_AGENT_INBOX_KEY_STATUS: AgentInboxKeyStatus = {
  hasKey: false,
  prefix: null,
  createdAt: null,
  lastUsedAt: null,
}
