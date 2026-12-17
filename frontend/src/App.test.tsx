import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { SENTENCE_WORKSPACE_PATH } from './features/analysis/sentenceWorkspaceTransfer'
import type { AnalysisResult } from './types/diagnosis'

const validJdText =
  'Spring Boot 기반 REST API 개발과 운영 경험이 필요하며, 테스트 자동화와 협업 경험을 중요하게 봅니다.'
const resumeSourceText =
  'Spring Boot 기반 서비스 설계와 운영, 테스트 자동화, 배포 파이프라인 및 협업 개선 경험이 있습니다.'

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

function unauthenticatedSessionPayload(dailyAnalysisLimit?: number) {
  return mockJsonResponse({
    success: true,
    data: {
      authenticated: false,
      user: null,
      dailyAnalysisLimit,
    },
  })
}

function makeResumeFile() {
  return new File([resumeSourceText], 'resume.pdf', { type: 'application/pdf' })
}

function fileCheckPayload(status: 'READY' | 'LOW_EXTRACTABLE_TEXT' = 'READY', textLength?: number) {
  return mockJsonResponse({ success: true, data: { status, textLength } })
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

const edits = [{
  original: 'Spring Boot 기반 API를 개발했습니다.',
  improved: 'Spring Boot REST API를 설계하고 테스트 자동화로 배포 안정성을 높였습니다.',
  reason: 'JD 핵심 역량과 성과를 구체적으로 연결했습니다.',
}]

function analysisPayload(overrides: Partial<AnalysisResult> & { analysisQuality?: unknown } = {}) {
  return mockJsonResponse({
    success: true,
    data: {
      resumeText: resumeSourceText,
      match: { result: matchResult(), error: null },
      ...overrides,
    },
  })
}

function sentencePayload(sentenceEdits = edits) {
  return mockJsonResponse({ success: true, data: { edits: sentenceEdits } })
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
  await user.click(screen.getByRole('tab', { name: '직접 붙여넣기' }))
  await user.click(screen.getByLabelText('공고 내용'))
  await user.paste(text)
}

async function goToResumeStep(user: ReturnType<typeof userEvent.setup>) {
  await fillJd(user)
  await user.click(screen.getByRole('button', { name: '다음' }))
}

async function fillJdAndResume(user: ReturnType<typeof userEvent.setup>) {
  await goToResumeStep(user)
  await user.upload(screen.getByLabelText('파일 고르기'), makeResumeFile())
}

function currentStepLabel() {
  const stepper = screen.getByRole('navigation', { name: '분석 단계' })
  return stepper.querySelector('[aria-current="step"]')?.textContent ?? ''
}

async function renderAuthenticatedApp() {
  await act(async () => { render(<App />) })
  await screen.findByRole('heading', { name: '새 분석' })
}

async function openSentenceResult(user: ReturnType<typeof userEvent.setup>, expectedEdits = edits, resumeName?: string) {
  vi.mocked(globalThis.fetch).mockResolvedValueOnce(sentencePayload(expectedEdits))
  const popup = { location: { pathname: SENTENCE_WORKSPACE_PATH }, postMessage: vi.fn() } as unknown as Window
  const open = vi.spyOn(window, 'open').mockReturnValue(popup)
  await user.click(await screen.findByRole('button', { name: '문장 첨삭 보기' }))
  expect(open).toHaveBeenCalledWith(SENTENCE_WORKSPACE_PATH, '_blank', expect.stringContaining('popup'))
  window.dispatchEvent(new MessageEvent('message', {
    source: popup, origin: window.location.origin, data: 'jdsnack:sentence-ready',
  }))
  await waitFor(() => expect(popup.postMessage).toHaveBeenCalledExactlyOnceWith({
    type: 'jdsnack:sentence-result',
    data: expect.objectContaining({ resumeText: resumeSourceText, edits: expectedEdits, ...(resumeName ? { resumeName } : {}) }),
  }, window.location.origin))
  expect(globalThis.fetch).toHaveBeenCalledWith('/api/analysis/sentence', expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ resumeText: resumeSourceText, jdText: validJdText }),
  }))
  expect(screen.queryByRole('region', { name: '문장 첨삭' })).not.toBeInTheDocument()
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
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    window.history.replaceState({}, '', '/')
  })

  it('AC-02 상단 헤더와 기존 새 분석 페이지가 렌더링된다', async () => {
    await renderAuthenticatedApp()

    expect(screen.getByLabelText('주요 내비게이션')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '새 분석' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('button', { name: '모의 면접' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '새 분석' })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: '분석 단계' })).toBeInTheDocument()
    expect(currentStepLabel()).toContain('공고')
    expect(screen.getByRole('button', { name: '다음' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '분석 시작하기' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '이전' })).not.toBeInTheDocument()
    expect(screen.getByRole('main')).not.toHaveTextContent(/RESUME ANALYSIS|\p{Extended_Pictographic}/u)
  })

  it('개발용 품질 프로토타입은 명시적인 쿼리에서만 앱 대신 렌더링된다', () => {
    window.history.replaceState({}, '', '/?prototype=analysis-quality&variant=B')

    render(<App />)

    expect(screen.getByLabelText('품질 점수 프로토타입 변형 선택')).toBeInTheDocument()
    expect(screen.getByText('일부 확인 필요')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '새 분석' })).not.toBeInTheDocument()
  })

  it('AC-03 비로그인 사용자는 공개 홈과 예시를 보고, 한도 값이 없으면 무료 문구를 숨긴다', async () => {
    vi.mocked(globalThis.fetch).mockReset().mockResolvedValueOnce(unauthenticatedSessionPayload())
    window.history.replaceState({}, '', '/')

    render(<App />)

    expect(await screen.findByRole('heading', { name: /지원 버튼 누르기 전에/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '로그인' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Google로 시작하기' })).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: '분석 결과 예시' })).getByText('예시')).toBeInTheDocument()
    expect(screen.queryByText(/하루 .*회까지 무료/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '모의 면접' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '새 분석' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('공고 주소')).not.toBeInTheDocument()
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/auth/session', expect.objectContaining({ credentials: 'include' }))
  })

  it.each([20, 30])('TC-03 무료 문구에 세션 응답의 %i회를 표시한다', async (limit) => {
    vi.mocked(globalThis.fetch).mockReset().mockResolvedValueOnce(unauthenticatedSessionPayload(limit))
    window.history.replaceState({}, '', '/')
    render(<App />)

    expect(await screen.findByText(`하루 ${limit}회까지 무료로 분석할 수 있어요.`)).toBeInTheDocument()
  })

  it('AC-02 결과가 없으면 새 분석으로 안내하고 로고로 새 분석으로 돌아온다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(historyListPayload())
    await renderAuthenticatedApp()

    const nav = within(screen.getByRole('navigation', { name: '주요 내비게이션' }))
    for (const name of ['분석 결과', '모의 면접']) {
      await user.click(nav.getByRole('button', { name }))
      expect(screen.getByText('먼저 새 분석을 시작해 주세요.')).toHaveAttribute('role', 'status')
      expect(nav.getByRole('button', { name: '새 분석' })).toHaveAttribute('aria-current', 'page')
    }

    await user.click(nav.getByRole('button', { name: '분석 기록' }))
    expect(await screen.findByRole('heading', { name: '지난 분석을 다시 확인하세요' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'JDSnack 홈' }))
    expect(screen.getByRole('heading', { name: '새 분석' })).toBeInTheDocument()
  })

  it('분석 내역 메뉴에서 최신 이력 목록을 불러온다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(historyListPayload())

    await renderAuthenticatedApp()
    await user.click(screen.getByRole('button', { name: '분석 기록' }))

    expect(await screen.findByRole('heading', { name: '지난 분석을 다시 확인하세요' })).toBeInTheDocument()
    expect(screen.getByText('저장된 분석 요약입니다.')).toBeInTheDocument()
    expect(globalThis.fetch).toHaveBeenLastCalledWith('/api/analysis-histories', expect.objectContaining({ credentials: 'include' }))
  })

  it('분석 내역은 활성화하고 목업 메뉴는 제거하며 계정 목업 영역은 표시하지 않는다', async () => {
    await renderAuthenticatedApp()

    expect(screen.getByRole('button', { name: '분석 기록' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: '템플릿' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '키워드 사전' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '요금제' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '이력서 관리' })).not.toBeInTheDocument()
    expect(screen.queryByText('김현준')).not.toBeInTheDocument()
    expect(screen.queryByText('hyunjun.kim@example.com')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('계정 정보')).not.toBeInTheDocument()
    expect(screen.queryByText('프로 플랜')).not.toBeInTheDocument()
  })

  it('TC-05 JD 탭 전환·글자수·이력서 업로드 칩이 동작한다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(fileCheckPayload('READY', 72))
    await renderAuthenticatedApp()

    expect(screen.getByLabelText('공고 주소')).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: '직접 붙여넣기' }))
    const jdArea = screen.getByLabelText('공고 내용')
    await user.type(jdArea, '백엔드')
    expect(screen.getByText('3 / 10,000')).toBeInTheDocument()
    await user.clear(jdArea)
    await user.paste(validJdText)
    await user.click(screen.getByRole('button', { name: '다음' }))

    await user.upload(screen.getByLabelText('파일 고르기'), makeResumeFile())
    expect(within(screen.getByRole('region', { name: '내 이력서' })).getByText('resume.pdf')).toBeInTheDocument()
    expect(screen.getByText('읽은 분량 72자')).toBeInTheDocument()
    expect(screen.getByText('읽었어요')).toBeInTheDocument()
    expect(screen.getByText(/서버에 저장하지 않아요/)).toBeInTheDocument()
  })

  it.each([true, false])('AC-05 / TC-05 분석 전에 가져온 제목과 섹션 개수(지원 여부 %s)를 표시한다', async (hasCounts) => {
    const user = userEvent.setup()
    const sourceUrl = 'https://www.wanted.co.kr/wd/123456'
    const fetchMock = vi.mocked(globalThis.fetch).mockResolvedValueOnce(mockJsonResponse({
      success: true,
      data: {
        jdText: validJdText, title: '백엔드 개발자', sourceUrl, sourceSite: 'wanted', fetchMode: 'static-html',
        ...(hasCounts ? { sectionCounts: { responsibilities: 2, requirements: 0, preferred: 1, techStack: 3 } } : {}),
      },
    }))
    await renderAuthenticatedApp()
    await user.type(screen.getByLabelText('공고 주소'), sourceUrl)
    await user.click(screen.getByRole('button', { name: '불러오기' }))

    const posting = within(screen.getByRole('region', { name: '지원할 공고' }))
    expect(await posting.findByText('백엔드 개발자')).toBeInTheDocument()
    expect(posting.getByText('원티드')).toBeInTheDocument()
    if (hasCounts) {
      for (const label of ['주요업무 2개', '자격요건 0개', '우대사항 1개', '기술 3개']) {
        expect(posting.getByText(label)).toBeInTheDocument()
      }
    } else {
      expect(posting.queryByText('공고에서 이렇게 나눠 읽었어요')).not.toBeInTheDocument()
    }
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/auth/session', '/api/jd/fetch'])
    await user.click(screen.getByRole('button', { name: '다음' }))
    await user.click(screen.getByRole('button', { name: '이전' }))
    expect(within(screen.getByRole('region', { name: '지원할 공고' })).getByText('불러왔어요')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: '직접 붙여넣기' }))
    expect(screen.getByLabelText('공고 내용')).toHaveValue(validJdText)
  })

  it.each([
    {
      scenario: 'AC-04·AC-06 / TC-05·TC-09 잡코리아 공유 문구',
      label: '잡코리아',
      sourceSite: 'jobkorea',
      sourceUrl: 'https://www.jobkorea.co.kr/Recruit/GI_Read/777777',
      input: '잡코리아 | 백엔드 개발자 채용\nhttps://m.jobkorea.co.kr/info/app_down.asp?Gno=777777',
    },
    {
      scenario: 'AC-05·AC-06 / TC-09 사람인 단축 링크',
      label: '사람인',
      sourceSite: 'saramin',
      sourceUrl: 'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=123',
      input: 'http://saram.in/s/share123',
    },
  ])('$scenario 입력을 붙여넣고 데스크톱 공고 주소로 분석한다', async ({ label, sourceSite, sourceUrl, input }) => {
    const user = userEvent.setup()
    const fetchMock = vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(mockJsonResponse({
        success: true,
        data: { jdText: validJdText, title: '백엔드 개발자', sourceUrl, sourceSite, fetchMode: 'static-html' },
      }))
      .mockResolvedValueOnce(analysisPayload())
    await renderAuthenticatedApp()

    const link = screen.getByLabelText('공고 주소')
    await user.click(link)
    await user.paste(input)
    expect(link).toHaveValue(input)
    await user.click(screen.getByRole('button', { name: '불러오기' }))
    expect(await screen.findByText(label, { exact: true })).toBeVisible()
    const fetchCall = fetchMock.mock.calls.find(([url]) => url === '/api/jd/fetch')
    expect(fetchCall?.[1]?.body).toBe(JSON.stringify({ jdUrl: input }))

    await user.click(screen.getByRole('button', { name: '다음' }))
    await user.click(screen.getByRole('tab', { name: '직접 붙여넣기' }))
    await user.click(screen.getByLabelText('이력서 내용'))
    await user.paste(resumeSourceText)
    await user.click(screen.getByRole('button', { name: '다음' }))
    await user.click(screen.getByRole('button', { name: '분석 시작하기' }))
    expect(within(await screen.findByRole('region', { name: '한눈에 보기' })).getByText('79점')).toBeVisible()
    const analysisCall = fetchMock.mock.calls.find(([url]) => url === '/api/analysis')
    expect(JSON.parse(String(analysisCall?.[1]?.body))).toMatchObject({ jdUrl: sourceUrl, jdText: validJdText })
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/api/analysis-histories'))).toBe(false)
  })

  it('AC-04 / TC-05 링크 두 개를 거절한 뒤 공유 문구와 기존 본문을 복구한다', async () => {
    const user = userEvent.setup()
    const shareText = '공고 공유\nhttps://m.jobkorea.co.kr/info/app_down.asp?Gno=777777\nhttps://example.org/job'
    const fetchMock = vi.mocked(globalThis.fetch)
    await renderAuthenticatedApp()
    await fillJd(user)
    await user.click(screen.getByRole('tab', { name: '공고 링크' }))

    const link = screen.getByLabelText('공고 주소')
    await user.click(link)
    await user.paste(shareText)
    await user.click(screen.getByRole('button', { name: '불러오기' }))
    expect(screen.getByRole('alert')).toHaveTextContent('공고 링크를 한 개만')
    expect(link).toHaveValue(shareText)
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/auth/session'])

    await user.click(screen.getByRole('button', { name: '본문 직접 붙여넣기로 전환' }))
    const jdInput = screen.getByLabelText('공고 내용')
    expect(jdInput).toHaveValue(validJdText)
    await waitFor(() => expect(jdInput).toHaveFocus())
    await user.click(screen.getByRole('tab', { name: '공고 링크' }))
    expect(screen.getByLabelText('공고 주소')).toHaveValue(shareText)
  })

  it('AC-03 / TC-06 OCR 한도 안내 뒤 텍스트 링크와 직접 입력을 계속 사용할 수 있다', async () => {
    const user = userEvent.setup()
    const imageUrl = 'https://www.wanted.co.kr/wd/123456'
    const textUrl = 'https://www.wanted.co.kr/wd/123457'
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(Response.json({
        success: false,
        error: {
          code: 'AI_QUOTA_EXCEEDED',
          message: '공통 한도 오류',
          metadata: { quotaType: 'JD_OCR', limit: 10, remaining: 0, resetAt: '2030-01-02T00:00:00+09:00' },
        },
      }, { status: 429 }))
      .mockResolvedValueOnce(mockJsonResponse({
        success: true,
        data: { jdText: validJdText, sourceUrl: textUrl, title: '텍스트 공고', sourceSite: 'wanted', fetchMode: 'static-html' },
      }))
    await renderAuthenticatedApp()
    const link = screen.getByLabelText('공고 주소')
    await user.type(link, imageUrl)
    await user.click(screen.getByRole('button', { name: '불러오기' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('오늘 공고 이미지 읽기 한도를 모두 썼어요.')
    expect(alert).toHaveTextContent('남은 횟수 0/10회.')
    expect(alert).toHaveTextContent(/다음 이용 가능 시각: .*오전 12:00 \(한국 시간\)/)
    expect(link).toHaveValue(imageUrl)

    await user.click(screen.getByRole('button', { name: '본문 직접 붙여넣기로 전환' }))
    const jdInput = screen.getByLabelText('공고 내용')
    await user.click(jdInput)
    await user.paste(validJdText)
    expect(screen.getByRole('button', { name: '다음' })).toBeEnabled()

    await user.click(screen.getByRole('tab', { name: '공고 링크' }))
    const restoredLink = screen.getByLabelText('공고 주소')
    expect(restoredLink).toHaveValue(imageUrl)
    await user.clear(restoredLink)
    await user.type(restoredLink, textUrl)
    await user.click(screen.getByRole('button', { name: '불러오기' }))
    const posting = within(screen.getByRole('region', { name: '지원할 공고' }))
    expect(await posting.findByText('텍스트 공고')).toBeVisible()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('TC-05 선택한 면접 질문을 분석 결과가 도착한 뒤 한 번 요청한다', async () => {
    const user = userEvent.setup()
    let resolveAnalysis: (value: Response) => void = () => {}
    const fetchMock = vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(fileCheckPayload())
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveAnalysis = resolve }))
      .mockResolvedValueOnce(mockJsonResponse({
        success: true,
        data: {
          questions: [{ question: 'API 운영 경험을 설명해 주세요.', category: 'technical', keypoints: '장애 대응' }],
          strategy: '운영 근거를 설명하세요.',
          summary: '면접 질문을 준비했습니다.',
        },
      }))
    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.click(screen.getByRole('button', { name: '다음' }))
    await user.click(screen.getByRole('checkbox', { name: '면접 예상 질문' }))
    await user.click(screen.getByRole('button', { name: '이전' }))
    await user.click(screen.getByRole('button', { name: '다음' }))
    expect(screen.getByRole('checkbox', { name: '면접 예상 질문' })).toBeChecked()
    await user.click(screen.getByRole('button', { name: '분석 시작하기' }))
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/auth/session', '/api/analysis/resume-file-check', '/api/analysis'])

    await act(async () => { resolveAnalysis(analysisPayload()) })
    expect(fetchMock).toHaveBeenCalledTimes(4)
    const [url, options] = fetchMock.mock.calls[3]
    expect(url).toBe('/api/interview/preview')
    expect(JSON.parse(String(options?.body))).toMatchObject({
      resumeSource: { type: 'FILE', value: resumeSourceText }, jdText: validJdText,
      analysisContext: { gaps: matchResult().gaps, missingKeywords: matchResult().missingKeywords },
    })
    await user.click(await screen.findByRole('button', { name: '면접 예상 질문 1개' }))
    const dialog = await screen.findByRole('dialog', { name: '면접 예상 질문' })
    expect(within(dialog).getByRole('button', { name: /API 운영 경험을 설명해 주세요/ })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it.each([true, false])('AC-02 TC-04 질문 생성 한도 안내가 분석 결과를 보존한다 (자동 생성: %s)', async (automatic) => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(fileCheckPayload())
      .mockResolvedValueOnce(analysisPayload())
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: {
        code: 'AI_QUOTA_EXCEEDED', message: '공통 한도 오류',
        metadata: { quotaType: 'INTERVIEW', limit: 12, remaining: 0, resetAt: '2026-12-12T15:00:00Z' },
      } }), { status: 429 }))
    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.click(screen.getByRole('button', { name: '다음' }))
    if (automatic) await user.click(screen.getByRole('checkbox', { name: '면접 예상 질문' }))
    await user.click(screen.getByRole('button', { name: '분석 시작하기' }))
    expect(within(await screen.findByRole('region', { name: '한눈에 보기' })).getByText('79점')).toBeVisible()

    if (automatic) {
      await user.click(screen.getByRole('button', { name: '면접 예상 질문' }))
    } else {
      await user.click(screen.getByRole('button', { name: '모의 면접' }))
      await user.click(screen.getByRole('button', { name: '면접 질문 생성' }))
    }
    const area = automatic
      ? within(screen.getByRole('dialog', { name: '면접 예상 질문' }))
      : screen
    const alert = await area.findByRole('alert')
    expect(alert).toHaveTextContent('오늘 면접 한도를 모두 썼어요. 남은 횟수 0/12회.')
    expect(alert).toHaveTextContent(/2026\. 12\. 13\. 오전 12:00 \(한국 시간\)/)
    if (automatic) {
      await user.keyboard('{Escape}')
    } else {
      await user.click(screen.getByRole('button', { name: '분석 결과' }))
    }
    expect(within(screen.getByRole('region', { name: '한눈에 보기' })).getByText('79점')).toBeVisible()
  })

  it('기존 이력서 텍스트를 직접 입력할 수 있다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()
    await goToResumeStep(user)

    await user.click(screen.getByRole('tab', { name: '직접 붙여넣기' }))
    await user.click(screen.getByLabelText('이력서 내용'))
    await user.paste(resumeSourceText)

    expect(screen.getByLabelText('이력서 내용')).toHaveValue(resumeSourceText)
    expect(screen.getByText(`${resumeSourceText.length} / 10,000`)).toBeInTheDocument()
  })

  it('AC-06 · TC-06 파일 한 건을 제출해 주요업무 탭, 구 조건 데이터, 문장 첨삭을 표시한다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(fileCheckPayload()).mockResolvedValueOnce(analysisPayload({
      match: { result: {
        ...matchResult(),
        headline: '주요업무 1개 중 1개는 해 본 일이에요',
        responsibilities: [{
          item: '서비스 운영 지표 개선', verdict: 'DONE', evidence: ['운영 지표를 개선했습니다.'], advice: '개선 수치를 추가해 보세요.',
        }],
        jdSections: {
          responsibilities: ['서비스 운영 지표 개선'], requirements: ['Java 경험'],
          preferred: [], techStack: ['PostgreSQL'], source: 'HEADING',
          basics: { employmentType: '정규직', experience: null, location: '서울', deadline: null },
        },
      }, error: null },
    }))

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    expect(screen.getByText(/2 \/ 3단계/)).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /맞춤 첨삭/ })).not.toBeInTheDocument()
    for (const item of ['이력서 관리', '요금제']) {
      expect(screen.queryByRole('button', { name: item })).not.toBeInTheDocument()
    }
    await user.click(screen.getByRole('button', { name: '다음' }))
    await user.click(screen.getByRole('button', { name: '분석 시작하기' }))

    const overview = await screen.findByRole('region', { name: '한눈에 보기' })
    expect(within(overview).getByText('79점')).toBeInTheDocument()
    expect(globalThis.fetch).toHaveBeenCalledTimes(3)
    const [checkUrl, checkRequest] = vi.mocked(globalThis.fetch).mock.calls[1]
    expect(checkUrl).toBe('/api/analysis/resume-file-check')
    expect(checkRequest).toMatchObject({ method: 'POST', credentials: 'include', body: expect.any(FormData) })
    expect([...(checkRequest?.body as FormData).keys()]).toEqual(['resumeFile'])
    expect(globalThis.fetch).toHaveBeenLastCalledWith('/api/analysis', expect.objectContaining({
      method: 'POST',
      body: expect.any(FormData),
    }))
    expect(screen.queryByRole('region', { name: 'AI 분석 품질' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /ATS|키워드 분석/ })).not.toBeInTheDocument()
    expect(screen.getByRole('tabpanel', { name: /주요업무/ })).toHaveTextContent('서비스 운영 지표 개선')
    expect(screen.getByRole('heading', { level: 1, name: '주요업무 1개 중 1개는 해 본 일이에요' })).toBeVisible()
    expect(screen.getByText('해 봤음')).toBeVisible()
    expect(screen.getByText('운영 지표를 개선했습니다.')).toBeInTheDocument()
    expect(screen.getByText('개선 수치를 추가해 보세요.')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: /조건·기술/ }))
    expect(screen.getByRole('tabpanel', { name: /조건·기술/ })).toHaveTextContent('Java 경험')
    expect(screen.getByRole('heading', { name: '누락 키워드' })).toBeVisible()
    expect(screen.getByText('정규직')).toBeVisible()
    expect(screen.getAllByText('공고에 없음')).toHaveLength(2)
    expect(screen.queryByRole('heading', { name: '우대사항' })).not.toBeInTheDocument()
    expect(screen.getAllByText('Kubernetes')).toHaveLength(1)
    expect(screen.getByText('서비스 운영 지표 개선')).not.toBeVisible()
    expect(screen.queryByRole('region', { name: '분석 진행 상태' })).not.toBeInTheDocument()
    vi.spyOn(window, 'open').mockReturnValueOnce(null)
    const sentenceButton = screen.getByRole('button', { name: '문장 첨삭 보기' })
    expect(sentenceButton).toHaveAccessibleDescription('새 창에서 열립니다.')
    await user.click(sentenceButton)
    expect(screen.getByRole('alert')).toHaveTextContent('팝업을 허용하고 다시 시도해 주세요.')
    expect(sentenceButton).toHaveFocus()
    await openSentenceResult(user, edits, 'resume.pdf')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByText(edits[0].improved)).not.toBeVisible()
  })

  it.each([5, 8])('AC-01 TC-02 분석 한도 %i회 초과 시 결과 없이 남은 횟수와 서울 초기화 시각을 표시한다', async (limit) => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(fileCheckPayload())
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        json: async () => ({
          success: false,
          data: null,
          error: {
            code: 'AI_QUOTA_EXCEEDED',
            message: '오늘 사용할 수 있는 AI 분석 횟수를 초과했습니다.',
            metadata: { quotaType: 'ANALYSIS', limit, remaining: 0, resetAt: '2026-09-17T15:00:00Z' },
          },
          timestamp: '',
        }),
      } as Response)

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.click(screen.getByRole('button', { name: '다음' }))
    await user.click(screen.getByRole('button', { name: '분석 시작하기' }))

    const notice = await screen.findByText(/오늘 분석 한도를 모두 썼어요/)
    expect(notice).toHaveTextContent(`남은 횟수 0/${limit}회`)
    expect(notice).toHaveTextContent(/다음 이용 가능 시각: 2026\. 9\. 18\. 오전 12:00 \(한국 시간\)/)
    expect(screen.queryByText('분석 결과를 분석 내역에 저장하지 못했습니다.')).not.toBeInTheDocument()
    expect(globalThis.fetch).toHaveBeenLastCalledWith('/api/analysis', expect.objectContaining({ body: expect.any(FormData) }))
    expect(screen.queryByRole('button', { name: '내보내기' })).not.toBeInTheDocument()
  })

  it('TC-06 JD 적합도가 실패해도 이력서 본문으로 문장 첨삭을 열 수 있다', async () => {
    const user = userEvent.setup()
    const failureMessage = '요청을 처리하지 못했습니다.'
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(fileCheckPayload()).mockResolvedValueOnce(analysisPayload({
      match: { result: null, error: { code: 'GEMINI_API_REQUEST_FAILED', message: failureMessage } },
    }))

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.click(screen.getByRole('button', { name: '다음' }))
    await user.click(screen.getByRole('button', { name: '분석 시작하기' }))

    expect(await screen.findByRole('heading', { name: '분석을 완료하지 못했습니다' })).toBeVisible()
    await openSentenceResult(user)
    expect(screen.getByRole('alert')).toHaveTextContent(failureMessage)
    expect(screen.getByRole('button', { name: '내보내기' })).toBeEnabled()
    expect(globalThis.fetch).toHaveBeenCalledTimes(4)
  })

  it('TC-06 문장 첨삭 요청이 실패해도 분석 결과를 남기고 실패 이유를 보여 준다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(fileCheckPayload())
      .mockResolvedValueOnce(analysisPayload())
      .mockResolvedValueOnce({
        ok: false,
        status: 502,
        json: async () => ({
          success: false,
          data: null,
          error: { code: 'GEMINI_API_REQUEST_FAILED', message: 'Gemini AI 분석 요청에 실패했습니다. 잠시 후 다시 시도해주세요.' },
        }),
      } as Response)

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.click(screen.getByRole('button', { name: '다음' }))
    await user.click(screen.getByRole('button', { name: '분석 시작하기' }))
    expect(within(await screen.findByRole('region', { name: '한눈에 보기' })).getByText('79점')).toBeVisible()

    const popup = { location: { pathname: SENTENCE_WORKSPACE_PATH }, postMessage: vi.fn() } as unknown as Window
    vi.spyOn(window, 'open').mockReturnValue(popup)
    await user.click(screen.getByRole('button', { name: '문장 첨삭 보기' }))
    window.dispatchEvent(new MessageEvent('message', {
      source: popup, origin: window.location.origin, data: 'jdsnack:sentence-ready',
    }))
    await waitFor(() => expect(popup.postMessage).toHaveBeenCalledWith({
      type: 'jdsnack:sentence-result', data: null, error: expect.stringContaining('Gemini AI'),
    }, window.location.origin))
    expect(await screen.findByRole('alert')).toHaveTextContent('문장 첨삭을 불러오지 못했어요.')
    expect(screen.getByRole('button', { name: '내보내기' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '문장 첨삭 보기' })).toBeEnabled()
  })

  it('TC-06 구 응답의 요약과 빈 목록을 표시하고 TC-11 키보드로 세 탭을 이동한다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(fileCheckPayload()).mockResolvedValueOnce(analysisPayload({
      match: { result: { ...matchResult(), missingKeywords: [] }, error: null },
    }))

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.click(screen.getByRole('button', { name: '다음' }))
    await user.click(screen.getByRole('button', { name: '분석 시작하기' }))

    const duties = await screen.findByRole('tab', { name: /주요업무/ })
    expect(screen.getByRole('heading', { name: matchResult().summary, level: 1 })).toBeVisible()
    expect(screen.getByText('표시할 주요업무가 없어요.')).toBeVisible()
    duties.focus()
    await user.keyboard('{ArrowRight}')
    const preferred = screen.getByRole('tab', { name: /우대사항/ })
    expect(preferred).toHaveFocus()
    expect(preferred).toHaveAttribute('aria-selected', 'true')
    expect(duties).toHaveAttribute('tabindex', '-1')
    expect(screen.getByText('표시할 우대사항이 없어요.')).toBeVisible()
    await user.keyboard('{End}')
    expect(screen.getByRole('tab', { name: /조건·기술/ })).toHaveFocus()
    expect(screen.getByText('누락 키워드가 없습니다.')).toBeVisible()
    expect(screen.getByText('표시할 조건과 기술 스택이 없어요.')).toBeVisible()
    expect(screen.queryByRole('heading', { name: '기본 조건' })).not.toBeInTheDocument()
    await user.keyboard('{ArrowRight}')
    expect(duties).toHaveFocus()
    await openSentenceResult(user, [])
  })

  it('필수 입력이 없으면 다음 버튼이 비활성화되어 실행되지 않는다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()

    await goToResumeStep(user)
    const start = screen.getByRole('button', { name: '다음' })
    await user.click(start)

    expect(screen.getByText('이력서 파일을 올리거나 내용을 입력해 주세요.')).toBeInTheDocument()
    expect(currentStepLabel()).toContain('이력서')
    expect(start).toBeDisabled()
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  })

  it('짧은 JD는 파일이 있어도 분석 시작을 막고 업로드를 호출하지 않는다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()

    await fillJd(user, '짧은 JD')
    await user.click(screen.getByRole('button', { name: '다음' }))

    expect(screen.getByRole('alert')).toHaveTextContent('JD 내용이 너무 짧습니다. 핵심 자격요건이 드러나도록 더 입력해주세요.')
    expect(currentStepLabel()).toContain('공고')
    expect(screen.queryByLabelText('파일 고르기')).not.toBeInTheDocument()
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  })

  it('TC-05 / TC-13 텍스트를 옵션 없이 한 번 제출하고 브라우저 저장소에 기록하지 않는다', async () => {
    const user = userEvent.setup()
    window.localStorage.setItem('jdsnack.analysis-input', JSON.stringify({
      options: { jdMatch: false, ats: false, keyword: false, sentence: false },
    }))
    const previousLocalStorage = { ...window.localStorage }
    const previousSessionStorage = { ...window.sessionStorage }
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(analysisPayload())
    await renderAuthenticatedApp()
    await goToResumeStep(user)
    await user.click(screen.getByRole('tab', { name: '직접 붙여넣기' }))
    await user.click(screen.getByLabelText('이력서 내용'))
    await user.paste(resumeSourceText)
    await user.click(screen.getByRole('button', { name: '다음' }))
    expect(screen.getByRole('button', { name: '분석 시작하기' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: '분석 시작하기' }))

    expect(globalThis.fetch).toHaveBeenCalledWith('/api/analysis', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ jdText: validJdText, resumeText: resumeSourceText }),
    }))
    await openSentenceResult(user, edits, '직접 입력한 이력서')
    expect(globalThis.fetch).toHaveBeenCalledTimes(3)
    expect({ ...window.localStorage }).toEqual(previousLocalStorage)
    expect({ ...window.sessionStorage }).toEqual(previousSessionStorage)
  })

  it('분석 후 모의 면접 뷰에서 질문을 생성한다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(fileCheckPayload())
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
    await user.click(screen.getByRole('button', { name: '다음' }))
    await user.click(screen.getByRole('button', { name: '분석 시작하기' }))
    expect(within(await screen.findByRole('region', { name: '한눈에 보기' })).getByText('79점')).toBeVisible()

    await user.click(screen.getByRole('button', { name: '모의 면접' }))
    await user.type(screen.getByLabelText('대상 직무'), '백엔드 개발자')
    await user.click(screen.getByRole('button', { name: '면접 질문 생성' }))

    expect(await screen.findByRole('heading', { name: '장애 대응 경험을 설명해 주세요.' })).toBeInTheDocument()
    expect(screen.getByText('기술 선택 이유와 검증 방식을 함께 설명하세요.')).toBeInTheDocument()
  })

  it('TC-08 결과에서 Gap·누락 키워드를 보내고 팝업에서 근거, 필터, 포커스 복귀와 선택한 질문을 검증한다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(fileCheckPayload())
      .mockResolvedValueOnce(analysisPayload({ match: { result: { ...matchResult(), responsibilities: [
        { item: '배포 자동화', verdict: 'DONE', evidence: ['배포 파이프라인'], advice: '' },
      ] }, error: null } }))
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
              {
                question: '배포 경험을 설명해 주세요.',
                category: 'experience',
                keypoints: '배포 검증 방법을 말하세요.',
                evidence: { type: 'RESUME', text: '배포 파이프라인' },
              },
            ],
            strategy: 'Gap 질문부터 준비하세요.',
            summary: '분석 근거 기반 질문입니다.',
          },
        }),
      )

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.click(screen.getByRole('button', { name: '다음' }))
    await user.click(screen.getByRole('button', { name: '분석 시작하기' }))
    expect(within(await screen.findByRole('region', { name: '한눈에 보기' })).getByText('79점')).toBeVisible()

    const trigger = screen.getByRole('button', { name: '면접 예상 질문' })
    await user.click(trigger)

    const dialog = await screen.findByRole('dialog', { name: '면접 예상 질문' })
    const popup = within(dialog)
    await popup.findByRole('button', { name: '전체 4' })
    const start = popup.getByRole('button', { name: '1번부터 연습 시작' })
    const close = popup.getAllByRole('button', { name: '닫기' })[0]
    expect(close).toHaveFocus()
    await user.tab({ shift: true })
    expect(start).toHaveFocus()
    await user.tab()
    expect(close).toHaveFocus()
    const interviewCall = vi.mocked(globalThis.fetch).mock.calls.find(([url]) => String(url).includes('/api/interview/preview'))
    const body = JSON.parse(String(interviewCall?.[1]?.body))
    expect(body.analysisContext).toEqual({
      gaps: ['테스트 자동화 사례를 더 드러내면 좋습니다.'],
      missingKeywords: ['Kubernetes'],
    })

    expect(popup.getAllByRole('listitem')[0]).toHaveTextContent('Kubernetes 운영 경험이 있나요?')
    expect(popup.getByText('누락 키워드')).toBeInTheDocument()
    expect(popup.getByText('Gap 근거')).toBeInTheDocument()
    expect(popup.getAllByText('이력서에 근거 없음')).toHaveLength(2)
    expect(popup.getAllByText('답변 포인트')).toHaveLength(4)
    await user.click(popup.getByRole('button', { name: '근거 없음 2' }))
    expect(popup.getAllByRole('listitem')).toHaveLength(2)
    expect(popup.getByRole('button', { name: '1번부터 연습 시작' })).toBeEnabled()
    await user.click(popup.getByRole('button', { name: '이력서에 있음 1' }))
    expect(popup.getByText('공고 주요업무')).toBeInTheDocument()
    expect(popup.getByText(/배포 자동화/)).toBeInTheDocument()
    expect(popup.getByText('이력서에 있음', { selector: '.interview-meta__kind' })).toBeInTheDocument()
    const toggle = popup.getByRole('button', { name: /배포 경험을 설명해 주세요/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(popup.queryByText('배포 검증 방법을 말하세요.')).not.toBeVisible()
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(popup.getByText('배포 검증 방법을 말하세요.')).toBeVisible()
    expect(popup.getByRole('button', { name: '4번부터 연습 시작' })).toBeInTheDocument()
    close.focus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '면접 예상 질문 4개' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: '면접 예상 질문 4개' }))
    await user.click(screen.getByRole('button', { name: /테스트 자동화 사례를 설명해 주세요/ }))
    await user.click(screen.getByRole('button', { name: '이 질문부터 연습' }))
    expect(screen.getByRole('heading', { name: '테스트 자동화 사례를 설명해 주세요.' })).toHaveFocus()
  })

  it('JD 적합도 결과가 없으면 분석 근거 없이 기존 방식으로 면접 질문을 생성한다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(fileCheckPayload())
      .mockResolvedValueOnce(analysisPayload({ match: { result: null, error: { code: 'GEMINI_API_REQUEST_FAILED', message: '요청을 처리하지 못했습니다.' } } }))

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.click(screen.getByRole('button', { name: '다음' }))
    await user.click(screen.getByRole('button', { name: '분석 시작하기' }))
    await openSentenceResult(user, edits, 'resume.pdf')
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(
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

    await user.click(screen.getByRole('button', { name: '모의 면접' }))
    expect(screen.getByText(/없음 \(이력서·JD 기준으로 생성\)/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '면접 질문 생성' }))

    expect(await screen.findByRole('heading', { name: '장애 대응 경험을 설명해 주세요.' })).toBeInTheDocument()
    const interviewCall = vi.mocked(globalThis.fetch).mock.calls.find(([url]) => String(url).includes('/api/interview/preview'))
    expect(JSON.parse(String(interviewCall?.[1]?.body))).not.toHaveProperty('analysisContext')
    await user.click(screen.getByRole('button', { name: '분석 결과' }))
    await user.click(screen.getByRole('button', { name: '면접 예상 질문 1개' }))
    expect(within(screen.getByRole('dialog')).getByText('답변 포인트')).toBeInTheDocument()
    expect(within(screen.getByRole('dialog')).queryByText('이력서에 근거 없음')).not.toBeInTheDocument()
    expect(screen.queryByText('Gap 근거')).not.toBeInTheDocument()
  })

  it('결과와 마크다운에 AI 품질 점수 없이 분석을 표시하고 인쇄할 수 있다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(fileCheckPayload())
      .mockResolvedValueOnce(analysisPayload({
        analysisQuality: { score: 96, evaluatorVersion: 'quality-v1', metrics: [] },
      }))
    const createObjectURL = vi.fn<(blob: Blob) => string>(() => 'blob:mock')
    URL.createObjectURL = createObjectURL
    URL.revokeObjectURL = vi.fn()
    const printSpy = vi.fn()
    window.print = printSpy

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.click(screen.getByRole('button', { name: '다음' }))
    await user.click(screen.getByRole('button', { name: '분석 시작하기' }))
    await screen.findByRole('region', { name: '한눈에 보기' })
    expect(screen.queryByText(/AI 분석 품질|quality-v1|96/)).not.toBeInTheDocument()
    await openSentenceResult(user)

    await user.click(screen.getByRole('button', { name: '내보내기' }))
    expect(createObjectURL).toHaveBeenCalled()
    const [blob] = createObjectURL.mock.calls[0]
    const markdown = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = reject
      reader.readAsText(blob)
    })
    expect(markdown).toContain('## JD 적합도 점수: 79점')
    expect(markdown.match(/### 누락 키워드/g)).toHaveLength(1)
    expect(markdown.match(/Kubernetes/g)).toHaveLength(1)
    expect(markdown).toContain('## 문장 첨삭')
    expect(markdown).not.toMatch(/ATS|## 키워드 분석/)
    expect(markdown).not.toMatch(/AI 분석 품질|quality-v1|96/)

    await user.click(screen.getByRole('button', { name: '인쇄' }))
    expect(printSpy).toHaveBeenCalled()
  })

  it('JD 입력은 새로고침 후 복원되지 않는다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()
    await user.click(screen.getByRole('tab', { name: '직접 붙여넣기' }))
    await user.click(screen.getByLabelText('공고 내용'))
    await user.paste(validJdText)

    cleanup()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(authSessionPayload())
    await renderAuthenticatedApp()
    await user.click(screen.getByRole('tab', { name: '직접 붙여넣기' }))
    expect(screen.getByLabelText('공고 내용')).toHaveValue('')
  })

  it('AC-05 / TC-05 단계를 오가도 JD와 이력서 파일을 보존하고 단계 제목으로 포커스를 옮긴다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(fileCheckPayload())
    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    expect(currentStepLabel()).toContain('이력서')
    expect(within(screen.getByRole('region', { name: '내 이력서' })).getByText('resume.pdf')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '이전' }))
    expect(screen.getByLabelText('공고 내용')).toHaveValue(validJdText)
    expect(screen.getByRole('heading', { name: '지원할 공고' })).toHaveFocus()

    await user.click(screen.getByRole('button', { name: /이력서/ }))
    expect(currentStepLabel()).toContain('이력서')
    expect(screen.getByRole('heading', { name: '내 이력서' })).toHaveFocus()
    expect(within(screen.getByRole('region', { name: '내 이력서' })).getByText('resume.pdf')).toBeInTheDocument()
    expect(globalThis.fetch).toHaveBeenCalledTimes(2)
  })

  it('JD를 건너뛰고 뒤 단계를 고르면 검증에 실패한 단계에 오류를 표시한다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()

    expect(screen.queryByRole('button', { name: /이력서/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '다음' }))
    expect(screen.getByRole('alert')).toHaveTextContent('JD')
    expect(currentStepLabel()).toContain('공고')
  })

  it('분석 옵션에서 분석을 시작하고 중복 제출을 막는다', async () => {
    const user = userEvent.setup()
    let resolveAnalysis: (value: Response) => void = () => {}
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(fileCheckPayload())
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveAnalysis = resolve }))

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.click(screen.getByRole('button', { name: '다음' }))
    const start = screen.getByRole('button', { name: '분석 시작하기' })
    await user.dblClick(start)

    expect(screen.queryByRole('navigation', { name: '분석 단계' })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: '분석 진행 상태' })).toHaveAttribute('aria-busy', 'true')
    expect(within(screen.getByRole('region', { name: '분석 결과' })).getByRole('button', { name: '새 분석' })).toBeDisabled()
    resolveAnalysis(await analysisPayload())
    expect(within(await screen.findByRole('region', { name: '한눈에 보기' })).getByText('79점')).toBeVisible()
    expect(globalThis.fetch).toHaveBeenCalledTimes(3)

    await user.click(within(screen.getByRole('region', { name: '분석 결과' })).getByRole('button', { name: '새 분석' }))
    expect(currentStepLabel()).toContain('공고')
    expect(screen.getByLabelText('공고 내용')).toHaveValue(validJdText)
  })

  it('분석 결과 화면에서 추출된 이력서 본문으로 자기소개서 초안을 만들고 새 분석에서 비운다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(fileCheckPayload())
      .mockResolvedValueOnce(analysisPayload())
      .mockResolvedValueOnce(mockJsonResponse({
        success: true,
        data: {
          answers: [{
            question: '협업 경험',
            maxLength: 200,
            experiences: [resumeSourceText],
            outline: [resumeSourceText],
            draft: resumeSourceText,
            status: 'READY',
          }],
        },
      }))

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.click(screen.getByRole('button', { name: '다음' }))
    await user.click(screen.getByRole('button', { name: '분석 시작하기' }))
    expect(within(await screen.findByRole('region', { name: '한눈에 보기' })).getByText('79점')).toBeVisible()

    await user.click(screen.getByText('자기소개서 초안', { selector: 'summary' }))
    const section = screen.getByRole('region', { name: '자기소개서 초안' })
    await user.type(within(section).getByLabelText('1번 문항'), '협업 경험')
    await user.clear(within(section).getByLabelText('1번 글자 수 제한'))
    await user.type(within(section).getByLabelText('1번 글자 수 제한'), '200')
    await user.click(within(section).getByRole('button', { name: '초안 만들기' }))

    expect(await within(section).findByRole('article', { name: '1번 문항 결과' })).toBeInTheDocument()
    const [, request] = vi.mocked(globalThis.fetch).mock.calls[3]
    expect(JSON.parse(String(request?.body))).toEqual({ resumeText: resumeSourceText, questions: [{ text: '협업 경험', maxLength: 200 }] })

    await user.click(within(screen.getByRole('region', { name: '분석 결과' })).getByRole('button', { name: '새 분석' }))
    expect(screen.queryByRole('region', { name: '자기소개서 초안' })).not.toBeInTheDocument()
  })

  it('검사 중에는 제출을 막고 새 파일에 이전 검사 응답을 적용하지 않는다', async () => {
    const user = userEvent.setup()
    let resolveFirstCheck: (response: Response) => void = () => {}
    const firstCheck = new Promise<Response>((resolve) => { resolveFirstCheck = resolve })
    vi.mocked(globalThis.fetch)
      .mockReturnValueOnce(firstCheck)
      .mockResolvedValueOnce(fileCheckPayload())

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    const input = screen.getByLabelText('파일 고르기')
    const next = screen.getByRole('button', { name: '다음' })
    expect(input).toHaveAccessibleDescription('파일에서 읽을 수 있는 텍스트를 확인하고 있습니다.')
    expect(next).toBeDisabled()
    await user.click(next)
    expect(globalThis.fetch).toHaveBeenCalledTimes(2)

    await user.upload(input, new File(['replacement'], 'replacement.docx'))
    expect(next).toBeEnabled()
    await act(async () => { resolveFirstCheck(fileCheckPayload('LOW_EXTRACTABLE_TEXT')) })

    expect(input).not.toHaveAttribute('aria-invalid')
    expect(within(screen.getByRole('region', { name: '내 이력서' })).getByText('replacement.docx')).toBeInTheDocument()
    expect(screen.queryByText(/파일에서 텍스트를 충분히 읽지 못했습니다/)).not.toBeInTheDocument()
    expect(next).toBeEnabled()
  })

  it.each(['파일 교체', '텍스트 입력'])('추출 텍스트가 부족하면 경고하고 %s 후 분석할 수 있다', async (recovery) => {
    const user = userEvent.setup()
    const fetchMock = vi.mocked(globalThis.fetch).mockResolvedValueOnce(fileCheckPayload('LOW_EXTRACTABLE_TEXT'))
    await renderAuthenticatedApp()
    await fillJdAndResume(user)

    const input = screen.getByLabelText('파일 고르기')
    const next = screen.getByRole('button', { name: '다음' })
    expect(input).toHaveAccessibleDescription(/파일에서 텍스트를 충분히 읽지 못했습니다/)
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(next).toBeDisabled()
    expect(fetchMock).toHaveBeenCalledTimes(2)

    if (recovery === '파일 교체') {
      fetchMock.mockResolvedValueOnce(fileCheckPayload())
      await user.upload(input, new File(['replacement'], 'replacement.docx'))
    } else {
      await user.click(screen.getByRole('tab', { name: '직접 붙여넣기' }))
      await user.click(screen.getByLabelText('이력서 내용'))
      await user.paste(resumeSourceText)
    }

    expect(screen.queryByText(/파일에서 텍스트를 충분히 읽지 못했습니다/)).not.toBeInTheDocument()
    expect(next).toBeEnabled()
    fetchMock.mockResolvedValueOnce(analysisPayload())
    await user.click(next)
    await user.click(screen.getByRole('button', { name: '분석 시작하기' }))
    expect(within(await screen.findByRole('region', { name: '한눈에 보기' })).getByText('79점')).toBeVisible()
    await openSentenceResult(user)
  })

  it.each(['파일 제거', '텍스트 입력', '입력 초기화'])('%s 후 늦게 도착한 검사 응답을 무시한다', async (action) => {
    const user = userEvent.setup()
    let resolveCheck: (response: Response) => void = () => {}
    vi.mocked(globalThis.fetch).mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveCheck = resolve }))
    await renderAuthenticatedApp()
    await fillJdAndResume(user)

    await user.click(screen.getByRole(action === '텍스트 입력' ? 'tab' : 'button', { name: action === '텍스트 입력' ? '직접 붙여넣기' : action }))
    await act(async () => { resolveCheck(fileCheckPayload()) })

    const [, request] = vi.mocked(globalThis.fetch).mock.calls[1]
    expect(request?.signal?.aborted).toBe(true)
    expect(screen.queryByText(/파일에서 읽을 수 있는 텍스트를 확인/)).not.toBeInTheDocument()
    if (action === '입력 초기화') await goToResumeStep(user)
    expect(screen.getByRole('button', { name: '다음' })).toBeDisabled()
    expect(screen.queryByText('resume.pdf')).not.toBeInTheDocument()
  })

  it('네트워크 오류를 파일 입력에 연결하고 같은 파일을 다시 선택해 복구한다', async () => {
    const user = userEvent.setup()
    const file = makeResumeFile()
    vi.mocked(globalThis.fetch).mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(fileCheckPayload())
    await renderAuthenticatedApp()
    await goToResumeStep(user)

    const input = screen.getByLabelText('파일 고르기')
    const next = screen.getByRole('button', { name: '다음' })
    await user.upload(input, file)
    expect(input).toHaveAccessibleDescription(/네트워크 연결을 확인해 주세요.*파일을 다시 선택하거나/)
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(next).toBeDisabled()

    await user.upload(input, file)
    expect(input).not.toHaveAttribute('aria-invalid')
    expect(next).toBeEnabled()
  })

  it('입력 초기화는 JD 본문을 비운다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()
    await user.click(screen.getByRole('tab', { name: '직접 붙여넣기' }))
    await user.click(screen.getByLabelText('공고 내용'))
    await user.paste(validJdText)
    await user.click(screen.getByRole('button', { name: '입력 초기화' }))
    expect(screen.getByLabelText('공고 내용')).toHaveValue('')
  })
})
