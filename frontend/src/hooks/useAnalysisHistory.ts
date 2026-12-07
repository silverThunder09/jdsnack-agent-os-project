import { useState } from 'react'
import {
  compareAnalysisHistories,
  deleteAnalysisHistory,
  getAnalysisHistory,
  listAnalysisHistories,
  NetworkError,
} from '../services/api'
import type {
  AnalysisHistoryComparison,
  AnalysisHistoryDetail,
  AnalysisHistorySummary,
} from '../types/diagnosis'

export const MIN_COMPARISON_SELECTION = 2
export const MAX_COMPARISON_SELECTION = 4

export function useAnalysisHistory() {
  const [histories, setHistories] = useState<AnalysisHistorySummary[]>([])
  const [selectedHistory, setSelectedHistory] = useState<AnalysisHistoryDetail | null>(null)
  const [comparisonIds, setComparisonIds] = useState<string[]>([])
  const [comparison, setComparison] = useState<AnalysisHistoryComparison | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')

  const run = async (request: () => Promise<void>, fallbackMessage = '분석 이력을 불러오지 못했습니다.') => {
    setIsLoading(true)
    setError('')
    try {
      await request()
    } catch (reason) {
      setError(reason instanceof NetworkError ? reason.message : fallbackMessage)
    } finally {
      setIsLoading(false)
    }
  }

  const load = async () => {
    await run(async () => {
      const loaded = await listAnalysisHistories()
      setHistories(loaded)
      const loadedIds = new Set(loaded.map((history) => history.id))
      setComparisonIds((current) => current.filter((historyId) => loadedIds.has(historyId)))
    })
  }

  const select = async (historyId: string) => {
    await run(async () => {
      setSelectedHistory(await getAnalysisHistory(historyId))
    })
  }

  const remove = async (historyId: string) => {
    await run(async () => {
      await deleteAnalysisHistory(historyId)
      setHistories((current) => current.filter((history) => history.id !== historyId))
      setSelectedHistory((current) => current?.id === historyId ? null : current)
      setComparisonIds((current) => current.filter((id) => id !== historyId))
    })
  }

  const toggleComparison = (historyId: string) => {
    setComparisonIds((current) => {
      if (current.includes(historyId)) return current.filter((id) => id !== historyId)
      if (current.length >= MAX_COMPARISON_SELECTION) return current
      return [...current, historyId]
    })
  }

  const compare = async () => {
    if (comparisonIds.length < MIN_COMPARISON_SELECTION || comparisonIds.length > MAX_COMPARISON_SELECTION) return
    await run(async () => {
      setComparison(await compareAnalysisHistories(comparisonIds))
    }, '공고 비교를 불러오지 못했습니다. 다시 시도해주세요.')
  }

  const closeComparison = () => {
    setComparison(null)
  }

  return {
    histories,
    selectedHistory,
    comparisonIds,
    comparison,
    isLoading,
    error,
    load,
    select,
    remove,
    toggleComparison,
    compare,
    closeComparison,
  }
}
