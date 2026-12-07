import { describe, expect, it } from 'vitest'
import type { AnalysisHistoryDetail } from '../../types/diagnosis'
import { analysisHistoryExportFileName, buildAnalysisHistoryMarkdown, buildResultMarkdown, getAnalysisReadiness, inferJdSourceMetadata, matchGapItems } from './analysisUtils'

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

describe('JD 적합도 Gap 보강 내보내기 (TC-306-01, TC-306-02)', () => {
  const baseMatch = {
    matchingScore: 70,
    summary: '요약',
    strengths: [],
    gaps: ['배포 근거가 약합니다.', 'Kafka 경험이 보이지 않습니다.'],
    suggestions: [],
    matchedKeywords: [],
    partialKeywords: [],
    missingKeywords: [],
  }
  const gapDetails = [
    { jdEvidence: 'CI/CD 운영 경험', rewriteExamples: ['GitHub Actions로 배포를 자동화했습니다.'], improvementAdvice: null },
    { jdEvidence: 'Kafka 기반 이벤트 처리', rewriteExamples: [], improvementAdvice: '실제 경험을 확인해 보강하세요.' },
  ]
  const options = { jdMatch: true, ats: false, sentence: false, keyword: false }

  it('결과 내보내기에 Gap별 JD 근거, 수정 예시, 보강 방법 안내를 포함한다', () => {
    const markdown = buildResultMarkdown({ ...baseMatch, gapDetails }, undefined, undefined, options)

    expect(markdown).toContain('- 배포 근거가 약합니다.\n  - JD 근거: CI/CD 운영 경험\n  - 이력서 수정 예시: GitHub Actions로 배포를 자동화했습니다.')
    expect(markdown).toContain('- Kafka 경험이 보이지 않습니다.\n  - JD 근거: Kafka 기반 이벤트 처리\n  - 이력서에 관련 경험이 없음: 보강 방법 제안: 실제 경험을 확인해 보강하세요.')
  })

  it('gapDetails가 없는 과거 이력은 기존 Gap 문구만 내보낸다', () => {
    const markdown = buildAnalysisHistoryMarkdown(history({ match: baseMatch }))

    expect(markdown).toContain('### Gap\n- 배포 근거가 약합니다.\n- Kafka 경험이 보이지 않습니다.\n')
    expect(markdown).not.toContain('JD 근거')
  })

  it('저장된 이력에 gapDetails가 있으면 이력 내보내기에도 포함한다', () => {
    const markdown = buildAnalysisHistoryMarkdown(history({ match: { ...baseMatch, gapDetails } }))

    expect(markdown).toContain('  - JD 근거: CI/CD 운영 경험')
  })

  it('gaps와 개수가 다르거나 형식이 맞지 않는 gapDetails는 무시한다', () => {
    expect(matchGapItems({ gaps: baseMatch.gaps, gapDetails: [gapDetails[0]] }).every((item) => item.detail === null)).toBe(true)
    expect(matchGapItems({ gaps: ['a'], gapDetails: [{ jdEvidence: '', rewriteExamples: [], improvementAdvice: null }] })[0].detail).toBeNull()
    expect(matchGapItems({ gaps: ['a'], gapDetails: null })).toEqual([{ gap: 'a', detail: null }])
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

  it('지원하지 않는 링크나 직접 입력은 URL 출처로 가장하지 않는다', () => {
    expect(inferJdSourceMetadata('https://example.com/jobs/backend')).toEqual({
      inputType: 'TEXT',
      sourceSite: null,
    })
    expect(inferJdSourceMetadata('')).toEqual({ inputType: 'TEXT', sourceSite: null })
  })
})

describe('분석 입력 준비 상태', () => {
  it('JD, 이력서, 분석 옵션의 검증 결과를 각각 제공한다', () => {
    const validJd = 'Spring Boot 기반 백엔드 API 개발과 테스트 자동화 경험을 요구하는 채용 공고입니다.'
    expect(getAnalysisReadiness({ resumeFile: null, resumeText: '', jdText: '', selectedOptionCount: 0 })).toEqual({
      resume: '이력서 파일을 업로드해 주세요.',
      jd: 'JD 내용을 입력해주세요.',
      options: '분석 항목을 1개 이상 선택해 주세요.',
    })
    expect(getAnalysisReadiness({ resumeFile: new File(['resume'], 'resume.pdf'), jdText: validJd, selectedOptionCount: 1 })).toEqual({
      resume: null,
      jd: null,
      options: null,
    })
  })
})
