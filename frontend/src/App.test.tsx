import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { buildResultMarkdown } from './features/analysis/analysisUtils'

const validJdText =
  'Spring Boot 기반 REST API 개발과 운영 경험이 필요하며, 테스트 자동화와 협업 경험을 중요하게 봅니다.'
const resumeSourceText =
  'Spring Boot 기반 서비스 설계와 운영, 테스트 자동화, 협업 개선 경험이 있습니다.'

function mockJsonResponse(payload: unknown) {
  return { ok: true, json: async () => payload } as Response
}

function authSessionPayload() {
  return mockJsonResponse({
    success: true,
    data: {
      authenticated: true,
      user: { id: 'user-1', email: 'user@example.com', displayName: '테스트 사용자' },
    },
  })
}

function unauthenticatedSessionPayload() {
  return mockJsonResponse({
    success: true,
    data: {
      authenticated: false,
      user: null,
    },
  })
}

function makeResumeFile() {
  return new File([resumeSourceText], 'resume.pdf', { type: 'application/pdf' })
}

function matchResult() {
  return {
    matchingScore: 79,
    summary: 'JD 적합도 요약입니다.',
    strengths: ['Spring Boot 운영 경험이 JD와 맞습니다.'],
    gaps: ['테스트 자동화 사례를 더 드러내면 좋습니다.'],
    suggestions: ['협업 개선 사례를 한 줄 더 보강해 보세요.'],
    matchedKeywords: ['Spring Boot', 'REST API'],
    partialKeywords: [],
    missingKeywords: ['Kubernetes'],
  }
}

function atsResult() {
  return {
    atsScore: 72,
    summary: 'ATS 진단 요약입니다.',
    strengths: ['연락처 단서가 확인됩니다.'],
    risks: ['Kubernetes 키워드가 누락되었습니다.'],
    suggestions: ['Kubernetes 경험과 성과를 추가해 보세요.'],
    matchedKeywords: ['Spring Boot'],
    missingKeywords: ['Kubernetes'],
    formatChecks: [{ label: '연락처 단서', passed: true, message: '연락처가 확인됩니다.' }],
  }
}

const edits = [{
  original: 'Spring Boot 기반 API를 개발했습니다.',
  improved: 'Spring Boot REST API를 설계하고 테스트 자동화로 배포 안정성을 높였습니다.',
  reason: 'JD 핵심 역량과 성과를 구체적으로 연결했습니다.',
}]

function analysisPayload(options = { match: true, ats: true, sentence: true }, sentenceEdits = edits) {
  return mockJsonResponse({
    success: true,
    data: {
      resumeText: resumeSourceText,
      match: options.match ? { result: matchResult(), error: null } : null,
      ats: options.ats ? { result: atsResult(), error: null } : null,
      sentence: options.sentence ? { result: { edits: sentenceEdits }, error: null } : null,
    },
  })
}

function historyListPayload() {
  return mockJsonResponse({
    success: true,
    data: [{
      id: 'history-1',
      status: 'SUCCEEDED',
      createdAt: '2026-07-19T12:00:00Z',
      jdLabel: '직접 입력 JD',
      jdSourceUrl: null,
      summary: '저장된 분석 요약입니다.',
    }],
  })
}

async function fillJd(user: ReturnType<typeof userEvent.setup>, text = validJdText) {
  await user.click(screen.getByRole('tab', { name: 'JD 내용 붙여넣기' }))
  await user.type(screen.getByLabelText('JD 내용 붙여넣기'), text)
}

async function goToResumeStep(user: ReturnType<typeof userEvent.setup>) {
  await fillJd(user)
  await user.click(screen.getByRole('button', { name: '다음 →' }))
}

/** JD 입력 → 이력서 업로드를 거쳐 3단계(분석 항목·최종 확인)까지 이동한다. */
async function fillJdAndResume(user: ReturnType<typeof userEvent.setup>) {
  await goToResumeStep(user)
  await user.upload(screen.getByLabelText('파일 선택'), makeResumeFile())
  await user.click(screen.getByRole('button', { name: '다음 →' }))
}

function currentStepLabel() {
  const stepper = screen.getByRole('navigation', { name: '분석 단계' })
  return stepper.querySelector('[aria-current="step"]')?.textContent ?? ''
}

async function renderAuthenticatedApp() {
  render(<App />)
  await screen.findByRole('heading', { name: '새로운 분석 시작' })
}

describe('새로운 분석 시작 페이지', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(authSessionPayload())
    window.localStorage.clear()
    window.history.replaceState({}, '', '/?auth=success')
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    window.history.replaceState({}, '', '/')
  })

  it('셸·사이드바·새 분석 페이지가 렌더링된다', async () => {
    await renderAuthenticatedApp()

    expect(screen.getByLabelText('주요 내비게이션')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '홈' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '모의 면접' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '새로운 분석 시작' })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: '분석 단계' })).toBeInTheDocument()
    expect(currentStepLabel()).toContain('채용 공고 입력')
    expect(screen.getByRole('button', { name: '다음 →' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '분석 시작하기 →' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '← 이전' })).not.toBeInTheDocument()
  })

  it('개발용 품질 프로토타입은 명시적인 쿼리에서만 앱 대신 렌더링된다', () => {
    window.history.replaceState({}, '', '/?prototype=analysis-quality&variant=B')

    render(<App />)

    expect(screen.getByLabelText('품질 점수 프로토타입 변형 선택')).toBeInTheDocument()
    expect(screen.getByText('일부 확인 필요')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '새로운 분석 시작' })).not.toBeInTheDocument()
  })

  it('비로그인 사용자는 공개 홈과 로그인 CTA만 보고 보호 기능은 사용할 수 없다', async () => {
    vi.mocked(globalThis.fetch).mockReset().mockResolvedValueOnce(unauthenticatedSessionPayload())
    window.history.replaceState({}, '', '/')

    render(<App />)

    expect(await screen.findByRole('heading', { name: /합격을 위한/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '로그인' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '로그인하고 분석 시작하기' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '모의 면접' })).toBeDisabled()
    expect(screen.queryByRole('heading', { name: '새로운 분석 시작' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('채용 공고 URL')).not.toBeInTheDocument()
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/auth/session', expect.objectContaining({ credentials: 'include' }))
  })

  it('사이드바 로고는 홈으로 이동하고 상단 로고는 표시하지 않는다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()

    await user.click(screen.getByRole('button', { name: '모의 면접' }))
    expect(screen.getByRole('heading', { name: /현재 이력서와 JD 맥락/ })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'JDSnack 홈' }))
    expect(screen.getByRole('heading', { name: '새로운 분석 시작' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'JDSnack 홈' })).not.toBeInTheDocument()
  })

  it('분석 내역 메뉴에서 최신 이력 목록을 불러온다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(historyListPayload())

    await renderAuthenticatedApp()
    await user.click(screen.getByRole('button', { name: '분석 내역' }))

    expect(await screen.findByRole('heading', { name: '지난 분석을 다시 확인하세요' })).toBeInTheDocument()
    expect(screen.getByText('저장된 분석 요약입니다.')).toBeInTheDocument()
    expect(globalThis.fetch).toHaveBeenLastCalledWith('/api/analysis-histories', expect.objectContaining({ credentials: 'include' }))
  })

  it('분석 내역은 활성화하고 목업 메뉴는 제거하며 계정 목업 영역은 표시하지 않는다', async () => {
    await renderAuthenticatedApp()

    expect(screen.getByRole('button', { name: '분석 내역' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: '템플릿' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '키워드 사전' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '요금제' })).toBeDisabled()
    expect(screen.queryByText('김현준')).not.toBeInTheDocument()
    expect(screen.queryByText('hyunjun.kim@example.com')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('계정 정보')).not.toBeInTheDocument()
    expect(screen.queryByText('프로 플랜')).not.toBeInTheDocument()
  })

  it('JD 탭 전환·글자수·이력서 업로드 칩이 동작한다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()

    expect(screen.getByLabelText('채용 공고 URL')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'JD 내용 붙여넣기' }))
    const jdArea = screen.getByLabelText('JD 내용 붙여넣기')
    await user.type(jdArea, '백엔드')
    expect(screen.getByText('3 / 10,000')).toBeInTheDocument()
    await user.clear(jdArea)
    await user.type(jdArea, validJdText)
    await user.click(screen.getByRole('button', { name: '다음 →' }))

    await user.upload(screen.getByLabelText('파일 선택'), makeResumeFile())
    expect(screen.getByText('resume.pdf')).toBeInTheDocument()
  })

  it('기존 이력서 텍스트를 직접 입력할 수 있다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()
    await goToResumeStep(user)

    await user.click(screen.getByRole('tab', { name: '텍스트 입력' }))
    await user.type(screen.getByLabelText('이력서 내용'), resumeSourceText)

    expect(screen.getByLabelText('이력서 내용')).toHaveValue(resumeSourceText)
    expect(screen.getByText(`${resumeSourceText.length} / 10,000`)).toBeInTheDocument()
  })

  it('ATS 분석과 키워드 분석·문장 첨삭은 선택 가능하고 준비중 태그가 표시되지 않는다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()
    await fillJdAndResume(user)

    expect(screen.getByText('JD 적합도')).toBeInTheDocument()
    expect(screen.getByText('ATS 분석')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /문장 첨삭/ })).toBeEnabled()
    expect(screen.getByText('키워드 분석')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /ATS 분석/ })).toBeEnabled()
    expect(screen.queryByText('준비중')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /맞춤 첨삭/ })).not.toBeInTheDocument()
    for (const item of ['이력서 관리', '요금제']) {
      expect(screen.getByRole('button', { name: item })).toBeDisabled()
    }
  })

  it('분석 시작하기는 JD 적합도와 ATS 결과 패널을 보여준다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(analysisPayload())

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.click(screen.getByRole('button', { name: '분석 시작하기 →' }))

    expect(await screen.findByText('79점')).toBeInTheDocument()
    expect(globalThis.fetch).toHaveBeenCalledTimes(2)
    expect(globalThis.fetch).toHaveBeenLastCalledWith('/api/analysis', expect.objectContaining({
      method: 'POST',
      body: expect.any(FormData),
    }))

    expect(await screen.findByText('72점')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'AI 분석 품질' })).not.toBeInTheDocument()
    expect(screen.getByText('ATS 진단 요약입니다.')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'ATS 키워드' })).toHaveTextContent('Spring Boot')
    expect(screen.getByRole('region', { name: 'ATS 키워드' })).toHaveTextContent('Kubernetes')
    expect(await screen.findByText('Spring Boot 운영 경험이 JD와 맞습니다.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '분석이 완료되었습니다' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: '분석 진행 상태' })).toHaveAttribute('aria-busy', 'false')
    expect(screen.getByRole('region', { name: 'ATS 키워드' })).toHaveTextContent('Kubernetes')
    expect(await screen.findByText('Spring Boot REST API를 설계하고 테스트 자동화로 배포 안정성을 높였습니다.')).toBeInTheDocument()
    expect(screen.getByText('해당 키워드가 없습니다.')).toBeInTheDocument()
    expect(screen.queryByText('준비 중인 분석입니다')).not.toBeInTheDocument()
  })

  it('quota 초과 시 결과 없이 남은 횟수와 초기화 시각을 표시한다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        json: async () => ({
          success: false,
          data: null,
          error: {
            code: 'AI_QUOTA_EXCEEDED',
            message: '오늘 사용할 수 있는 AI 분석 횟수를 초과했습니다.',
            metadata: { limit: 20, remaining: 0, resetAt: '2026-09-18T00:00:00+09:00' },
          },
          timestamp: '',
        }),
      } as Response)

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.click(screen.getByRole('button', { name: '분석 시작하기 →' }))

    expect(await screen.findByText(/남은 횟수: 0\/20회/)).toBeInTheDocument()
    expect(screen.getByText(/다음 이용 가능 시각/)).toBeInTheDocument()
    expect(screen.queryByText('분석 결과를 분석 내역에 저장하지 못했습니다.')).not.toBeInTheDocument()
    expect(globalThis.fetch).toHaveBeenLastCalledWith('/api/analysis', expect.objectContaining({ body: expect.any(FormData) }))
    expect(screen.queryByRole('button', { name: '내보내기' })).not.toBeInTheDocument()
  })

  it('키워드만 선택해도 매칭을 호출하고 JD 적합도 패널 없이 키워드 결과를 보여준다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(analysisPayload({ match: true, ats: false, sentence: false }))

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.click(screen.getByRole('checkbox', { name: /JD 적합도/ }))
    await user.click(screen.getByRole('checkbox', { name: /ATS 분석/ }))
    await user.click(screen.getByRole('checkbox', { name: /문장 첨삭/ }))
    await user.click(screen.getByRole('button', { name: '분석 시작하기 →' }))

    expect(await screen.findByRole('heading', { name: '키워드 분석' })).toBeInTheDocument()
    expect(screen.getByText('Spring Boot', { selector: 'li' })).toBeInTheDocument()
    expect(screen.queryByText('79점')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'JD 적합도' })).not.toBeInTheDocument()
    expect(globalThis.fetch).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: '내보내기' })).toBeInTheDocument()
  })

  it('문장 첨삭만 선택하면 Before→After 결과를 보여준다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(analysisPayload({ match: false, ats: false, sentence: true }))

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.click(screen.getByRole('checkbox', { name: /JD 적합도/ }))
    await user.click(screen.getByRole('checkbox', { name: /키워드 분석/ }))
    await user.click(screen.getByRole('checkbox', { name: /ATS 분석/ }))
    await user.click(screen.getByRole('button', { name: '분석 시작하기 →' }))

    expect(await screen.findByRole('heading', { name: '문장 첨삭' })).toBeInTheDocument()
    expect(screen.getByText('Spring Boot 기반 API를 개발했습니다.')).toBeInTheDocument()
    expect(screen.getByText('Spring Boot REST API를 설계하고 테스트 자동화로 배포 안정성을 높였습니다.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'JD 적합도' })).not.toBeInTheDocument()
    expect(globalThis.fetch).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('button', { name: '내보내기' })).toBeInTheDocument()
  })

  it('문장 첨삭 결과가 비어 있으면 빈 상태를 표시한다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(analysisPayload(undefined, []))

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.click(screen.getByRole('button', { name: '분석 시작하기 →' }))

    expect(await screen.findByText('첨삭할 문장이 없습니다.')).toBeInTheDocument()
  })

  it('필수 입력이 없으면 분석 시작 버튼이 비활성화되어 실행되지 않는다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()

    // JD만 입력하고 이력서 파일은 올리지 않음
    await goToResumeStep(user)
    await user.click(screen.getByRole('button', { name: '다음 →' }))

    expect(screen.getByRole('alert')).toHaveTextContent('이력서 파일을 업로드해 주세요.')
    expect(currentStepLabel()).toContain('이력서 입력')
    expect(screen.queryByRole('button', { name: '분석 시작하기 →' })).not.toBeInTheDocument()
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  })

  it('짧은 JD는 파일이 있어도 분석 시작을 막고 업로드를 호출하지 않는다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()

    await fillJd(user, '짧은 JD')
    await user.click(screen.getByRole('button', { name: '다음 →' }))

    expect(screen.getByRole('alert')).toHaveTextContent('JD 내용이 너무 짧습니다. 핵심 자격요건이 드러나도록 더 입력해주세요.')
    expect(currentStepLabel()).toContain('채용 공고 입력')
    expect(screen.queryByLabelText('파일 선택')).not.toBeInTheDocument()
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  })

  it('분석 항목을 모두 해제하면 시작 버튼과 호출을 막는다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()

    await fillJdAndResume(user)
    for (const checkbox of screen.getAllByRole('checkbox')) {
      await user.click(checkbox)
    }

    expect(screen.getByRole('button', { name: '분석 시작하기 →' })).toBeDisabled()
    expect(screen.getByText('분석 항목을 1개 이상 선택해 주세요.')).toBeInTheDocument()
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  })

  it('분석 후 모의 면접 뷰에서 질문을 생성한다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(analysisPayload())
      .mockResolvedValueOnce(
        mockJsonResponse({
          success: true,
          data: {
            questions: [
              {
                question: '장애 대응 경험을 설명해 주세요.',
                category: 'experience',
                keypoints: '상황, 역할, 조치, 결과를 말해 주세요.',
              },
            ],
            strategy: '기술 선택 이유와 검증 방식을 함께 설명하세요.',
            summary: '질문 세트를 만들었습니다.',
          },
        }),
      )

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.click(screen.getByRole('button', { name: '분석 시작하기 →' }))
    await screen.findByText('79점')

    await user.click(screen.getByRole('button', { name: '모의 면접' }))
    await user.type(screen.getByLabelText('대상 직무'), '백엔드 개발자')
    await user.click(screen.getByRole('button', { name: '면접 질문 생성' }))

    expect(await screen.findByText('장애 대응 경험을 설명해 주세요.')).toBeInTheDocument()
    expect(screen.getByText('기술 선택 이유와 검증 방식을 함께 설명하세요.')).toBeInTheDocument()
  })

  it('분석 결과에서 면접 질문을 준비하면 Gap·누락 키워드를 보내고 근거를 표시한다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(analysisPayload())
      .mockResolvedValueOnce(
        mockJsonResponse({
          success: true,
          data: {
            questions: [
              {
                question: 'Kubernetes 운영 경험이 있나요?',
                category: 'technical',
                keypoints: '인접 경험과 학습 계획을 말하세요.',
                evidence: { type: 'MISSING_KEYWORD', text: 'Kubernetes' },
              },
              {
                question: '테스트 자동화 사례를 설명해 주세요.',
                category: 'technical',
                keypoints: '도입 범위와 효과를 말하세요.',
                evidence: { type: 'GAP', text: '테스트 자동화 사례를 더 드러내면 좋습니다.' },
              },
              {
                question: '협업 개선 경험을 설명해 주세요.',
                category: 'behavioral',
                keypoints: '상황과 결과를 말하세요.',
              },
            ],
            strategy: 'Gap 질문부터 준비하세요.',
            summary: '분석 근거 기반 질문입니다.',
          },
        }),
      )

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.click(screen.getByRole('button', { name: '분석 시작하기 →' }))
    await screen.findByText('79점')

    await user.click(screen.getByRole('button', { name: '면접 질문 준비' }))
    expect(screen.getByText(/Gap 1개 · 누락 키워드 1개 반영/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '면접 질문 생성' }))

    expect(await screen.findByText('Kubernetes 운영 경험이 있나요?')).toBeInTheDocument()
    const interviewCall = vi.mocked(globalThis.fetch).mock.calls.find(([url]) => String(url).includes('/api/interview/preview'))
    const body = JSON.parse(String(interviewCall?.[1]?.body))
    expect(body.analysisContext).toEqual({
      gaps: ['테스트 자동화 사례를 더 드러내면 좋습니다.'],
      missingKeywords: ['Kubernetes'],
    })

    const headings = screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)
    expect(headings.indexOf('Kubernetes 운영 경험이 있나요?')).toBeLessThan(headings.indexOf('협업 개선 경험을 설명해 주세요.'))
    expect(screen.getByText('누락 키워드')).toBeInTheDocument()
    expect(screen.getByText('Gap 근거')).toBeInTheDocument()
    expect(screen.getAllByText('답변 포인트')).toHaveLength(3)
    expect(screen.getByText('상황과 결과를 말하세요.')).toBeInTheDocument()
  })

  it('JD 적합도 결과가 없으면 분석 근거 없이 기존 방식으로 면접 질문을 생성한다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(analysisPayload({ match: false, ats: true, sentence: true }))
      .mockResolvedValueOnce(
        mockJsonResponse({
          success: true,
          data: {
            questions: [
              { question: '장애 대응 경험을 설명해 주세요.', category: 'experience', keypoints: '상황과 결과를 말하세요.' },
            ],
            strategy: '경험 중심으로 준비하세요.',
            summary: '질문 세트를 만들었습니다.',
          },
        }),
      )

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.click(screen.getByRole('button', { name: '분석 시작하기 →' }))
    await screen.findByText('72점')

    await user.click(screen.getByRole('button', { name: '모의 면접' }))
    expect(screen.getByText(/없음 \(이력서·JD 기준으로 생성\)/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '면접 질문 생성' }))

    expect(await screen.findByText('장애 대응 경험을 설명해 주세요.')).toBeInTheDocument()
    const interviewCall = vi.mocked(globalThis.fetch).mock.calls.find(([url]) => String(url).includes('/api/interview/preview'))
    expect(JSON.parse(String(interviewCall?.[1]?.body))).not.toHaveProperty('analysisContext')
    expect(screen.getByText('답변 포인트')).toBeInTheDocument()
    expect(screen.queryByText('Gap 근거')).not.toBeInTheDocument()
  })

  it('결과를 마크다운으로 내보내고 인쇄할 수 있다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(analysisPayload())
    const createObjectURL = vi.fn(() => 'blob:mock')
    URL.createObjectURL = createObjectURL
    URL.revokeObjectURL = vi.fn()
    const printSpy = vi.fn()
    window.print = printSpy

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.click(screen.getByRole('button', { name: '분석 시작하기 →' }))
    await screen.findByText('79점')

    await user.click(screen.getByRole('button', { name: '내보내기' }))
    expect(createObjectURL).toHaveBeenCalled()
    const markdown = buildResultMarkdown(
      undefined,
      undefined,
      {
        atsScore: 72,
        summary: 'ATS 진단 요약입니다.',
        strengths: [],
        risks: [],
        suggestions: ['Kubernetes 경험과 성과를 추가해 보세요.'],
        matchedKeywords: ['Spring Boot'],
        missingKeywords: ['Kubernetes'],
        formatChecks: [],
      },
      { jdMatch: false, ats: true, sentence: false, keyword: false },
    )
    expect(markdown).toContain('### 매칭 키워드')
    expect(markdown).toContain('- Spring Boot')

    await user.click(screen.getByRole('button', { name: '인쇄' }))
    expect(printSpy).toHaveBeenCalled()
  })

  it('JD 입력은 새로고침 후 복원되지 않는다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()
    await user.click(screen.getByRole('tab', { name: 'JD 내용 붙여넣기' }))
    await user.type(screen.getByLabelText('JD 내용 붙여넣기'), validJdText)

    cleanup()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(authSessionPayload())
    await renderAuthenticatedApp()
    await user.click(screen.getByRole('tab', { name: 'JD 내용 붙여넣기' }))
    expect(screen.getByLabelText('JD 내용 붙여넣기')).toHaveValue('')
  })

  it('단계를 오가도 JD·이력서 파일·분석 옵션이 보존된다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    expect(currentStepLabel()).toContain('분석 항목·최종 확인')
    expect(screen.getByRole('region', { name: '입력 내용 확인' })).toHaveTextContent('resume.pdf')
    await user.click(screen.getByRole('checkbox', { name: /문장 첨삭/ }))

    await user.click(screen.getByRole('button', { name: '← 이전' }))
    expect(screen.getByText('resume.pdf')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '← 이전' }))
    expect(screen.getByLabelText('JD 내용 붙여넣기')).toHaveValue(validJdText)
    expect(screen.getByRole('heading', { name: /채용 공고 \(JD\) 입력/ })).toHaveFocus()

    await user.click(screen.getByRole('button', { name: /분석 항목·최종 확인/ }))
    expect(currentStepLabel()).toContain('분석 항목·최종 확인')
    expect(screen.getByRole('checkbox', { name: /문장 첨삭/ })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: /JD 적합도/ })).toBeChecked()

    await user.click(screen.getByRole('button', { name: '이력서 수정' }))
    expect(currentStepLabel()).toContain('이력서 입력')
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  })

  it('JD를 건너뛰고 뒤 단계를 고르면 검증에 실패한 단계에 오류를 표시한다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()

    expect(screen.queryByRole('button', { name: /이력서 입력/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '다음 →' }))
    expect(screen.getByRole('alert')).toHaveTextContent('JD')
    expect(currentStepLabel()).toContain('채용 공고 입력')
  })

  it('최종 확인 단계에서만 분석을 시작하고 중복 제출을 막는다', async () => {
    const user = userEvent.setup()
    let resolveAnalysis: (value: Response) => void = () => {}
    vi.mocked(globalThis.fetch).mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveAnalysis = resolve }))

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    const start = screen.getByRole('button', { name: '분석 시작하기 →' })
    await user.dblClick(start)

    expect(currentStepLabel()).toContain('분석 진행·결과')
    expect(screen.getByRole('button', { name: '새 분석' })).toBeDisabled()
    resolveAnalysis(await analysisPayload())
    expect(await screen.findByText('79점')).toBeInTheDocument()
    expect(globalThis.fetch).toHaveBeenCalledTimes(2)

    await user.click(screen.getByRole('button', { name: '새 분석' }))
    expect(currentStepLabel()).toContain('채용 공고 입력')
    expect(screen.getByLabelText('JD 내용 붙여넣기')).toHaveValue(validJdText)
  })

  it('입력 초기화는 JD 본문을 비운다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()
    await user.click(screen.getByRole('tab', { name: 'JD 내용 붙여넣기' }))
    await user.type(screen.getByLabelText('JD 내용 붙여넣기'), validJdText)
    await user.click(screen.getByRole('button', { name: '입력 초기화' }))
    expect(screen.getByLabelText('JD 내용 붙여넣기')).toHaveValue('')
  })
})
