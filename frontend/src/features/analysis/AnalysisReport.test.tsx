import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MatchPreviewResult } from '../../types/diagnosis'
import { MatchReport, ScoreHero, SentenceEditList } from './AnalysisReport'

const match: MatchPreviewResult = {
  matchingScore: 79,
  summary: 'JD 적합도 요약입니다.',
  strengths: ['Spring Boot 운영 경험'],
  gaps: ['테스트 자동화 사례 부족'],
  suggestions: ['배포 자동화 성과를 수치로 적어 보세요.'],
  matchedKeywords: ['Spring Boot'],
  partialKeywords: [],
  missingKeywords: ['Kubernetes'],
}

const edits = [
  { original: 'API를 개발했습니다.', improved: 'REST API를 설계해 응답 시간을 30% 줄였습니다.', reason: '성과를 수치로 드러냈습니다.' },
]

function precedes(first: HTMLElement, second: HTMLElement) {
  return Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING)
}

describe('결과 화면 공용 구성', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('점수 영역은 JD 적합도 점수 하나와 한 줄 요약만 보여준다', () => {
    render(<ScoreHero score={79} summary={match.summary} />)

    const hero = screen.getByRole('region', { name: '분석 점수 요약' })
    expect(within(hero).getAllByText(/\d+점/)).toHaveLength(1)
    expect(within(hero).getByText('79점')).toBeInTheDocument()
    expect(within(hero).getByText(match.summary)).toBeInTheDocument()
  })

  it('보강할 점·제안 → 누락 키워드 → 강점 순서로 보여준다', () => {
    render(<MatchReport match={match} />)

    const fix = screen.getByRole('heading', { name: '보강할 점과 제안' })
    const missing = screen.getByRole('heading', { name: '누락 키워드' })
    const strengths = screen.getByRole('heading', { name: '강점' })
    expect(precedes(fix, missing)).toBe(true)
    expect(precedes(missing, strengths)).toBe(true)
    expect(precedes(screen.getByText('테스트 자동화 사례 부족'), screen.getByText('Spring Boot 운영 경험'))).toBe(true)
    expect(precedes(screen.getByText('배포 자동화 성과를 수치로 적어 보세요.'), screen.getByText('Spring Boot 운영 경험'))).toBe(true)
  })

  it('빈 Gap·제안·강점은 각각 빈 상태로 안내한다', () => {
    render(<MatchReport match={{ ...match, gaps: [], suggestions: [], strengths: [], missingKeywords: [] }} />)

    expect(screen.getByText('보강할 점이 없습니다.')).toBeInTheDocument()
    expect(screen.getByText('추가 제안이 없습니다.')).toBeInTheDocument()
    expect(screen.getByText('확인된 강점이 없습니다.')).toBeInTheDocument()
    expect(screen.getByText('누락 키워드가 없습니다.')).toBeInTheDocument()
  })

  it('문장 첨삭은 원문 다음에 개선문을 두고 개선문을 버튼 한 번으로 복사한다', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<SentenceEditList edits={edits} />)

    expect(precedes(screen.getByText(edits[0].original), screen.getByText(edits[0].improved))).toBe(true)
    await user.click(screen.getByRole('button', { name: '개선문 1 복사' }))

    expect(writeText).toHaveBeenCalledWith(edits[0].improved)
    expect(screen.getByRole('status')).toHaveTextContent('개선문을 복사했습니다.')
    expect(screen.getByRole('button', { name: '개선문 1 복사' })).toHaveTextContent('복사됨')
  })

  it('클립보드를 쓸 수 없으면 직접 복사하도록 안내한다', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn<(text: string) => Promise<void>>().mockRejectedValue(new Error('denied'))
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<SentenceEditList edits={edits} />)

    await user.click(screen.getByRole('button', { name: '개선문 1 복사' }))

    expect(screen.getByRole('status')).toHaveTextContent('복사하지 못했습니다')
  })

  it('첨삭할 문장이 없으면 빈 상태를 표시하고 복사 버튼을 두지 않는다', () => {
    render(<SentenceEditList edits={[]} />)

    expect(screen.getByText('첨삭할 문장이 없습니다.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /복사/ })).not.toBeInTheDocument()
  })
})
