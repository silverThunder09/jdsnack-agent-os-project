import { useCallback, useEffect, useState } from 'react'
import { AdminApiError, fetchAiCalls, fetchAiUsageDaily, fetchAiUsageSummary } from '../services/adminAiUsage'
import type { AiCallFilter, AiCallPage, AiUsageDaily, AiUsageSummary } from '../types/adminAiUsage'

export type AdminAiUsageState =
  | { status: 'loading' }
  | { status: 'forbidden' }
  | { status: 'error'; message: string }
  | { status: 'ready'; summary: AiUsageSummary; daily: AiUsageDaily[] }

export function useAdminAiUsage() {
  const [overview, setOverview] = useState<AdminAiUsageState>({ status: 'loading' })
  const [calls, setCalls] = useState<AiCallPage | null>(null)
  const [callsError, setCallsError] = useState('')
  const [filter, setFilter] = useState<AiCallFilter>({ feature: '', status: '', page: 0 })

  useEffect(() => {
    let cancelled = false
    Promise.all([fetchAiUsageSummary(), fetchAiUsageDaily()])
      .then(([summary, daily]) => {
        if (!cancelled) setOverview({ status: 'ready', summary, daily })
      })
      .catch((error: unknown) => {
        if (cancelled) return
        if (error instanceof AdminApiError && error.code === 'ADMIN_FORBIDDEN') {
          setOverview({ status: 'forbidden' })
          return
        }
        setOverview({ status: 'error', message: error instanceof Error ? error.message : '관리자 데이터를 불러오지 못했습니다.' })
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (overview.status !== 'ready') return
    let cancelled = false
    fetchAiCalls(filter)
      .then((page) => {
        if (!cancelled) {
          setCalls(page)
          setCallsError('')
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) setCallsError(error instanceof Error ? error.message : '호출 로그를 불러오지 못했습니다.')
      })
    return () => {
      cancelled = true
    }
  }, [overview.status, filter])

  const updateFilter = useCallback((next: Partial<AiCallFilter>) => {
    setFilter((current) => ({ ...current, ...next, page: next.page ?? 0 }))
  }, [])

  return { overview, calls, callsError, filter, updateFilter }
}
