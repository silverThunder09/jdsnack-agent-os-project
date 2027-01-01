import { describe, expect, it } from 'vitest'
import type { MatchPreviewResult } from '../../types/diagnosis'
import { buildResultMarkdown, getAnalysisReadiness, inferJdSourceMetadata } from './analysisUtils'

describe('현재 결과 Markdown 내보내기 (AC-02 / TC-02)', () => {
  it('현재 결과에 서버 한 줄 판정, 항목 판정, 인용, 조언을 같은 순서로 내보낸다', () => {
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
    const markdown = buildResultMarkdown(match, undefined)
    expect(markdown.startsWith('# JDSnack 분석 결과\n\n> 생성형 AI(Google Gemini)가 만든 내용이 들어 있습니다.\n\n')).toBe(true)
    expect(markdown).toContain('## JD 적합도 점수: 79점')
    expect(markdown).not.toMatch(/합격 가능성|%/)
    expect(markdown).toContain([
      match.headline, '', '### 주요업무', '- API 운영 (해 봤음)', '  > API를 운영했습니다.', '  - 운영 기간을 적어 보세요.',
      '- 배포 자동화 (보완 필요)', '  > 빌드를 자동화했습니다.', '  - 배포 범위를 적어 보세요.',
      '- 보안 점검 (근거 없음)', '  - 점검 경험이 있다면 적어 보세요.', '', '### 우대사항',
      '- Java (해 봤음)', '  > Java를 사용했습니다.', '- CI/CD (보완 필요)', '  > 빌드를 자동화했습니다.', '- Kafka (근거 없음)',
    ].join('\n'))

    const noItems = buildResultMarkdown({ ...match, headline: '공고에서 확인할 수 있는 주요업무가 없어요.', responsibilities: [], preferred: [] }, undefined)
    expect(noItems).toContain('공고에서 확인할 수 있는 주요업무가 없어요.')
    expect(noItems).not.toContain('### 주요업무')
    expect(noItems).not.toContain('### 우대사항')
  })

  it('현재 결과의 Markdown에 공고 섹션을 같은 순서로 표시한다', () => {
    const match: MatchPreviewResult = {
      matchingScore: 79, summary: '요약', strengths: ['강점'], gaps: ['보완'], suggestions: ['제안'],
      matchedKeywords: [], partialKeywords: [], missingKeywords: ['Kubernetes'],
      jdSections: {
        responsibilities: ['API 운영'], requirements: ['Java 경험'], preferred: [],
        techStack: ['PostgreSQL'], source: 'MIXED',
        basics: { employmentType: '정규직', experience: { text: '5년 이상', minYears: 5, maxYears: null }, location: '서울', deadline: null },
      },
    }
    const markdown = buildResultMarkdown(match, undefined)
    expect(markdown).toContain([
      '### 주요업무', '- API 운영', '',
      '### 자격요건(필수)', '- Java 경험', '',
      '### 기술 스택', '- PostgreSQL', '',
      '### 기본 조건', '- 고용형태: 정규직', '- 경력 조건: 5년 이상', '- 근무지: 서울', '- 마감일: 공고에 없음',
    ].join('\n'))
    expect(markdown).toContain('### 누락 키워드\n- Kubernetes')
    expect(markdown).not.toContain('### 우대사항')
    const legacy = { ...match, jdSections: undefined }
    expect(buildResultMarkdown(legacy, undefined)).not.toContain('### 기본 조건')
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
