import { describe, expect, it } from 'vitest'
import type { AgentPostingListItem } from '../../types/agentInbox'
import {
  companyInitial,
  dayKey,
  dayLabel,
  deadlineChip,
  formatReceivedAt,
  groupPostings,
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
  it('TC-13 받은 시각을 날짜 묶음 이름으로 바꾼다', () => {
    expect(dayLabel('2026-12-16T01:00:00Z', TODAY)).toBe('오늘')
    expect(dayLabel('2026-12-15T01:00:00Z', TODAY)).toBe('어제')
    expect(dayLabel('2026-12-10T01:00:00Z', TODAY)).toBe('12월 10일')
    expect(dayLabel('2025-12-10T01:00:00Z', TODAY)).toBe('2025년 12월 10일')
    expect(dayKey('2026-12-16T01:00:00Z')).toMatch(/^2026-12-1[56]$/)
  })

  it('TC-13 마감일을 D-day·오늘 마감·마감 지남·상시로 나눈다', () => {
    expect(deadlineChip({ deadlineDate: '2026-12-22' }, TODAY)).toEqual({ label: 'D-6', tone: 'normal' })
    expect(deadlineChip({ deadlineDate: '2026-12-18' }, TODAY)).toEqual({ label: 'D-2', tone: 'soon' })
    expect(deadlineChip({ deadlineDate: '2026-12-16' }, TODAY)).toEqual({ label: '오늘 마감', tone: 'soon' })
    expect(deadlineChip({ deadlineDate: '2026-12-01' }, TODAY)).toEqual({ label: '마감 지남', tone: 'past' })
    expect(deadlineChip({ deadlineDate: null }, TODAY)).toEqual({ label: '상시', tone: 'neutral' })
    expect(parseLocalDate('2026-12-22')?.getDate()).toBe(22)
    expect(parseLocalDate('상시')).toBeNull()
  })

  it('TC-13 회사 첫 글자 칸을 만든다', () => {
    expect(companyInitial('JDSnack')).toBe('J')
    expect(companyInitial('  토스  ')).toBe('토')
    expect(companyInitial(null)).toBe('회')
  })

  it('TC-13 마감순 정렬은 마감일이 빠른 순서이고 마감일 없는 공고는 뒤로 보낸다', () => {
    const early = item({ id: 'a', deadlineDate: '2026-12-18' })
    const late = item({ id: 'b', deadlineDate: '2026-12-31' })
    const always = item({ id: 'c', deadlineDate: null })

    expect(sortPostings([late, always, early], 'deadline').map((posting) => posting.id)).toEqual(['a', 'b', 'c'])
    expect(sortPostings([late, always, early], 'received').map((posting) => posting.id)).toEqual(['b', 'c', 'a'])
  })

  it('TC-12 목록을 받은 날짜별로 묶는다', () => {
    const groups = groupPostings([
      item({ id: '1', createdAt: '2026-12-16T03:00:00Z' }),
      item({ id: '2', createdAt: '2026-12-16T01:00:00Z' }),
      item({ id: '3', createdAt: '2026-12-15T01:00:00Z' }),
    ], TODAY)

    expect(groups.map((group) => group.label)).toEqual(['오늘', '어제'])
    expect(groups[0].items.map((posting) => posting.id)).toEqual(['1', '2'])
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
