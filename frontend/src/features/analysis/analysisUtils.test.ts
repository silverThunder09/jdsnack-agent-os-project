import { describe, expect, it } from 'vitest'
import type { AnalysisHistoryDetail, MatchPreviewResult } from '../../types/diagnosis'
import { analysisHistoryExportFileName, buildAnalysisHistoryMarkdown, buildResultMarkdown, getAnalysisReadiness, inferJdSourceMetadata } from './analysisUtils'

function history(overrides: Partial<NonNullable<AnalysisHistoryDetail['result']>> = {}): AnalysisHistoryDetail {
  return {
    id: 'history-42',
    status: 'SUCCEEDED',
    createdAt: '2026-07-19T12:00:00Z',
    input: { resumeText: 'resume', jdInputType: 'TEXT', jdText: 'jd', sourceUrl: null, sourceSite: null, fetchMode: null },
    result: { diagnosis: null, match: null, ...overrides },
    failure: null,
    feedback: null,
  }
}

describe('분석 이력 Markdown 내보내기', () => {
  it('현재 결과와 이력에 서버 한 줄 판정, 항목 판정, 인용, 조언을 같은 순서로 내보낸다', () => {
    const match: MatchPreviewResult = {
      matchingScore: 79, summary: '요약', strengths: [], gaps: [], suggestions: [],
      matchedKeywords: [], partialKeywords: [], missingKeywords: [],
      headline: '주요업무 3개 중 1개는 해 본 일이에요',
      responsibilities: [
        { item: 'API 운영', verdict: 'DONE', evidence: ['API를\n운영했습니다.'], advice: '운영 기간을 적어 보세요.' },
        { item: '배포 자동화', verdict: 'SIMILAR', evidence: ['빌드를 자동화했습니다.'], advice: '배포 범위를 적어 보세요.' },
        { item: '보안 점검', verdict: 'NO_EVIDENCE', evidence: [], advice: '점검 경험이 있다면 적어 보세요.' },
      ],
      preferred: [
        { item: 'Java', verdict: 'MET', evidence: ['Java를 사용했습니다.'] },
        { item: 'CI/CD', verdict: 'PARTIAL', evidence: ['빌드를 자동화했습니다.'] },
        { item: 'Kafka', verdict: 'NOT_MET', evidence: [] },
      ],
    }
    for (const markdown of [buildResultMarkdown(match, undefined), buildAnalysisHistoryMarkdown(history({ match }))]) {
      expect(markdown).toContain('## JD 적합도 점수: 79점')
      expect(markdown).not.toMatch(/합격 가능성|%/)
      expect(markdown).toContain([
        match.headline, '', '### 주요업무', '- API 운영 (해 봤음)', '  > API를 운영했습니다.', '  - 운영 기간을 적어 보세요.',
        '- 배포 자동화 (비슷함)', '  > 빌드를 자동화했습니다.', '  - 배포 범위를 적어 보세요.',
        '- 보안 점검 (근거 없음)', '  - 점검 경험이 있다면 적어 보세요.', '', '### 우대사항',
        '- Java (있음)', '  > Java를 사용했습니다.', '- CI/CD (일부)', '  > 빌드를 자동화했습니다.', '- Kafka (없음)',
      ].join('\n'))
    }

    const noItems = buildResultMarkdown({ ...match, headline: '공고에서 확인할 수 있는 주요업무가 없어요.', responsibilities: [], preferred: [] }, undefined)
    expect(noItems).toContain('공고에서 확인할 수 있는 주요업무가 없어요.')
    expect(noItems).not.toContain('### 주요업무')
    expect(noItems).not.toContain('### 우대사항')
  })

  it('현재 결과와 이력의 Markdown에 공고 섹션을 같은 순서로 표시한다', () => {
    const match: MatchPreviewResult = {
      matchingScore: 79, summary: '요약', strengths: ['강점'], gaps: ['보완'], suggestions: ['제안'],
      matchedKeywords: [], partialKeywords: [], missingKeywords: ['Kubernetes'],
      jdSections: {
        responsibilities: ['API 운영'], requirements: ['Java 경험'], preferred: [],
        techStack: ['PostgreSQL'], source: 'MIXED',
        basics: { employmentType: '정규직', experience: { text: '5년 이상', minYears: 5, maxYears: null }, location: '서울', deadline: null },
      },
    }
    for (const markdown of [buildResultMarkdown(match, undefined), buildAnalysisHistoryMarkdown(history({ match }))]) {
      expect(markdown).toContain([
        '### 주요업무', '- API 운영', '',
        '### 자격요건(필수)', '- Java 경험', '',
        '### 기술 스택', '- PostgreSQL', '',
        '### 기본 조건', '- 고용형태: 정규직', '- 경력 조건: 5년 이상', '- 근무지: 서울', '- 마감일: 공고에 없음',
      ].join('\n'))
      expect(markdown).toContain('### 누락 키워드\n- Kubernetes')
      expect(markdown).not.toContain('### 우대사항')
    }
    const legacy = { ...match, jdSections: undefined }
    expect(buildResultMarkdown(legacy, undefined)).not.toContain('### 기본 조건')
    expect(buildAnalysisHistoryMarkdown(history({ match: legacy }))).not.toContain('### 기본 조건')
  })

  it('저장된 diagnosis만 포함하고 없는 match 섹션은 생략한다', () => {
    const markdown = buildAnalysisHistoryMarkdown(history({
      diagnosis: { score: 84, summary: '진단 요약', strengths: ['강점'], improvements: ['개선점'], sourceText: '원문' },
    }))

    expect(markdown).toContain('## 이력서 진단 점수: 84점')
    expect(markdown).toContain('- 강점')
    expect(markdown).not.toContain('JD 적합도')
    expect(markdown).not.toContain('원문')
  })

  it('diagnosis와 match 결과를 포함하고 저장되지 않은 옵션은 포함하지 않는다', () => {
    const markdown = buildAnalysisHistoryMarkdown(history({
      diagnosis: { score: 84, summary: '진단 요약', strengths: [], improvements: [], sourceText: 'resume' },
      match: {
        matchingScore: 79,
        summary: '적합도 요약',
        strengths: [], gaps: [], suggestions: [],
        matchedKeywords: ['Spring Boot'], partialKeywords: [], missingKeywords: ['Kubernetes'],
      },
    }))

    expect(markdown).toContain('## JD 적합도 점수: 79점')
    expect(markdown).toContain('- Spring Boot')
    expect(markdown).not.toContain('ATS')
    expect(markdown).not.toContain('문장 첨삭')
  })

  it('파일명에 이력 ID와 생성일을 포함한다', () => {
    expect(analysisHistoryExportFileName(history())).toBe('jdsnack-분석결과-history-42-20260719.md')
  })

  it('진행 중·실패·결과 없음 이력은 빈 리포트를 만든다', () => {
    expect(buildAnalysisHistoryMarkdown({ ...history(), status: 'RUNNING' })).toBe('')
    expect(buildAnalysisHistoryMarkdown({ ...history(), status: 'FAILED' })).toBe('')
    expect(buildAnalysisHistoryMarkdown(history())).toBe('')
  })
})

describe('JD 출처 메타데이터', () => {
  it('원티드 숫자형 공고 URL만 WANTED_URL과 wanted로 판별한다', () => {
    expect(inferJdSourceMetadata('https://www.wanted.co.kr/wd/400228?utm_source=share')).toEqual({
      inputType: 'WANTED_URL',
      sourceSite: 'wanted',
    })
    expect(inferJdSourceMetadata('https://www.wanted.co.kr/wdlist')).toEqual({
      inputType: 'TEXT',
      sourceSite: null,
    })
    expect(inferJdSourceMetadata('https://wanted.co.kr.evil.example/wd/400228')).toEqual({
      inputType: 'TEXT',
      sourceSite: null,
    })
  })
  it('잡코리아 URL을 JOBKOREA_URL과 jobkorea로 식별한다', () => {
    expect(inferJdSourceMetadata('https://www.jobkorea.co.kr/Recruit/GI_Read/777777')).toEqual({
      inputType: 'JOBKOREA_URL',
      sourceSite: 'jobkorea',
    })
  })

  it('사람인 URL을 기존 SARAMIN_URL 계약으로 유지한다', () => {
    expect(inferJdSourceMetadata('https://www.saramin.co.kr/zf_user/jobs/view?rec_idx=123')).toEqual({
      inputType: 'SARAMIN_URL',
      sourceSite: 'saramin',
    })
  })

  it.each([
    ['https://m.saramin.co.kr/job-search/view?rec_idx=123&utm_source=share', 'SARAMIN_URL', 'saramin'],
    ['https://m.jobkorea.co.kr/Recruit/GI_Read/777777', 'JOBKOREA_URL', 'jobkorea'],
  ])('AC-06 / TC-09 모바일 상세 주소 %s의 출처를 식별한다', (url, inputType, sourceSite) => {
    expect(inferJdSourceMetadata(url)).toEqual({ inputType, sourceSite })
  })

  it.each([
    'https://m.saramin.co.kr/job-search/view?rec_idx=0',
    'https://m.jobkorea.co.kr/Recruit/GI_Read/abc',
  ])('AC-05 / TC-08 상세 공고 ID가 잘못된 %s를 공고 출처로 분류하지 않는다', (url) => {
    expect(inferJdSourceMetadata(url)).toEqual({ inputType: 'TEXT', sourceSite: null })
  })

  it('지원하지 않는 링크나 직접 입력은 URL 출처로 가장하지 않는다', () => {
    expect(inferJdSourceMetadata('https://example.com/jobs/backend')).toEqual({
      inputType: 'TEXT',
      sourceSite: null,
    })
    expect(inferJdSourceMetadata('')).toEqual({ inputType: 'TEXT', sourceSite: null })
  })
})

describe('분석 입력 준비 상태', () => {
  it('JD와 이력서의 검증 결과를 각각 제공한다', () => {
    const validJd = 'Spring Boot 기반 백엔드 API 개발과 테스트 자동화 경험을 요구하는 채용 공고입니다.'
    expect(getAnalysisReadiness({ resumeFile: null, resumeText: '', jdText: '' })).toEqual({
      resume: '이력서 파일을 올리거나 내용을 입력해 주세요.',
      jd: 'JD 내용을 입력해주세요.',
    })
    expect(getAnalysisReadiness({ resumeFile: new File(['resume'], 'resume.pdf'), jdText: validJd })).toEqual({
      resume: null,
      jd: null,
    })
  })
})
