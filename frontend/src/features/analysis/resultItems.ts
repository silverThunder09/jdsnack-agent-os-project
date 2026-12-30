import type { MatchPreviewResult } from '../../types/diagnosis'
import { preferredVerdicts, requirementVerdicts, responsibilityVerdicts, type Verdict } from './jdSectionContent'

export type ResultTab = 'responsibilities' | 'preferred' | 'requirements'

export interface ResultItem {
  item: string
  verdict?: Verdict
  evidence: string[]
  advice?: string
}

const weakFirst: Record<Verdict[1], number> = { no: 0, mid: 1, gray: 1, ok: 2 }

/** 근거가 약한 항목을 먼저 보여 준다. 같은 판정끼리는 공고 순서를 지킨다. */
function byWeakness(left: ResultItem, right: ResultItem): number {
  return weakFirst[left.verdict?.[1] ?? 'ok'] - weakFirst[right.verdict?.[1] ?? 'ok']
}

function plainItems(items: string[] | undefined): ResultItem[] {
  return (items ?? []).map((item) => ({ item, evidence: [] }))
}

export function resultItems(match: MatchPreviewResult): Record<ResultTab, ResultItem[]> {
  return {
    responsibilities: match.responsibilities?.length
      ? match.responsibilities.map(({ item, verdict, evidence, advice }) => ({
        item, verdict: responsibilityVerdicts[verdict], evidence, advice,
      })).sort(byWeakness)
      : plainItems(match.jdSections?.responsibilities),
    preferred: match.preferred?.length
      ? match.preferred.map(({ item, verdict, evidence }) => ({
        item, verdict: preferredVerdicts[verdict], evidence,
      })).sort(byWeakness)
      : plainItems(match.jdSections?.preferred),
    requirements: match.requirements?.length
      ? match.requirements.map(({ item, status, evidence }) => ({
        item, verdict: requirementVerdicts[status], evidence,
      }))
      : plainItems(match.jdSections?.requirements),
  }
}

const tabNames: Record<ResultTab, string> = {
  responsibilities: '주요업무', preferred: '우대사항', requirements: '자격요건',
}

/** 탭마다 달라지는 큰 제목. 판정이 없는 구 응답은 서버가 준 한 줄을 쓴다. */
export function resultHeading(tab: ResultTab, items: ResultItem[], match: MatchPreviewResult): string {
  const name = tabNames[tab]
  if (!items.length || !items.some(({ verdict }) => verdict)) {
    if (tab === 'responsibilities') return match.headline || match.summary || '분석 결과'
    return items.length ? `${name} ${items.length}개` : `공고에서 ${name}을 찾지 못했어요`
  }
  const total = items.length
  if (tab === 'requirements') {
    const met = items.filter(({ verdict }) => verdict?.[1] === 'ok').length
    if (met === 0) return `${name} ${total}개를 확인해 보세요`
    return met === total ? `${name} ${total}개를 모두 충족해요` : `${name} ${total}개 중 ${met}개를 충족해요`
  }
  const found = items.filter(({ verdict }) => verdict?.[1] !== 'no').length
  if (found === 0) return `${name} ${total}개의 근거를 찾지 못했어요`
  return found === total ? `${name} ${total}개 모두 근거가 있어요` : `${name} ${total}개 중 ${found}개는 근거가 있어요`
}
