import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { stubPhoneWidth } from './test/phone'
import type { AnalysisResult, SentenceEdit } from './types/diagnosis'

const validJdText =
  'Spring Boot 기반 REST API 개발과 운영 경험이 필요하며, 테스트 자동화와 협업 경험을 중요하게 봅니다.'
const resumeSourceText =
  'Spring Boot 기반 서비스 설계와 운영, 테스트 자동화, 배포 파이프라인 및 협업 개선 경험이 있습니다.'

function mockJsonResponse(payload: unknown) {
  return { ok: true, json: async () => payload } as Response
}

function authSessionPayload(quota: { dailyAnalysisLimit?: number; remainingAnalysisCount?: number } = {}) {
  return mockJsonResponse({
    success: true,
    data: {
      authenticated: true,
      user: { id: 'user-1', email: 'user@example.com', displayName: '테스트 사용자' },
      ...quota,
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

function fileCheckPayload(status: 'READY' | 'LOW_EXTRACTABLE_TEXT' = 'READY', textLength?: number, pageCount?: number) {
  return mockJsonResponse({ success: true, data: { status, textLength, pageCount } })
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
  original: '테스트 자동화',
  improved: '테스트 자동화를 배포 과정에 연결',
  reason: '공고가 찾는 역할이 드러나지 않아요.',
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

function sentencePayload(sentenceEdits: SentenceEdit[] = edits) {
  return mockJsonResponse({ success: true, data: { edits: sentenceEdits } })
}

async function fillJd(user: ReturnType<typeof userEvent.setup>, text = validJdText) {
  await user.click(screen.getByRole('button', { name: '본문 붙여넣기' }))
  await user.click(screen.getByLabelText('공고 내용'))
  await user.paste(text)
}

async function goToResumeStep(user: ReturnType<typeof userEvent.setup>) {
  await fillJd(user)
  await user.click(screen.getByRole('button', { name: '다음' }))
}

async function fillJdAndResume(user: ReturnType<typeof userEvent.setup>) {
  await goToResumeStep(user)
  await user.upload(screen.getByLabelText('이력서 파일'), makeResumeFile())
}

async function pasteResume(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: '본문 붙여넣기' }))
  await user.click(screen.getByLabelText('이력서 내용'))
  await user.paste(resumeSourceText)
}

const firstHeading = { name: '어떤 공고에 지원하세요?' }
const resultHeading = { name: 'JD 적합도 요약입니다.', level: 1 }

async function renderAuthenticatedApp() {
  await act(async () => { render(<App />) })
  await screen.findByRole('heading', firstHeading)
}

async function startAnalysis(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: '분석 시작' }))
}

async function openSentences(user: ReturnType<typeof userEvent.setup>, expectedEdits: SentenceEdit[] = edits) {
  vi.mocked(globalThis.fetch).mockResolvedValueOnce(sentencePayload(expectedEdits))
  await user.click(await screen.findByRole('button', { name: '문장 고치기' }))
  if (expectedEdits.length) await screen.findByRole('region', { name: '문장 고치기' })
  else await screen.findByText('고칠 문장이 없어요.', { selector: '[role=status]' })
  expect(globalThis.fetch).toHaveBeenCalledWith('/api/analysis/sentence', expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ resumeText: resumeSourceText, jdText: validJdText }),
  }))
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

  it('AC-02 상단 메뉴와 공고 링크부터 받는 첫 단계가 렌더링된다', async () => {
    await renderAuthenticatedApp()

    expect(screen.getByLabelText('주요 내비게이션')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '새 분석' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByLabelText('공고 링크')).toBeVisible()
    expect(screen.getByRole('button', { name: '다음' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: '분석 시작' })).not.toBeInTheDocument()
    // 푸터의 저작권 기호 ©도 유니코드에서는 그림 문자로 분류된다.
    expect(screen.getByRole('main')).not.toHaveTextContent(/RESUME ANALYSIS|(?!©)\p{Extended_Pictographic}/u)
  })

  it('#669 TC-01 이전 품질 시안 주소에서도 새 분석 화면을 표시한다', async () => {
    window.history.replaceState({}, '', '/?prototype=analysis-quality')

    render(<App />)

    expect(await screen.findByRole('heading', firstHeading)).toBeInTheDocument()
  })

  it('AC-03 비로그인 사용자는 공개 홈과 예시를 보고, 한도 값이 없으면 무료 문구를 숨긴다', async () => {
    vi.mocked(globalThis.fetch).mockReset().mockResolvedValueOnce(unauthenticatedSessionPayload())
    window.history.replaceState({}, '', '/')

    render(<App />)

    expect(await screen.findByRole('heading', { name: /이력서를 공고에 맞춰 고치는 일/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Google 계정으로 로그인' })).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: '분석 결과 예시' })).getByRole('heading', { name: '이런 결과를 받아요 (예시)' })).toBeInTheDocument()
    expect(screen.queryByText(/하루 .*번까지 무료/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '모의 면접' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('공고 링크')).not.toBeInTheDocument()
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
    expect(globalThis.fetch).toHaveBeenCalledWith('/api/auth/session', expect.objectContaining({ credentials: 'include' }))
  })

  it.each([20, 30])('TC-03 무료 문구에 세션 응답의 %i회를 표시한다', async (limit) => {
    vi.mocked(globalThis.fetch).mockReset().mockResolvedValueOnce(unauthenticatedSessionPayload(limit))
    window.history.replaceState({}, '', '/')
    render(<App />)

    expect(await screen.findByText(`하루 ${limit}번까지 무료로 분석해요`)).toBeInTheDocument()
  })

  it('AC-02 결과가 없으면 분석 결과와 모의 면접을 이유와 함께 막아 둔다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()

    const nav = within(screen.getByRole('navigation', { name: '주요 내비게이션' }))
    for (const [name, reason] of [['분석 결과', '분석을 한 번 하면 볼 수 있어요'], ['모의 면접', '분석을 한 번 하면 할 수 있어요']]) {
      const menu = nav.getByRole('button', { name })
      expect(menu).toHaveAccessibleDescription(reason)
      await user.click(menu)
      expect(nav.getByRole('button', { name: '새 분석' })).toHaveAttribute('aria-current', 'page')
    }

    await user.click(nav.getByRole('button', { name: '추천받은 공고' }))
    await user.click(screen.getByRole('button', { name: 'JDSnack 홈' }))
    expect(screen.getByRole('heading', firstHeading)).toBeInTheDocument()
  })

  it('#700 예시 결과를 보고 돌아와도 입력이 남고, 요청을 보내거나 결과 메뉴를 열지 않는다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()
    await user.type(screen.getByLabelText('공고 링크'), 'https://www.wanted.co.kr/wd/1')
    await user.click(screen.getByRole('button', { name: '예시 결과' }))

    expect(screen.getByRole('heading', { name: '주요업무 5개 중 4개는 근거가 있어요', level: 1 })).toHaveFocus()
    const nav = within(screen.getByRole('navigation', { name: '주요 내비게이션' }))
    expect(nav.getByRole('button', { name: '새 분석' })).toHaveAttribute('aria-current', 'page')
    expect(nav.getByRole('button', { name: '분석 결과' })).toHaveAttribute('aria-disabled', 'true')

    await user.click(screen.getByRole('button', { name: '내 공고로 분석하기' }))
    expect(screen.getByLabelText('공고 링크')).toHaveValue('https://www.wanted.co.kr/wd/1')
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  })

  it('AC-01 / TC-01 분석 기록과 목업 메뉴 및 계정 목업 영역이 없다', async () => {
    await renderAuthenticatedApp()

    expect(screen.queryByRole('button', { name: '분석 기록' })).not.toBeInTheDocument()
    expect(vi.mocked(globalThis.fetch).mock.calls.some(([url]) => String(url).includes('/api/analysis-histories'))).toBe(false)
    expect(screen.queryByRole('button', { name: '템플릿' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '키워드 사전' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '요금제' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '이력서 관리' })).not.toBeInTheDocument()
    expect(screen.queryByText('김현준')).not.toBeInTheDocument()
    expect(screen.queryByText('hyunjun.kim@example.com')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('계정 정보')).not.toBeInTheDocument()
    expect(screen.queryByText('프로 플랜')).not.toBeInTheDocument()
  })

  it('TC-05 공고 글자 수와 이력서 파일에서 읽은 분량을 보여 준다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(fileCheckPayload('READY', 72))
    await renderAuthenticatedApp()

    await user.click(screen.getByRole('button', { name: '본문 붙여넣기' }))
    const jdArea = screen.getByLabelText('공고 내용')
    await user.type(jdArea, '백엔드')
    expect(screen.getByText('3 / 10,000자')).toBeInTheDocument()
    await user.clear(jdArea)
    await user.paste(validJdText)
    await user.click(screen.getByRole('button', { name: '다음' }))

    await user.upload(screen.getByLabelText('이력서 파일'), makeResumeFile())
    const resume = within(screen.getByRole('region', { name: '내 이력서' }))
    expect(resume.getByText('resume.pdf')).toBeInTheDocument()
    expect(resume.getByText(/72자/)).toBeInTheDocument()
    expect(resume.getByText('이력서는 분석에만 쓰고 저장하지 않아요')).toBeInTheDocument()
    expect(resume.getByText(/외부 AI 서비스로 전송될 수 있어요/)).toBeInTheDocument()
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
    await user.type(screen.getByLabelText('공고 링크'), `${sourceUrl}{Enter}`)

    const posting = within(await screen.findByRole('region', { name: '지원할 공고' }))
    expect(posting.getByText('백엔드 개발자')).toBeInTheDocument()
    expect(posting.getByText(/원티드/)).toBeInTheDocument()
    if (hasCounts) {
      const read = within(posting.getByRole('heading', { name: '공고에서 읽은 내용' }).parentElement as HTMLElement)
      expect(read.getAllByRole('listitem').map(({ textContent }) => textContent)).toEqual([
        '주요업무2개', '자격요건0개', '우대사항1개', '기술3개',
      ])
    } else {
      expect(posting.queryByText('공고에서 읽은 내용')).not.toBeInTheDocument()
    }
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/auth/session', '/api/jd/fetch'])

    await user.click(screen.getByRole('button', { name: '공고 바꾸기' }))
    expect(screen.getByLabelText('공고 링크')).toHaveValue(sourceUrl)
    await user.click(screen.getByRole('button', { name: '다음' }))
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await user.click(screen.getByRole('button', { name: '확인, 수정' }))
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

    const link = screen.getByLabelText('공고 링크')
    await user.click(link)
    await user.paste(input)
    expect(link).toHaveValue(input)
    await user.click(screen.getByRole('button', { name: '다음' }))
    expect(await screen.findByText(label, { exact: true })).toBeVisible()
    const fetchCall = fetchMock.mock.calls.find(([url]) => url === '/api/jd/fetch')
    expect(fetchCall?.[1]?.body).toBe(JSON.stringify({ jdUrl: input }))

    await pasteResume(user)
    await user.click(screen.getByRole('button', { name: '다음' }))
    await startAnalysis(user)
    expect(await screen.findByRole('heading', resultHeading)).toBeVisible()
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
    await user.click(screen.getByRole('button', { name: '링크로 넣기' }))

    const link = screen.getByLabelText('공고 링크')
    await user.click(link)
    await user.paste(shareText)
    await user.click(screen.getByRole('button', { name: '다음' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('공고 링크를 한 개만')
    expect(link).toHaveValue(shareText)
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/auth/session'])

    await user.click(screen.getByRole('button', { name: '본문 붙여넣기' }))
    const jdInput = screen.getByLabelText('공고 내용')
    expect(jdInput).toHaveValue(validJdText)
    await waitFor(() => expect(jdInput).toHaveFocus())
    await user.click(screen.getByRole('button', { name: '링크로 넣기' }))
    expect(screen.getByLabelText('공고 링크')).toHaveValue(shareText)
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
    const link = screen.getByLabelText('공고 링크')
    await user.type(link, imageUrl)
    await user.click(screen.getByRole('button', { name: '다음' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('오늘 공고 이미지 읽기 한도를 모두 썼어요.')
    expect(alert).toHaveTextContent('남은 횟수 0/10회.')
    expect(alert).toHaveTextContent(/다음 이용 가능 시각: .*오전 12:00 \(한국 시간\)/)
    expect(link).toHaveValue(imageUrl)

    await user.click(screen.getByRole('button', { name: '본문 붙여넣기' }))
    const jdInput = screen.getByLabelText('공고 내용')
    await user.click(jdInput)
    await user.paste(validJdText)
    expect(screen.getByRole('button', { name: '다음' })).toBeEnabled()

    await user.click(screen.getByRole('button', { name: '링크로 넣기' }))
    const restoredLink = screen.getByLabelText('공고 링크')
    expect(restoredLink).toHaveValue(imageUrl)
    await user.clear(restoredLink)
    await user.type(restoredLink, textUrl)
    await user.click(screen.getByRole('button', { name: '다음' }))
    const posting = within(await screen.findByRole('region', { name: '지원할 공고' }))
    expect(posting.getByText('텍스트 공고')).toBeVisible()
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
    const interview = screen.getByRole('checkbox', { name: '면접 예상 질문도 받기' })
    expect(interview).not.toBeChecked()
    await user.click(interview)
    await user.click(screen.getByRole('button', { name: '공고 바꾸기' }))
    await user.click(screen.getByRole('button', { name: '다음' }))
    expect(screen.getByRole('checkbox', { name: '면접 예상 질문도 받기' })).toBeChecked()
    await startAnalysis(user)
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/auth/session', '/api/analysis/resume-file-check', '/api/analysis'])

    await act(async () => { resolveAnalysis(analysisPayload()) })
    expect(fetchMock).toHaveBeenCalledTimes(4)
    const [url, options] = fetchMock.mock.calls[3]
    expect(url).toBe('/api/interview/preview')
    expect(JSON.parse(String(options?.body))).toMatchObject({
      resumeSource: { type: 'FILE', value: resumeSourceText }, jdText: validJdText,
      analysisContext: { gaps: matchResult().gaps, missingKeywords: matchResult().missingKeywords },
    })
    await user.click(await screen.findByRole('button', { name: '면접 예상 질문' }))
    const page = screen.getByRole('region', { name: '면접 예상 질문' })
    expect(within(page).getByRole('button', { name: /API 운영 경험을 설명해 주세요/ })).toBeInTheDocument()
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
    if (automatic) await user.click(screen.getByRole('checkbox', { name: '면접 예상 질문도 받기' }))
    await startAnalysis(user)
    expect(await screen.findByRole('heading', resultHeading)).toBeVisible()

    if (automatic) {
      await user.click(screen.getByRole('button', { name: '면접 예상 질문' }))
    } else {
      await user.click(screen.getByRole('button', { name: '모의 면접' }))
      await user.click(screen.getByRole('button', { name: '질문 만들기' }))
    }
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('오늘 면접 한도를 모두 썼어요. 남은 횟수 0/12회.')
    expect(alert).toHaveTextContent(/2026\. 12\. 13\. 오전 12:00 \(한국 시간\)/)
    await user.click(within(screen.getByRole('navigation', { name: '주요 내비게이션' })).getByRole('button', { name: '분석 결과' }))
    expect(screen.getByRole('heading', resultHeading)).toBeVisible()
  })

  it('기존 이력서 텍스트를 직접 입력할 수 있다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()
    await goToResumeStep(user)

    await pasteResume(user)

    expect(screen.getByLabelText('이력서 내용')).toHaveValue(resumeSourceText)
    expect(screen.getByText(`${resumeSourceText.length} / 10,000자`)).toBeInTheDocument()
  })

  it('AC-06 · TC-06 파일 한 건을 제출해 주요업무, 자격요건, 구 조건 데이터를 표시한다', async () => {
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
    await startAnalysis(user)

    expect(await screen.findByRole('heading', { level: 1, name: '주요업무 1개 모두 근거가 있어요' })).toBeVisible()
    expect(screen.queryByText(/79점/)).not.toBeInTheDocument()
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
    const duties = within(screen.getByRole('tabpanel', { name: '주요업무 1' }))
    expect(duties.getByRole('button', { name: /서비스 운영 지표 개선/ })).toHaveAttribute('aria-current', 'true')
    expect(duties.getByRole('heading', { name: '서비스 운영 지표 개선' })).toBeVisible()
    expect(duties.getAllByText('해 봤음')).toHaveLength(2)
    expect(duties.getByText('운영 지표를 개선했습니다.')).toBeVisible()
    expect(duties.getByText('개선 수치를 추가해 보세요.')).toBeVisible()

    await user.click(screen.getByRole('tab', { name: '자격요건 1' }))
    const requirements = within(screen.getByRole('tabpanel', { name: '자격요건 1' }))
    expect(requirements.getByText('Java 경험')).toBeVisible()
    expect(requirements.getByText('PostgreSQL')).toBeVisible()
    expect(requirements.getByText('정규직')).toBeVisible()
    expect(requirements.getAllByText('공고에 없음')).toHaveLength(2)
    expect(requirements.queryByText('Kubernetes')).not.toBeInTheDocument()
    await user.click(requirements.getByRole('button', { name: '강점과 보완할 점 더 보기' }))
    expect(requirements.getByRole('heading', { name: '누락 키워드' })).toBeVisible()
    expect(requirements.getByText('Kubernetes')).toBeVisible()
    expect(requirements.queryByText('서비스 운영 지표 개선')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '분석 진행 상태' })).not.toBeInTheDocument()
  })

  it('#702 남은 횟수와 쪽수를 표시하고, 분석과 문장 첨삭이 끝날 때마다 횟수를 다시 받는다', async () => {
    const user = userEvent.setup()
    const quota = (remainingAnalysisCount: number) => authSessionPayload({ dailyAnalysisLimit: 5, remainingAnalysisCount })
    vi.mocked(globalThis.fetch).mockReset()
      .mockResolvedValueOnce(quota(4))
      .mockResolvedValueOnce(fileCheckPayload('READY', 3214, 2))
      .mockResolvedValueOnce(analysisPayload())
      .mockResolvedValueOnce(quota(3))
    await renderAuthenticatedApp()
    expect(screen.getByText('오늘 4번 남음')).toBeVisible()
    await fillJdAndResume(user)
    expect(await screen.findByText('2쪽, 3,214자 읽음')).toBeVisible()
    expect(screen.getByText('30초쯤 걸리고, 오늘 남은 4번 중 1번을 써요')).toBeVisible()

    await startAnalysis(user)
    expect(await screen.findByRole('heading', resultHeading)).toBeVisible()
    expect(await screen.findByText('오늘 3번 남음')).toBeVisible()

    vi.mocked(globalThis.fetch).mockResolvedValueOnce(sentencePayload()).mockResolvedValueOnce(quota(2))
    await user.click(screen.getByRole('button', { name: '문장 고치기' }))
    expect(await screen.findByText('오늘 2번 남음')).toBeVisible()
    expect(screen.getByRole('region', { name: '문장 고치기' })).toBeVisible()
  })

  it('#702 분석 뒤 남은 횟수를 받지 못하면 틀린 값 대신 비우고 결과는 그대로 둔다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch).mockReset()
      .mockResolvedValueOnce(authSessionPayload({ dailyAnalysisLimit: 5, remainingAnalysisCount: 0 }))
      .mockResolvedValueOnce(fileCheckPayload('READY', 3214))
      .mockResolvedValueOnce(analysisPayload())
      .mockRejectedValueOnce(new TypeError('network'))
    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    expect(await screen.findByText('3,214자 읽음')).toBeVisible()
    expect(screen.getByText('오늘 분석을 모두 썼어요. 한국 시간 자정이 지나면 다시 할 수 있어요')).toBeVisible()
    await startAnalysis(user)
    expect(await screen.findByRole('heading', resultHeading)).toBeVisible()
    await waitFor(() => expect(screen.queryByText(/번 남음/)).not.toBeInTheDocument())
    expect(screen.getByRole('heading', resultHeading)).toBeVisible()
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
    await startAnalysis(user)

    const notice = await screen.findByText(/오늘 분석 한도를 모두 썼어요/)
    expect(notice).toHaveTextContent(`남은 횟수 0/${limit}회`)
    expect(notice).toHaveTextContent(/다음 이용 가능 시각: 2026\. 9\. 18\. 오전 12:00 \(한국 시간\)/)
    expect(screen.queryByText('분석 결과를 분석 내역에 저장하지 못했습니다.')).not.toBeInTheDocument()
    expect(globalThis.fetch).toHaveBeenLastCalledWith('/api/analysis', expect.objectContaining({ body: expect.any(FormData) }))
    expect(screen.queryByRole('button', { name: '내보내기' })).not.toBeInTheDocument()
  })

  it('TC-06 JD 적합도가 실패해도 이력서 본문으로 문장을 고칠 수 있다', async () => {
    const user = userEvent.setup()
    const failureMessage = '요청을 처리하지 못했습니다.'
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(fileCheckPayload()).mockResolvedValueOnce(analysisPayload({
      match: { result: null, error: { code: 'GEMINI_API_REQUEST_FAILED', message: failureMessage } },
    }))

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await startAnalysis(user)

    expect(await screen.findByRole('heading', { name: '공고 적합도를 확인하지 못했어요' })).toBeVisible()
    await openSentences(user)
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
    await startAnalysis(user)
    expect(await screen.findByRole('heading', resultHeading)).toBeVisible()

    await user.click(screen.getByRole('button', { name: '문장 고치기' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('고칠 문장을 불러오지 못했어요.')
    expect(alert).toHaveTextContent('Gemini AI')
    expect(screen.getByRole('heading', resultHeading)).toBeVisible()
    expect(screen.getByRole('button', { name: '내보내기' })).toBeEnabled()
    expect(screen.getByRole('button', { name: '문장 고치기' })).toBeEnabled()
  })

  it('TC-06 구 응답의 요약과 빈 목록을 표시하고 TC-11 키보드로 세 탭을 이동한다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(fileCheckPayload()).mockResolvedValueOnce(analysisPayload({
      match: { result: { ...matchResult(), missingKeywords: [] }, error: null },
    }))

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await startAnalysis(user)

    const duties = await screen.findByRole('tab', { name: '주요업무 0' })
    expect(screen.getByRole('heading', resultHeading)).toBeVisible()
    expect(screen.getByText('표시할 주요업무가 없어요.')).toBeVisible()
    duties.focus()
    await user.keyboard('{ArrowRight}')
    const preferred = screen.getByRole('tab', { name: '우대사항 0' })
    expect(preferred).toHaveFocus()
    expect(preferred).toHaveAttribute('aria-selected', 'true')
    expect(duties).toHaveAttribute('tabindex', '-1')
    expect(screen.getByText('표시할 우대사항이 없어요.')).toBeVisible()
    await user.keyboard('{End}')
    expect(screen.getByRole('tab', { name: '자격요건 0' })).toHaveFocus()
    expect(screen.getByText('표시할 자격요건이 없어요.')).toBeVisible()
    expect(screen.queryByRole('heading', { name: '공고에 적힌 조건' })).not.toBeInTheDocument()
    await user.keyboard('{ArrowRight}')
    expect(duties).toHaveFocus()
    await openSentences(user, [])
  })

  it('이력서가 없으면 분석 시작 버튼이 비활성화되어 실행되지 않는다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()

    await goToResumeStep(user)
    const start = screen.getByRole('button', { name: '분석 시작' })
    await user.click(start)

    expect(start).toBeDisabled()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
  })

  it('짧은 JD는 파일이 있어도 분석 시작을 막고 업로드를 호출하지 않는다', async () => {
    const user = userEvent.setup()
    await renderAuthenticatedApp()

    await fillJd(user, '짧은 JD')
    await user.click(screen.getByRole('button', { name: '다음' }))

    expect(screen.getByRole('alert')).toHaveTextContent('JD 내용이 너무 짧습니다. 핵심 자격요건이 드러나도록 더 입력해주세요.')
    expect(screen.getByLabelText('공고 내용')).toHaveValue('짧은 JD')
    expect(screen.queryByLabelText('이력서 파일')).not.toBeInTheDocument()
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
    await pasteResume(user)
    await user.click(screen.getByRole('button', { name: '다음' }))
    await startAnalysis(user)

    expect(globalThis.fetch).toHaveBeenCalledWith('/api/analysis', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ jdText: validJdText, resumeText: resumeSourceText }),
    }))
    await openSentences(user)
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
    await startAnalysis(user)
    expect(await screen.findByRole('heading', resultHeading)).toBeVisible()

    await user.click(screen.getByRole('button', { name: '모의 면접' }))
    await user.type(screen.getByLabelText('지원 직무'), '백엔드 개발자')
    await user.click(screen.getByRole('button', { name: '질문 만들기' }))

    expect(await screen.findByRole('heading', { name: '장애 대응 경험을 설명해 주세요.' })).toBeInTheDocument()
    expect(screen.getByText('기술 선택 이유와 검증 방식을 함께 설명하세요.')).toBeInTheDocument()
  })

  it('TC-08 결과에서 Gap·누락 키워드를 보내고 근거가 약한 질문부터 보여 준 뒤 고른 질문을 연습한다', async () => {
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
    await startAnalysis(user)
    expect(await screen.findByRole('heading', { name: '주요업무 1개 모두 근거가 있어요' })).toBeVisible()

    await user.click(screen.getByRole('button', { name: '면접 예상 질문' }))
    const page = within(await screen.findByRole('region', { name: '면접 예상 질문' }))
    expect(await page.findByRole('heading', { name: '물어볼 만한 질문 4개를 골랐어요' })).toBeVisible()
    const interviewCall = vi.mocked(globalThis.fetch).mock.calls.find(([url]) => String(url).includes('/api/interview/preview'))
    expect(JSON.parse(String(interviewCall?.[1]?.body)).analysisContext).toEqual({
      gaps: ['테스트 자동화 사례를 더 드러내면 좋습니다.'],
      missingKeywords: ['Kubernetes'],
    })

    expect(page.getAllByRole('listitem').map(({ textContent }) => textContent)).toEqual([
      '1Kubernetes 운영 경험이 있나요?근거 없음: Kubernetes',
      '2테스트 자동화 사례를 설명해 주세요.근거 없음: 테스트 자동화 사례를 더 드러내면 좋습니다.',
      '3협업 개선 경험을 설명해 주세요.',
      '4배포 경험을 설명해 주세요.이력서에 있음: 배포 자동화',
    ])
    expect(page.getByText('Gap 질문부터 준비하세요.')).toBeVisible()
    const chosen = within(page.getByRole('region', { name: '고른 질문' }))
    expect(chosen.getByRole('heading', { name: 'Kubernetes 운영 경험이 있나요?' })).toBeVisible()
    await user.click(page.getByRole('button', { name: /테스트 자동화 사례를 설명해 주세요/ }))
    expect(chosen.getByText('도입 범위와 효과를 말하세요.')).toBeVisible()
    await user.click(chosen.getByRole('button', { name: '이 질문 연습하기' }))
    expect(screen.getByRole('heading', { name: '테스트 자동화 사례를 설명해 주세요.' })).toHaveFocus()
  })

  it('폰에서는 질문을 누른 자리에서 준비 방법을 펼치고 접는다', async () => {
    stubPhoneWidth()
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(fileCheckPayload())
      .mockResolvedValueOnce(analysisPayload())
      .mockResolvedValueOnce(mockJsonResponse({ success: true, data: {
        questions: [{ question: '배포 경험을 설명해 주세요.', category: 'experience', keypoints: '배포 검증 방법을 말하세요.' }],
        strategy: '', summary: '',
      } }))
    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await startAnalysis(user)
    await user.click(await screen.findByRole('button', { name: /면접 예상 질문/ }))

    const toggle = await screen.findByRole('button', { name: /배포 경험을 설명해 주세요/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('배포 검증 방법을 말하세요.')).not.toBeInTheDocument()
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('배포 검증 방법을 말하세요.')).toBeVisible()
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
  })

  it('AC-07 / TC-07 문장을 하나씩 반영하거나 건너뛰고 고친 이력서를 복사한다', async () => {
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const sentenceEdits = [
      { ...edits[0], responsibility: '테스트 자동화 운영' },
      { original: '배포 파이프라인', improved: '배포 파이프라인 구성', reason: '무엇을 했는지 짧아요.' },
      { original: '이력서에 없는 문장', improved: '바꿀 수 없는 문장', reason: '원문을 찾지 못해요.' },
    ]
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(fileCheckPayload()).mockResolvedValueOnce(analysisPayload({
      match: { result: { ...matchResult(), responsibilities: [
        { item: '서비스 설계', verdict: 'DONE', evidence: ['서비스 설계와 운영'], advice: '' },
        { item: '테스트 자동화 운영', verdict: 'SIMILAR', evidence: ['테스트 자동화'], advice: '역할을 적어 보세요.' },
      ] }, error: null },
    }))
    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await startAnalysis(user)
    await openSentences(user, sentenceEdits)

    const card = () => within(screen.getByRole('region', { name: '문장 고치기' }))
    expect(screen.getByRole('button', { name: /테스트 자동화 운영.*고칠 문장 1개/ })).toHaveAttribute('aria-current', 'true')
    expect(card().getByRole('heading', { name: '테스트 자동화 운영' })).toHaveFocus()
    expect(card().getByText(edits[0].reason)).toBeVisible()
    expect(card().getByText('AI가 쓴 문장이에요. 실제로 한 일과 맞는지 확인하고 반영해 주세요.')).toBeVisible()
    await user.click(card().getByRole('button', { name: '반영하고 다음' }))
    expect(card().getByText('배포 파이프라인 구성')).toBeVisible()
    await user.click(card().getByRole('button', { name: '건너뛰기' }))
    expect(card().getByText(/위치를 찾지 못해 복사만/)).toBeVisible()
    expect(card().queryByRole('button', { name: /반영하고/ })).not.toBeInTheDocument()
    await user.click(card().getByRole('button', { name: '건너뛰기' }))

    expect(screen.getByRole('heading', { name: '1문장을 반영했어요' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: '고친 이력서 전체 복사' }))
    expect(writeText).toHaveBeenCalledWith(resumeSourceText.replace('테스트 자동화', edits[0].improved))
    expect(await screen.findByText('이력서 전체를 복사했어요.')).toBeVisible()

    const revised = within(screen.getByRole('region', { name: '고친 이력서' }))
    await user.click(revised.getByRole('button', { name: edits[0].improved }))
    expect(card().getByText('이력서에 반영한 문장이에요.')).toBeVisible()
    await user.click(card().getByRole('button', { name: '반영 취소' }))
    expect(card().getByRole('button', { name: '반영하고 마치기' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: '이력서' }))
    expect(screen.getByRole('heading', { name: '내 이력서' })).toBeVisible()
    expect(vi.mocked(globalThis.fetch).mock.calls.filter(([url]) => url === '/api/analysis/sentence')).toHaveLength(1)
  })

  it('#702 빈칸을 모두 채워야 문장을 반영하고, 채운 값으로 고친 이력서와 인쇄 문장을 만든다', async () => {
    const user = userEvent.setup()
    const improved = '테스트 자동화로 [어떤 오류]를 배포 전에 찾았습니다.'
    const sentenceEdits = [{
      ...edits[0], improved, blanks: [{ start: 9, end: 16, label: '어떤 오류' }], unverifiedWords: ['찾았습니다'],
    }]
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(fileCheckPayload()).mockResolvedValueOnce(analysisPayload())
    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await startAnalysis(user)
    await openSentences(user, sentenceEdits)

    const card = within(screen.getByRole('region', { name: '문장 고치기' }))
    const apply = card.getByRole('button', { name: '반영하고 마치기' })
    expect(card.getByText('이력서에 없는 말이 있어요: 찾았습니다')).toBeVisible()
    const printed = () => document.querySelector('.result-print')
    expect(printed()).toHaveTextContent('빈칸을 채우지 않은 문장 1개는 뺐어요.')
    expect(printed()).not.toHaveTextContent('[어떤 오류]')
    expect(apply).toBeDisabled()
    await user.type(card.getByRole('textbox', { name: '어떤 오류' }), ' ')
    expect(apply).toBeDisabled()
    await user.type(card.getByRole('textbox', { name: '어떤 오류' }), '권한 누락')
    await user.click(apply)

    const filled = '테스트 자동화로 권한 누락을 배포 전에 찾았습니다.'
    const revised = within(screen.getByRole('region', { name: '고친 이력서' }))
    await user.click(revised.getByRole('button', { name: filled }))
    const applied = within(screen.getByRole('region', { name: '문장 고치기' }))
    expect(applied.queryByRole('textbox')).not.toBeInTheDocument()
    expect(applied.getByText(filled)).toBeVisible()
    expect(printed()).toHaveTextContent(filled)
    expect(printed()).not.toHaveTextContent('뺐어요')
    await user.click(applied.getByRole('button', { name: '반영 취소' }))
    expect(applied.getByRole('textbox', { name: '어떤 오류' })).toHaveValue(' 권한 누락')
  })

  it('JD 적합도 결과가 없으면 분석 근거 없이 기존 방식으로 면접 질문을 생성한다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(fileCheckPayload())
      .mockResolvedValueOnce(analysisPayload({ match: { result: null, error: { code: 'GEMINI_API_REQUEST_FAILED', message: '요청을 처리하지 못했습니다.' } } }))

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await startAnalysis(user)
    await openSentences(user)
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
    await user.click(screen.getByRole('button', { name: '질문 만들기' }))

    expect(await screen.findByRole('heading', { name: '장애 대응 경험을 설명해 주세요.' })).toBeInTheDocument()
    const interviewCall = vi.mocked(globalThis.fetch).mock.calls.find(([url]) => String(url).includes('/api/interview/preview'))
    expect(JSON.parse(String(interviewCall?.[1]?.body))).not.toHaveProperty('analysisContext')
    await user.click(within(screen.getByRole('navigation', { name: '주요 내비게이션' })).getByRole('button', { name: '분석 결과' }))
    await user.click(screen.getByRole('button', { name: '면접 예상 질문' }))
    expect(screen.getAllByText('상황과 결과를 말하세요.')[0]).toBeVisible()
    expect(screen.queryByText(/근거 없음:/)).not.toBeInTheDocument()
  })

  it('AC-02 / TC-02 다시 연 결과와 마크다운에 AI 품질 점수 없이 분석을 표시하고 인쇄할 수 있다', async () => {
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
    await startAnalysis(user)
    await screen.findByRole('heading', resultHeading)
    expect(screen.queryByText(/AI 분석 품질|quality-v1|96/)).not.toBeInTheDocument()
    await openSentences(user)

    const nav = within(screen.getByRole('navigation', { name: '주요 내비게이션' }))
    await user.click(nav.getByRole('button', { name: '새 분석' }))
    expect(screen.queryByRole('heading', resultHeading)).not.toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: '내 이력서' })).getByText('resume.pdf')).toBeVisible()
    await user.click(nav.getByRole('button', { name: '분석 결과' }))
    expect(await screen.findByRole('heading', resultHeading)).toBeVisible()
    expect(vi.mocked(globalThis.fetch).mock.calls.filter(([url]) => url === '/api/analysis')).toHaveLength(1)
    expect(vi.mocked(globalThis.fetch).mock.calls.some(([url]) => String(url).includes('/api/analysis-histories'))).toBe(false)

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
    await user.click(screen.getByRole('button', { name: '본문 붙여넣기' }))
    await user.click(screen.getByLabelText('공고 내용'))
    await user.paste(validJdText)

    cleanup()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(authSessionPayload())
    await renderAuthenticatedApp()
    await user.click(screen.getByRole('button', { name: '본문 붙여넣기' }))
    expect(screen.getByLabelText('공고 내용')).toHaveValue('')
  })

  it('AC-05 / TC-05 단계를 오가도 JD와 이력서 파일을 보존하고 화면 제목으로 포커스를 옮긴다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(fileCheckPayload())
    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    expect(within(screen.getByRole('region', { name: '내 이력서' })).getByText('resume.pdf')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '공고 바꾸기' }))
    expect(screen.getByLabelText('공고 내용')).toHaveValue(validJdText)
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()

    await user.click(screen.getByRole('button', { name: '다음' }))
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
    expect(within(screen.getByRole('region', { name: '내 이력서' })).getByText('resume.pdf')).toBeInTheDocument()
    expect(globalThis.fetch).toHaveBeenCalledTimes(2)
  })

  it('분석을 시작하고 중복 제출을 막는다', async () => {
    const user = userEvent.setup()
    let resolveAnalysis: (value: Response) => void = () => {}
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(fileCheckPayload())
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveAnalysis = resolve }))

    await renderAuthenticatedApp()
    await fillJdAndResume(user)
    await user.dblClick(screen.getByRole('button', { name: '분석 시작' }))

    expect(screen.getByRole('region', { name: '분석 진행 상태' })).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByRole('button', { name: '다른 공고로 새 분석' })).not.toBeInTheDocument()
    resolveAnalysis(await analysisPayload())
    expect(await screen.findByRole('heading', resultHeading)).toBeVisible()
    expect(globalThis.fetch).toHaveBeenCalledTimes(3)

    await user.click(within(screen.getByRole('region', { name: '분석 결과' })).getByRole('button', { name: '다른 공고로 새 분석' }))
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
    await startAnalysis(user)
    expect(await screen.findByRole('heading', resultHeading)).toBeVisible()

    await user.click(screen.getByRole('button', { name: '자기소개서 초안' }))
    const section = screen.getByRole('region', { name: '자기소개서 초안' })
    await user.type(within(section).getByLabelText('1번 문항'), '협업 경험')
    await user.clear(within(section).getByLabelText('1번 글자 수 제한'))
    await user.type(within(section).getByLabelText('1번 글자 수 제한'), '200')
    await user.click(within(section).getByRole('button', { name: '초안 만들기' }))

    expect(await within(section).findByRole('article', { name: '1번 문항 결과' })).toBeInTheDocument()
    const [, request] = vi.mocked(globalThis.fetch).mock.calls[3]
    expect(JSON.parse(String(request?.body))).toEqual({ resumeText: resumeSourceText, questions: [{ text: '협업 경험', maxLength: 200 }] })

    await user.click(within(section).getByRole('button', { name: '분석 결과' }))
    expect(section).not.toBeVisible()
    await user.click(screen.getByRole('button', { name: '자기소개서 초안' }))
    expect(within(section).getByRole('textbox', { name: '초안' })).toHaveValue(resumeSourceText)
    await user.click(within(section).getByRole('button', { name: '분석 결과' }))
    await user.click(screen.getByRole('button', { name: '다른 공고로 새 분석' }))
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
    const input = screen.getByLabelText('이력서 파일')
    const next = screen.getByRole('button', { name: '분석 시작' })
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

    const input = screen.getByLabelText('이력서 파일')
    const next = screen.getByRole('button', { name: '분석 시작' })
    expect(input).toHaveAccessibleDescription(/파일에서 텍스트를 충분히 읽지 못했습니다/)
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(next).toBeDisabled()
    expect(fetchMock).toHaveBeenCalledTimes(2)

    if (recovery === '파일 교체') {
      fetchMock.mockResolvedValueOnce(fileCheckPayload())
      await user.upload(input, new File(['replacement'], 'replacement.docx'))
    } else {
      await pasteResume(user)
      await user.click(screen.getByRole('button', { name: '다음' }))
    }

    expect(screen.queryByText(/파일에서 텍스트를 충분히 읽지 못했습니다/)).not.toBeInTheDocument()
    fetchMock.mockResolvedValueOnce(analysisPayload())
    await startAnalysis(user)
    expect(await screen.findByRole('heading', resultHeading)).toBeVisible()
    await openSentences(user)
  })

  it('네트워크 오류를 파일 입력에 연결하고 같은 파일을 다시 선택해 복구한다', async () => {
    const user = userEvent.setup()
    const file = makeResumeFile()
    vi.mocked(globalThis.fetch).mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(fileCheckPayload())
    await renderAuthenticatedApp()
    await goToResumeStep(user)

    const input = screen.getByLabelText('이력서 파일')
    const next = screen.getByRole('button', { name: '분석 시작' })
    await user.upload(input, file)
    expect(input).toHaveAccessibleDescription(/네트워크 연결을 확인해 주세요.*파일을 다시 선택하거나/)
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(next).toBeDisabled()

    await user.upload(input, file)
    expect(input).not.toHaveAttribute('aria-invalid')
    expect(next).toBeEnabled()
  })
})
