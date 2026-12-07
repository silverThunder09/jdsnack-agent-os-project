import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../App'

const validJdText =
  'Spring Boot 기반 REST API 개발과 운영 경험이 필요하며, 테스트 자동화와 협업 경험을 중요하게 봅니다.'
const resumeSourceText =
  'Spring Boot 기반 서비스 설계와 운영, 테스트 자동화, 협업 개선 경험이 있습니다. REST API를 설계했습니다.'

function jsonResponse(payload: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload } as Response
}

function success(data: unknown, status = 200) {
  return jsonResponse({ success: true, data, error: null, timestamp: '' }, status)
}

function failure(code: string, message: string, status: number) {
  return jsonResponse({ success: false, data: null, error: { code, message }, timestamp: '' }, status)
}

function authSession() {
  return success({ authenticated: true, user: { id: 'user-1', email: 'user@example.com', displayName: '테스트 사용자' } })
}

function analysisResult() {
  return success({
    resumeText: resumeSourceText,
    match: null,
    ats: {
      result: {
        atsScore: 72,
        summary: 'ATS 진단 요약입니다.',
        strengths: [],
        risks: [],
        suggestions: [],
        matchedKeywords: ['Spring Boot'],
        missingKeywords: [],
        formatChecks: [],
      },
      error: null,
    },
    sentence: null,
  })
}

async function goToResumeStep(user: ReturnType<typeof userEvent.setup>) {
  render(<App />)
  await screen.findByRole('heading', { name: '새로운 분석 시작' })
  await user.click(screen.getByRole('tab', { name: 'JD 내용 붙여넣기' }))
  await user.click(screen.getByLabelText('JD 내용 붙여넣기'))
  await user.paste(validJdText)
  await user.click(screen.getByRole('button', { name: '다음 →' }))
}

function fetchCall(index: number) {
  const [url, init] = vi.mocked(globalThis.fetch).mock.calls[index]
  return { url, init: init as RequestInit }
}

describe('저장된 이력서 재사용', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(authSession())
    window.localStorage.clear()
    window.history.replaceState({}, '', '/')
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('입력한 텍스트 이력서를 이름을 붙여 저장하고 보관 안내를 보여준다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(success({ id: 'resume-1', name: '백엔드 이력서' }, 201))
    await goToResumeStep(user)

    await user.click(screen.getByRole('tab', { name: '텍스트 입력' }))
    expect(screen.queryByLabelText('저장할 이력서 이름')).not.toBeInTheDocument()
    await user.click(screen.getByLabelText('이력서 내용'))
    await user.paste(resumeSourceText)
    expect(screen.getByText(/이력서 텍스트가 계정에 보관되어/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('저장할 이력서 이름'), '  백엔드 이력서 ')
    await user.click(screen.getByRole('button', { name: '이력서 저장' }))

    expect(await screen.findByText(/‘백엔드 이력서’ 이력서를 저장했습니다/)).toBeInTheDocument()
    const { url, init } = fetchCall(1)
    expect(url).toBe('/api/saved-resumes')
    expect(init.method).toBe('POST')
    expect(JSON.parse(String(init.body))).toEqual({ name: '백엔드 이력서', resumeText: resumeSourceText })
  })

  it('업로드한 파일은 multipart로 저장을 요청한다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(success({ id: 'resume-2', name: '파일 이력서' }, 201))
    await goToResumeStep(user)

    await user.upload(screen.getByLabelText('파일 선택'), new File([resumeSourceText], 'resume.pdf', { type: 'application/pdf' }))
    await user.type(screen.getByLabelText('저장할 이력서 이름'), '파일 이력서')
    await user.click(screen.getByRole('button', { name: '이력서 저장' }))

    expect(await screen.findByText(/‘파일 이력서’ 이력서를 저장했습니다/)).toBeInTheDocument()
    const form = fetchCall(1).init.body as FormData
    expect(form.get('name')).toBe('파일 이력서')
    expect(form.get('resumeFile')).toBeInstanceOf(File)
  })

  it('저장 상한을 넘기면 거부 안내를 보여준다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(failure(
      'SAVED_RESUME_LIMIT_REACHED',
      '이력서는 최대 5개까지 저장할 수 있습니다. 저장된 이력서를 삭제한 뒤 다시 시도해 주세요.',
      409,
    ))
    await goToResumeStep(user)

    await user.click(screen.getByRole('tab', { name: '텍스트 입력' }))
    await user.click(screen.getByLabelText('이력서 내용'))
    await user.paste(resumeSourceText)
    await user.type(screen.getByLabelText('저장할 이력서 이름'), '여섯 번째')
    await user.click(screen.getByRole('button', { name: '이력서 저장' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('최대 5개까지 저장할 수 있습니다')
    expect(screen.queryByText(/이력서를 저장했습니다/)).not.toBeInTheDocument()
  })

  it('저장된 이력서를 골라 바로 다음 단계로 가고 ID로 분석을 요청한다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(success([{ id: 'resume-1', name: '백엔드 이력서' }, { id: 'resume-2', name: '플랫폼 이력서' }]))
      .mockResolvedValueOnce(analysisResult())
    await goToResumeStep(user)

    await user.click(screen.getByRole('tab', { name: '저장된 이력서' }))
    expect(await screen.findByText('백엔드 이력서')).toBeInTheDocument()
    expect(fetchCall(1).url).toBe('/api/saved-resumes')
    await user.click(screen.getByRole('button', { name: '플랫폼 이력서 사용' }))

    expect(screen.getByRole('region', { name: '입력 내용 확인' })).toHaveTextContent('저장된 이력서 · 플랫폼 이력서')
    await user.click(screen.getByRole('button', { name: '분석 시작하기 →' }))

    expect(await screen.findByText('72점')).toBeInTheDocument()
    const { url, init } = fetchCall(2)
    expect(url).toBe('/api/analysis')
    const body = JSON.parse(String(init.body))
    expect(body.savedResumeId).toBe('resume-2')
    expect(body).not.toHaveProperty('resumeText')
  })

  it('저장된 이력서 탭에서 선택하지 않으면 다음 단계로 갈 수 없다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(success([]))
    await goToResumeStep(user)

    await user.click(screen.getByRole('tab', { name: '저장된 이력서' }))
    expect(await screen.findByText(/저장된 이력서가 없습니다/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '다음 →' }))

    expect(screen.getByRole('alert')).toHaveTextContent('사용할 저장된 이력서를 선택해 주세요.')
  })

  it('저장된 이력서 이름을 바꾸고 확인 후 영구 삭제한다', async () => {
    const user = userEvent.setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.mocked(globalThis.fetch)
      .mockResolvedValueOnce(success([{ id: 'resume-1', name: '백엔드 이력서' }]))
      .mockResolvedValueOnce(success({ id: 'resume-1', name: '새 이름' }))
      .mockResolvedValueOnce({ ok: true, status: 204, json: async () => { throw new Error('no body') } } as unknown as Response)
    await goToResumeStep(user)

    await user.click(screen.getByRole('tab', { name: '저장된 이력서' }))
    await user.click(await screen.findByRole('button', { name: '백엔드 이력서 이름 변경' }))
    const input = screen.getByLabelText('새 이력서 이름')
    await user.clear(input)
    await user.type(input, '새 이름')
    await user.click(screen.getByRole('button', { name: '이름 저장' }))

    const list = screen.getByRole('region', { name: '저장된 이력서 목록' })
    expect(await within(list).findByText('새 이름')).toBeInTheDocument()
    expect(fetchCall(2).url).toBe('/api/saved-resumes/resume-1')
    expect(fetchCall(2).init.method).toBe('PATCH')
    expect(JSON.parse(String(fetchCall(2).init.body))).toEqual({ name: '새 이름' })

    await user.click(screen.getByRole('button', { name: '새 이름 삭제' }))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('영구 삭제'))
    expect(await screen.findByText(/저장된 이력서가 없습니다/)).toBeInTheDocument()
    expect(fetchCall(3).url).toBe('/api/saved-resumes/resume-1')
    expect(fetchCall(3).init.method).toBe('DELETE')
  })

  it('삭제 확인을 취소하면 요청하지 않는다', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(success([{ id: 'resume-1', name: '백엔드 이력서' }]))
    await goToResumeStep(user)

    await user.click(screen.getByRole('tab', { name: '저장된 이력서' }))
    await user.click(await screen.findByRole('button', { name: '백엔드 이력서 삭제' }))

    expect(globalThis.fetch).toHaveBeenCalledTimes(2)
    expect(screen.getByText('백엔드 이력서')).toBeInTheDocument()
  })
})
