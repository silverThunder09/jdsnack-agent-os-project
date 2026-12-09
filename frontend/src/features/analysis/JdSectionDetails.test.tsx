import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import type { AnalysisHistoryDetail, MatchExperience, MatchPreviewResult } from '../../types/diagnosis'
import { JdSectionDetails } from './JdSectionDetails'
import { buildAnalysisHistoryMarkdown, buildResultMarkdown } from './analysisUtils'

afterEach(cleanup)

const match: MatchPreviewResult = {
  matchingScore: 79, summary: '요약', strengths: [], gaps: [], suggestions: [],
  matchedKeywords: [], partialKeywords: [], missingKeywords: [],
  headline: '주요업무 1개 중 1개는 해 본 일이에요',
  responsibilities: [{ item: 'API 운영', verdict: 'DONE', evidence: [], advice: '운영 범위를 적어 보세요.' }],
  requirements: [
    { item: 'Java 경험', status: 'MET', evidence: ['Java로 API를 개발했습니다.'] },
    { item: '주말 근무', status: 'NOT_MET', evidence: [] },
    { item: '운영 경력', status: 'UNKNOWN', evidence: [] },
  ],
  preferred: [{ item: '테스트 자동화', verdict: 'MET', evidence: [] }],
  techStack: { matched: ['Java'], similar: [{ jd: 'JPA', resume: 'MyBatis' }], missing: ['Kafka'] },
}

it.each<MatchExperience>([
  { status: 'BELOW', resumeMonths: 12, requiredMinYears: 2, requiredMaxYears: 3, warning: '이력서에서 확인한 경력이 공고의 최소 경력 2년에 미달합니다.' },
  { status: 'ABOVE', resumeMonths: 48, requiredMinYears: 2, requiredMaxYears: 3, warning: '이력서에서 확인한 경력이 공고의 최대 경력 3년을 초과합니다.' },
  { status: 'UNKNOWN', resumeMonths: null, requiredMinYears: 2, requiredMaxYears: 3, warning: null },
])('AC-06 / AC-07 / TC-13 $status 경력과 항목별 판정을 화면과 Markdown에 표시한다', (experience) => {
  const result = { ...match, experience }
  render(<JdSectionDetails match={result} />)
  const experienceText = experience.warning ?? '경력 조건 판단 불가'
  expect(screen.getByText(experienceText)).toBeVisible()
  if (experience.warning) {
    expect(screen.getByRole('status')).toHaveTextContent(experience.warning)
  } else {
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  }
  for (const label of ['충족', '미충족', '판단 불가']) {
    expect(screen.getByText(`(${label})`, { exact: true })).toBeVisible()
  }
  expect(screen.getByText('Java로 API를 개발했습니다.')).toBeVisible()
  expect(screen.getByText('JPA ↔ MyBatis')).toBeVisible()
  expect(screen.getAllByRole('heading').map(({ textContent }) => textContent)).toEqual([
    '주요업무', '자격요건(필수)', '우대사항', '기술 스택', '일치', '비슷함', '없음',
  ])

  const history: AnalysisHistoryDetail = {
    id: 'history-t3', status: 'SUCCEEDED', createdAt: '2026-12-09T00:00:00Z',
    input: {
      jdInputType: 'TEXT', jdText: '공고', resumeText: '', sourceUrl: null, sourceSite: null, fetchMode: null,
    },
    result: { diagnosis: null, match: result }, failure: null, feedback: null,
  }
  for (const markdown of [buildResultMarkdown(result, undefined), buildAnalysisHistoryMarkdown(history)]) {
    expect(markdown).toContain(`${experienceText}\n\n### 주요업무`)
    expect(markdown).toContain('### 자격요건(필수)\n- Java 경험 (충족)\n  > Java로 API를 개발했습니다.')
    expect(markdown).toContain('### 기술 스택\n\n#### 일치\n- Java\n\n#### 비슷함\n- JPA ↔ MyBatis\n\n#### 없음\n- Kafka')
  }
})
