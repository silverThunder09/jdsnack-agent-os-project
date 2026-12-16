import type { AgentPostingListItem, AgentPostingStatus } from '../../types/agentInbox'

export type DeadlineTone = 'past' | 'soon' | 'normal'

export interface DeadlineChip {
  label: string
  tone: DeadlineTone | 'neutral'
}

const DAY_MS = 86_400_000

function startOfDay(value: Date): Date {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate())
}

/** `2026-12-22` 같은 날짜 문자열을 그 날 0시(브라우저 지역)로 읽는다. */
export function parseLocalDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
}

/** 받은 시각을 `M월 D일 HH:mm`으로 보여 준다. */
export function formatReceivedAt(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '시각 없음'
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  return `${date.getMonth() + 1}월 ${date.getDate()}일 ${time}`
}

/** 목록 묶음 제목. 오늘·어제는 이름으로, 나머지는 날짜로 보여 준다. */
export function dayLabel(value: string, today: Date = new Date()): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '날짜 없음'
  const days = Math.round((startOfDay(today).getTime() - startOfDay(date).getTime()) / DAY_MS)
  if (days === 0) return '오늘'
  if (days === 1) return '어제'
  if (date.getFullYear() === today.getFullYear()) return `${date.getMonth() + 1}월 ${date.getDate()}일`
  return `${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일`
}

export function dayKey(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'none'
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/** 마감 칩. 마감일을 읽지 못한 공고는 `상시`로 보여 준다. */
export function deadlineChip(posting: Pick<AgentPostingListItem, 'deadlineDate'>, today: Date = new Date()): DeadlineChip {
  if (!posting.deadlineDate) return { label: '상시', tone: 'neutral' }
  const deadline = parseLocalDate(posting.deadlineDate)
  if (!deadline) return { label: '상시', tone: 'neutral' }
  const days = Math.round((deadline.getTime() - startOfDay(today).getTime()) / DAY_MS)
  if (days < 0) return { label: '마감 지남', tone: 'past' }
  if (days === 0) return { label: '오늘 마감', tone: 'soon' }
  return { label: `D-${days}`, tone: days <= 3 ? 'soon' : 'normal' }
}

/** 회사 첫 글자 칸. 회사명이 없으면 `회`를 쓴다. */
export function companyInitial(companyName: string | null): string {
  const trimmed = companyName?.trim()
  return trimmed ? Array.from(trimmed)[0] : '회'
}

/**
 * 목록 정렬. `received`는 서버가 준 최신 수신 순서를 그대로 두고, `deadline`은 마감일이
 * 빠른 순서로 바꾸며 마감일을 읽지 못한 공고는 뒤로 보낸다. 같은 마감일은 최신 수신 순이다.
 */
export function sortPostings(
  items: AgentPostingListItem[],
  sort: 'received' | 'deadline',
): AgentPostingListItem[] {
  if (sort === 'received') return items
  return [...items].sort((left, right) => {
    const leftDate = left.deadlineDate ? parseLocalDate(left.deadlineDate) : null
    const rightDate = right.deadlineDate ? parseLocalDate(right.deadlineDate) : null
    if (leftDate && rightDate && leftDate.getTime() !== rightDate.getTime()) {
      return leftDate.getTime() - rightDate.getTime()
    }
    if (leftDate && !rightDate) return -1
    if (!leftDate && rightDate) return 1
    return right.createdAt.localeCompare(left.createdAt)
  })
}

export interface PostingGroup {
  key: string
  label: string
  items: AgentPostingListItem[]
}

/** 받은 날짜별 묶음. 들어온 순서를 지키면서 같은 날 공고를 한 묶음으로 모은다. */
export function groupPostings(items: AgentPostingListItem[], today: Date = new Date()): PostingGroup[] {
  const groups: PostingGroup[] = []
  for (const item of items) {
    const key = dayKey(item.createdAt)
    const last = groups[groups.length - 1]
    if (last && last.key === key) {
      last.items.push(item)
      continue
    }
    const existing = groups.find((group) => group.key === key)
    if (existing) {
      existing.items.push(item)
      continue
    }
    groups.push({ key, label: dayLabel(item.createdAt, today), items: [item] })
  }
  return groups
}

/** 상태 필터 탭의 개수 문구. */
export function statusCount(summary: { total: number; newCount: number; importedCount: number }, status: AgentPostingStatus | 'ALL'): number {
  if (status === 'NEW') return summary.newCount
  if (status === 'IMPORTED') return summary.importedCount
  return summary.total
}
