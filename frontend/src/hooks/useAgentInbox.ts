import { useCallback, useState } from 'react'
import {
  createAgentInboxKey,
  deleteAgentInboxKey,
  deleteAgentPosting,
  getAgentInboxKey,
  importAgentPosting,
  listAgentPostings,
} from '../services/agentInbox'
import {
  EMPTY_AGENT_INBOX_KEY_STATUS,
  type AgentInboxKeyCreated,
  type AgentInboxKeyStatus,
  type AgentJobPosting,
  type AgentPostingListItem,
} from '../types/agentInbox'

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

/**
 * AI 에이전트 추천함의 목록·가져오기·삭제와 연결 키 발급을 관리한다.
 * 발급한 키 원문은 이 훅의 상태에만 두고 브라우저 저장소에 남기지 않는다.
 */
export function useAgentInbox() {
  const [postings, setPostings] = useState<AgentPostingListItem[]>([])
  const [keyStatus, setKeyStatus] = useState<AgentInboxKeyStatus>(EMPTY_AGENT_INBOX_KEY_STATUS)
  const [revealedKey, setRevealedKey] = useState<AgentInboxKeyCreated | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [isIssuingKey, setIsIssuingKey] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setIsLoading(true)
    setError('')
    try {
      const [loadedPostings, loadedKey] = await Promise.all([listAgentPostings(), getAgentInboxKey()])
      setPostings(loadedPostings)
      setKeyStatus(loadedKey)
    } catch (loadError) {
      setError(messageOf(loadError, '추천함을 불러오지 못했습니다.'))
    } finally {
      setIsLoading(false)
    }
  }, [])

  const importPosting = useCallback(async (posting: AgentPostingListItem): Promise<AgentJobPosting | null> => {
    setError('')
    try {
      const imported = await importAgentPosting(posting.id)
      setPostings((current) => current.map((item) => (item.id === imported.id ? imported : item)))
      return imported
    } catch (importError) {
      setError(messageOf(importError, '공고를 가져오지 못했습니다.'))
      return null
    }
  }, [])

  const remove = useCallback(async (posting: AgentPostingListItem): Promise<boolean> => {
    setError('')
    try {
      await deleteAgentPosting(posting.id)
      setPostings((current) => current.filter((item) => item.id !== posting.id))
      return true
    } catch (removeError) {
      setError(messageOf(removeError, '공고를 삭제하지 못했습니다.'))
      return false
    }
  }, [])

  const issueKey = useCallback(async () => {
    setIsIssuingKey(true)
    setError('')
    try {
      const created = await createAgentInboxKey()
      setRevealedKey(created)
      setKeyStatus({ hasKey: true, prefix: created.prefix, createdAt: created.createdAt, lastUsedAt: null })
      return created
    } catch (issueError) {
      setError(messageOf(issueError, '연결 키를 만들지 못했습니다.'))
      return null
    } finally {
      setIsIssuingKey(false)
    }
  }, [])

  const revokeKey = useCallback(async () => {
    setError('')
    try {
      await deleteAgentInboxKey()
      setRevealedKey(null)
      setKeyStatus(EMPTY_AGENT_INBOX_KEY_STATUS)
      return true
    } catch (revokeError) {
      setError(messageOf(revokeError, '연결을 해제하지 못했습니다.'))
      return false
    }
  }, [])

  const dismissKey = useCallback(() => setRevealedKey(null), [])

  return {
    postings,
    keyStatus,
    revealedKey,
    isLoading,
    isIssuingKey,
    error,
    load,
    importPosting,
    remove,
    issueKey,
    revokeKey,
    dismissKey,
  }
}
