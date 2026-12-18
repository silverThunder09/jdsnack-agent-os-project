export type AgentPostingStatus = 'NEW' | 'IMPORTED'

/** 목록 한 줄에 쓰는 값. 설명과 상세 항목은 목록에 오지 않고 상세 API에서 받는다. */
export interface AgentPostingListItem {
  id: string
  agentName: string
  title: string
  companyName: string | null
  sourceUrl: string
  career: string | null
  deadline: string | null
  deadlineDate: string | null
  status: AgentPostingStatus
  createdAt: string
  importedAt: string | null
}

/** AI 에이전트가 추천함에 넣은 공고 한 건의 전체 값. */
export interface AgentJobPosting extends AgentPostingListItem {
  location: string | null
  employmentType: string | null
  duties: string[]
  requirements: string[]
  preferred: string[]
  techStack: string[]
  description: string | null
  /** 항목별 값을 하나라도 받았는지. false면 화면은 설명 원문을 보여 준다. */
  hasStructuredDetails: boolean
}

/** 필터·검색과 관계없이 센 추천함 전체 현황. */
export interface AgentPostingSummary {
  total: number
  newCount: number
  importedCount: number
  expiredCount: number
}

export interface AgentPostingPage {
  items: AgentPostingListItem[]
  nextCursor: string | null
  summary: AgentPostingSummary
}

/** 여러 건 처리 결과. 화면은 이 개수를 알림 문구에 쓰고 목록을 다시 불러온다. */
export interface AgentPostingBulkResult {
  affected: number
}

/** 목록 조회 조건. 값이 없는 항목은 서버가 조건에서 뺀다. */
export interface AgentPostingQuery {
  status?: AgentPostingStatus
  q?: string
  cursor?: string
  limit?: number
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

export const EMPTY_AGENT_POSTING_SUMMARY: AgentPostingSummary = {
  total: 0,
  newCount: 0,
  importedCount: 0,
  expiredCount: 0,
}

export const EMPTY_AGENT_INBOX_KEY_STATUS: AgentInboxKeyStatus = {
  hasKey: false,
  prefix: null,
  createdAt: null,
  lastUsedAt: null,
}
