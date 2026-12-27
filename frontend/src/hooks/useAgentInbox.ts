import { useCallback, useEffect, useRef, useState } from 'react'
import {
  createAgentInboxKey,
  deleteAgentInboxKey,
  deleteAgentPosting,
  deleteAgentPostings,
  fetchAgentPostings,
  getAgentInboxKey,
  getAgentPosting,
  importAgentPosting,
  importAgentPostings,
  purgeExpiredAgentPostings,
} from '../services/agentInbox'
import {
  EMPTY_AGENT_INBOX_KEY_STATUS,
  EMPTY_AGENT_POSTING_SUMMARY,
  type AgentInboxKeyCreated,
  type AgentInboxKeyStatus,
  type AgentJobPosting,
  type AgentPostingListItem,
  type AgentPostingStatus,
  type AgentPostingSummary,
} from '../types/agentInbox'

export type AgentInboxStatusFilter = AgentPostingStatus | 'ALL'
export type AgentInboxSort = 'received' | 'deadline'
export type AgentInboxDetailState = 'idle' | 'loading' | 'ready' | 'error'

const PAGE_SIZE = 30
const SEARCH_DEBOUNCE_MS = 300

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

/**
 * 에이전트 추천함의 목록 페이지·상세·선택 모드·연결 키를 관리한다.
 *
 * <p>발급한 키 원문은 이 훅의 상태에만 두고 브라우저 저장소에 남기지 않는다. 목록은 30건씩
 * 이어 받고, 필터·검색이 바뀌면 첫 페이지부터 다시 읽는다.
 */
export function useAgentInbox() {
  const [items, setItems] = useState<AgentPostingListItem[]>([])
  const [summary, setSummary] = useState<AgentPostingSummary>(EMPTY_AGENT_POSTING_SUMMARY)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [keyStatus, setKeyStatus] = useState<AgentInboxKeyStatus>(EMPTY_AGENT_INBOX_KEY_STATUS)
  const [revealedKey, setRevealedKey] = useState<AgentInboxKeyCreated | null>(null)
  const [statusFilter, setStatusFilter] = useState<AgentInboxStatusFilter>('ALL')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<AgentInboxSort>('received')
  const [isLoading, setIsLoading] = useState(false)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [isIssuingKey, setIsIssuingKey] = useState(false)
  const [isBulkBusy, setIsBulkBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<AgentJobPosting | null>(null)
  const [detailState, setDetailState] = useState<AgentInboxDetailState>('idle')
  const [detailError, setDetailError] = useState('')

  const [selectionMode, setSelectionMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])

  const requestId = useRef(0)
  const detailRequestId = useRef(0)
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const loadPage = useCallback(async (filter: AgentInboxStatusFilter, q: string) => {
    const current = ++requestId.current
    setIsLoading(true)
    setError('')
    try {
      const [page, key] = await Promise.all([
        fetchAgentPostings({
          limit: PAGE_SIZE,
          ...(filter === 'ALL' ? {} : { status: filter }),
          ...(q ? { q } : {}),
        }),
        getAgentInboxKey(),
      ])
      if (current !== requestId.current) return
      setItems(page.items)
      setNextCursor(page.nextCursor)
      setSummary(page.summary)
      setKeyStatus(key)
    } catch (loadError) {
      if (current !== requestId.current) return
      setError(messageOf(loadError, '추천함을 불러오지 못했습니다.'))
    } finally {
      if (current === requestId.current) setIsLoading(false)
    }
  }, [])

  /** 지금 필터·검색으로 첫 페이지부터 다시 읽는다. 화면이 마운트될 때와 조건이 바뀔 때 부른다. */
  const load = useCallback(() => loadPage(statusFilter, search), [loadPage, search, statusFilter])
  const reload = load

  /** 검색어는 300ms 기다렸다가 첫 페이지부터 다시 읽는다. */
  const updateSearch = useCallback((value: string) => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current)
    debounceTimer.current = setTimeout(() => setSearch(value.trim()), SEARCH_DEBOUNCE_MS)
  }, [])

  useEffect(() => () => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current)
  }, [])

  const loadMore = useCallback(async () => {
    if (!nextCursor || isLoadingMore) return
    const current = ++requestId.current
    setIsLoadingMore(true)
    setError('')
    try {
      const page = await fetchAgentPostings({
        limit: PAGE_SIZE,
        cursor: nextCursor,
        ...(statusFilter === 'ALL' ? {} : { status: statusFilter }),
        ...(search ? { q: search } : {}),
      })
      if (current !== requestId.current) return
      setItems((loaded) => [...loaded, ...page.items])
      setNextCursor(page.nextCursor)
      setSummary(page.summary)
    } catch (loadError) {
      if (current !== requestId.current) return
      setError(messageOf(loadError, '다음 공고를 불러오지 못했습니다.'))
    } finally {
      // 응답이 필터·검색 변경으로 버려진 경우(current 불일치)에도 이 요청의 잠금은 풀어야 한다.
      // 잠금을 세대 조건 안에서만 풀면 `isLoadingMore`가 true로 남아 더 보기가 영영 잠긴다.
      // 한 번에 하나만 돌므로(첫 줄 가드) 늦게 끝난 이 요청이 다른 요청의 잠금을 풀 일은 없다.
      setIsLoadingMore(false)
    }
  }, [isLoadingMore, nextCursor, search, statusFilter])

  const select = useCallback(async (posting: AgentPostingListItem) => {
    const current = ++detailRequestId.current
    setSelectedId(posting.id)
    setDetail(null)
    setDetailError('')
    setDetailState('loading')
    try {
      const loaded = await getAgentPosting(posting.id)
      if (current !== detailRequestId.current) return
      setDetail(loaded)
      setDetailState('ready')
    } catch (detailLoadError) {
      if (current !== detailRequestId.current) return
      setDetailError(messageOf(detailLoadError, '공고를 불러오지 못했습니다.'))
      setDetailState('error')
    }
  }, [])

  const reloadDetail = useCallback(async () => {
    if (!selectedId) return
    const posting = items.find((item) => item.id === selectedId)
    if (posting) await select(posting)
  }, [items, select, selectedId])

  const closeDetail = useCallback(() => {
    detailRequestId.current += 1
    setSelectedId(null)
    setDetail(null)
    setDetailState('idle')
  }, [])

  /**
   * 공고를 가져와 분석 입력으로 넘긴다. 가져오기에 성공하면 그 공고를 `분석함`으로 바꾸고,
   * 분석 화면으로 넘길 값은 가져오기 응답(설명·링크 포함)을 쓴다.
   */
  const importPosting = useCallback(async (posting: AgentPostingListItem): Promise<AgentJobPosting | null> => {
    setError('')
    try {
      const imported = await importAgentPosting(posting.id)
      setItems((current) => current.map((item) => (item.id === imported.id ? { ...item, ...imported } : item)))
      setDetail((current) => (current && current.id === imported.id ? imported : current))
      setSummary((current) => ({
        ...current,
        newCount: Math.max(0, current.newCount - 1),
        importedCount: current.importedCount + 1,
      }))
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
      setItems((current) => current.filter((item) => item.id !== posting.id))
      setSelectedIds((current) => current.filter((id) => id !== posting.id))
      setSummary((current) => ({
        ...current,
        total: Math.max(0, current.total - 1),
        newCount: posting.status === 'NEW' ? Math.max(0, current.newCount - 1) : current.newCount,
        importedCount: posting.status === 'IMPORTED' ? Math.max(0, current.importedCount - 1) : current.importedCount,
      }))
      if (selectedId === posting.id) closeDetail()
      return true
    } catch (removeError) {
      setError(messageOf(removeError, '공고를 삭제하지 못했습니다.'))
      return false
    }
  }, [closeDetail, selectedId])

  const toggleSelectionMode = useCallback(() => {
    setSelectionMode((current) => {
      if (current) setSelectedIds([])
      return !current
    })
  }, [])

  const toggleSelected = useCallback((postingId: string) => {
    setSelectedIds((current) => (current.includes(postingId)
      ? current.filter((id) => id !== postingId)
      : [...current, postingId]))
  }, [])

  const clearSelection = useCallback(() => setSelectedIds([]), [])

  const bulkImport = useCallback(async (): Promise<boolean> => {
    if (selectedIds.length === 0) return false
    setIsBulkBusy(true)
    setError('')
    try {
      const result = await importAgentPostings(selectedIds)
      setNotice(`${result.affected}건을 분석함으로 옮겼어요.`)
      setSelectedIds([])
      setSelectionMode(false)
      await reload()
      return true
    } catch (bulkError) {
      setError(messageOf(bulkError, '공고를 분석함으로 옮기지 못했습니다.'))
      return false
    } finally {
      setIsBulkBusy(false)
    }
  }, [reload, selectedIds])

  const bulkDelete = useCallback(async (): Promise<boolean> => {
    if (selectedIds.length === 0) return false
    setIsBulkBusy(true)
    setError('')
    try {
      const result = await deleteAgentPostings(selectedIds)
      setNotice(`공고 ${result.affected}건을 지웠어요.`)
      if (selectedId && selectedIds.includes(selectedId)) closeDetail()
      setSelectedIds([])
      setSelectionMode(false)
      await reload()
      return true
    } catch (bulkError) {
      setError(messageOf(bulkError, '공고를 삭제하지 못했습니다.'))
      return false
    } finally {
      setIsBulkBusy(false)
    }
  }, [closeDetail, reload, selectedId, selectedIds])

  const purgeExpired = useCallback(async (): Promise<boolean> => {
    setIsBulkBusy(true)
    setError('')
    try {
      const result = await purgeExpiredAgentPostings()
      setNotice(`마감 지난 공고 ${result.affected}건을 정리했어요.`)
      if (selectedId) closeDetail()
      await reload()
      return true
    } catch (purgeError) {
      setError(messageOf(purgeError, '마감 지난 공고를 정리하지 못했습니다.'))
      return false
    } finally {
      setIsBulkBusy(false)
    }
  }, [closeDetail, reload, selectedId])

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
  const dismissNotice = useCallback(() => setNotice(''), [])

  return {
    items,
    summary,
    nextCursor,
    keyStatus,
    revealedKey,
    statusFilter,
    search,
    sort,
    isLoading,
    isLoadingMore,
    isIssuingKey,
    isBulkBusy,
    error,
    notice,
    detail,
    detailState,
    detailError,
    selectedId,
    selectionMode,
    selectedIds,
    setStatusFilter,
    setSort,
    updateSearch,
    load,
    reload,
    loadMore,
    select,
    reloadDetail,
    closeDetail,
    importPosting,
    remove,
    toggleSelectionMode,
    toggleSelected,
    clearSelection,
    bulkImport,
    bulkDelete,
    purgeExpired,
    issueKey,
    revokeKey,
    dismissKey,
    dismissNotice,
  }
}
