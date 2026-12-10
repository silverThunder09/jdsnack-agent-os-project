import { useCallback, useEffect, useMemo, useState } from 'react'
import { fetchAiCalls, fetchAiUsageDaily, fetchAiUsageSummary } from '../services/adminAiUsage'
import type { AiCallFilter, AiUsagePeriod, AiUsageRange } from '../types/adminAiUsage'

export type AdminRequest<T> =
  | { status: 'idle' | 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'error'; error: unknown }

export function useAdminRequest<T>(load: (() => Promise<T>) | null): AdminRequest<T> {
  const [result, setResult] = useState<{ load: typeof load; state: AdminRequest<T> }>()

  useEffect(() => {
    if (!load) return
    let active = true
    load().then(
      (data) => { if (active) setResult({ load, state: { status: 'ready', data } }) },
      (error: unknown) => { if (active) setResult({ load, state: { status: 'error', error } }) },
    )
    return () => { active = false }
  }, [load])

  if (load === null) return { status: 'idle' }
  return result?.load === load ? result.state : { status: 'loading' }
}

function periodRange(days: AiUsagePeriod): AiUsageRange {
  const to = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short' }).format(new Date())
  const start = new Date(`${to}T00:00:00Z`)
  start.setUTCDate(start.getUTCDate() - days + 1)
  return { from: start.toISOString().slice(0, 10), to }
}

export function useAdminAiUsage() {
  const [period, setPeriod] = useState<AiUsagePeriod>(30)
  const [filter, setFilter] = useState<AiCallFilter>({ page: 0 })
  const range = useMemo(() => periodRange(period), [period])
  const loadOverview = useCallback(async () => {
    const [summary, daily] = await Promise.all([fetchAiUsageSummary(range), fetchAiUsageDaily(range)])
    return { summary, daily }
  }, [range])
  const loadCalls = useCallback(() => fetchAiCalls(filter, range), [filter, range])
  const overview = useAdminRequest(loadOverview)
  const calls = useAdminRequest(loadCalls)

  function updateFilter(next: Partial<AiCallFilter>) {
    setFilter((current) => ({ ...current, ...next, page: next.page ?? 0 }))
  }

  function updatePeriod(next: AiUsagePeriod) {
    if (next === period) return
    setPeriod(next)
    updateFilter({})
  }

  return { overview, calls, filter, updateFilter, range, period, updatePeriod }
}
