import { describe, expect, it } from 'vitest'
import type { AgentPostingListItem } from '../../types/agentInbox'
import {
  deadlineChip,
  formatReceivedAt,
  parseLocalDate,
  sortPostings,
  statusCount,
} from './agentInboxUtils'

const TODAY = new Date(2026, 11, 16, 10, 0, 0)

function item(overrides: Partial<AgentPostingListItem> = {}): AgentPostingListItem {
  return {
    id: 'posting-1',
    agentName: '피클',
    title: '백엔드 신입 개발자',
    companyName: 'JDSnack',
    sourceUrl: 'https://example.com/jobs/1',
    career: null,
    deadline: '2026-12-22',
    deadlineDate: '2026-12-22',
    status: 'NEW',
    createdAt: '2026-12-16T01:00:00Z',
    importedAt: null,
    ...overrides,
  }
}

describe('agentInboxUtils', () => {
  it('TC-13 마감일을 남은 날·오늘 마감·마감 지남·상시로 나눈다', () => {
    expect(deadlineChip({ deadlineDate: '2026-12-24' }, TODAY)).toEqual({ label: '8일 남음', tone: 'normal' })
    expect(deadlineChip({ deadlineDate: '2026-12-23' }, TODAY)).toEqual({ label: '7일 남음', tone: 'soon' })
    expect(deadlineChip({ deadlineDate: '2026-12-16' }, TODAY)).toEqual({ label: '오늘 마감', tone: 'soon' })
    expect(deadlineChip({ deadlineDate: '2026-12-01' }, TODAY)).toEqual({ label: '마감 지남', tone: 'past' })
    expect(deadlineChip({ deadlineDate: null }, TODAY)).toEqual({ label: '상시', tone: 'neutral' })
    expect(parseLocalDate('2026-12-22')?.getDate()).toBe(22)
    expect(parseLocalDate('상시')).toBeNull()
  })

  it('TC-13 마감순 정렬은 마감일이 빠른 순서이고 마감일 없는 공고는 뒤로 보낸다', () => {
    const early = item({ id: 'a', deadlineDate: '2026-12-18' })
    const late = item({ id: 'b', deadlineDate: '2026-12-31' })
    const always = item({ id: 'c', deadlineDate: null })

    expect(sortPostings([late, always, early], 'deadline').map((posting) => posting.id)).toEqual(['a', 'b', 'c'])
    expect(sortPostings([late, always, early], 'received').map((posting) => posting.id)).toEqual(['b', 'c', 'a'])
  })

  it('TC-13 상태 탭 개수를 요약에서 가져온다', () => {
    const summary = { total: 10, newCount: 7, importedCount: 3 }
    expect(statusCount(summary, 'ALL')).toBe(10)
    expect(statusCount(summary, 'NEW')).toBe(7)
    expect(statusCount(summary, 'IMPORTED')).toBe(3)
  })

  it('받은 시각을 M월 D일 HH:mm으로 보여 준다', () => {
    expect(formatReceivedAt('2026-12-16T01:05:00Z')).toMatch(/^12월 1[56]일 \d{2}:05$/)
    expect(formatReceivedAt('잘못된 값')).toBe('시각 없음')
  })
})
