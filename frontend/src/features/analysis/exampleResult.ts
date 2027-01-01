import type { InterviewQuestion, MatchPreviewResult } from '../../types/diagnosis'

/** 예시 결과 화면에만 쓰는 지어낸 공고와 이력서. 실제 회사나 사람의 자료가 아니고, 서버로 보내지 않는다. */
export const exampleJobTitle = '예시회사 백엔드 개발자 (Java/Spring)'

const skillLine = 'Java, Spring Boot, MySQL, AWS'
const reviewLine = 'GitHub PR로 팀원 코드를 리뷰했습니다.'

export const exampleMatch: MatchPreviewResult = {
  matchingScore: 0, // 적합도 점수는 화면에 표시하지 않는다.
  summary: '예시 결과',
  strengths: ['예약 API를 설계부터 배포까지 맡은 경험이 주요업무와 맞아요.'],
  gaps: ['많은 요청을 처리한 경험은 이력서에서 찾지 못했어요.'],
  suggestions: ['장애를 겪은 뒤 실제로 한 조치가 있으면 원인과 함께 적어 주세요.'],
  matchedKeywords: ['Java', 'Spring Boot', 'MySQL'],
  partialKeywords: [],
  missingKeywords: ['Kubernetes'],
  responsibilities: [
    { item: 'REST API 설계와 개발', verdict: 'DONE', evidence: ['예약 API를 설계하고 배포했습니다.'], advice: '' },
    { item: '동시성과 데이터 정합성', verdict: 'DONE', evidence: ['낙관적 락으로 중복 예약을 막았습니다.'], advice: '' },
    {
      item: '장애 원인 분석과 재발 방지', verdict: 'SIMILAR', evidence: ['배포 후 오류 로그를 확인해 원인을 찾았습니다.'],
      advice: '원인은 있지만 재발 방지 내용이 없어요. 실제로 한 조치가 있으면 함께 적어 주세요.',
    },
    {
      item: '코드 리뷰와 기술 문서', verdict: 'SIMILAR', evidence: [reviewLine],
      advice: '리뷰는 있지만 기술 문서 내용이 없어요. 직접 쓴 문서가 있으면 무엇을 정리했는지 적어 주세요.',
    },
    { item: '대용량 트래픽 처리', verdict: 'NO_EVIDENCE', evidence: [], advice: '' },
  ],
  preferred: [
    { item: 'AWS 배포 경험', verdict: 'MET', evidence: ['EC2에 서비스를 배포했습니다.'] },
    { item: '예약·결제 서비스 경험', verdict: 'PARTIAL', evidence: ['예약 API를 설계하고 배포했습니다.'] },
    { item: 'Kubernetes 운영 경험', verdict: 'NOT_MET', evidence: [] },
  ],
  requirements: [
    { item: 'Java, Spring Boot 개발 경험', status: 'MET', evidence: [skillLine] },
    { item: '관계형 데이터베이스 사용', status: 'MET', evidence: [skillLine] },
    { item: 'Git 협업 경험', status: 'MET', evidence: [reviewLine] },
    { item: '경력 2년 이상', status: 'UNKNOWN', evidence: [] },
  ],
  experience: { resumeMonths: null, requiredMinYears: 2, requiredMaxYears: null, status: 'UNKNOWN', warning: null },
  techStack: { matched: ['Java', 'Spring Boot', 'MySQL'], similar: [], missing: ['Kubernetes'] },
  jdSections: {
    responsibilities: [],
    requirements: [],
    preferred: [],
    techStack: [],
    basics: {
      employmentType: '정규직',
      experience: { text: '2년 이상', minYears: 2, maxYears: null },
      location: '서울',
      deadline: '채용 시까지',
    },
    source: 'HEADING',
  },
}

export const exampleQuestion: InterviewQuestion = {
  question: '많은 요청이 한꺼번에 몰리는 상황을 다뤄 본 적이 있나요?',
  category: 'technical',
  keypoints: '',
  evidence: { type: 'GAP', text: '대용량 트래픽 처리' },
}
