import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CoverLetterSection } from './CoverLetterSection'
import { countCharacters } from './coverLetterUtils'

const resumeText = '결제 API 응답 시간을 40% 줄였습니다.\n협업 리뷰를 운영했습니다.'

function json(payload: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload } as Response
}

const answers = [
  {
    question: '협업 경험',
    maxLength: 100,
    experiences: ['협업 리뷰를 운영했습니다.'],
    outline: ['협업 리뷰를 운영했습니다.', '결제 API 응답 시간을 40% 줄였습니다.'],
    draft: '협업 리뷰를 운영했습니다. 결제 API 응답 시간을 40% 줄였습니다.',
    status: 'READY',
  },
  { question: '해외 영업 실적', maxLength: 300, experiences: [], outline: [], draft: '', status: 'INSUFFICIENT_EVIDENCE' },
  {
    question: '성과',
    maxLength: 5,
    experiences: ['결제 API 응답 시간을 40% 줄였습니다.'],
    outline: ['결제 API 응답 시간을 40% 줄였습니다.'],
    draft: '',
    status: 'LIMIT_TOO_SHORT',
  },
]

async function fillRow(user: ReturnType<typeof userEvent.setup>, index: number, text: string, limit: string) {
  await user.type(screen.getByLabelText(`${index}번 문항`), text)
  const limitInput = screen.getByLabelText(`${index}번 글자 수 제한`)
  await user.clear(limitInput)
  await user.type(limitInput, limit)
}

describe('자기소개서 초안 섹션 (TC-01·TC-02·TC-03)', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('문항은 다섯 개까지 추가하고 삭제할 수 있다', async () => {
    const user = userEvent.setup()
    render(<CoverLetterSection resumeText={resumeText} onBack={vi.fn()} />)

    const add = screen.getByRole('button', { name: /문항 추가/ })
    for (let count = 0; count < 4; count++) await user.click(add)

    expect(screen.getByLabelText('5번 문항')).toBeInTheDocument()
    expect(add).toBeDisabled()
    expect(add).toHaveTextContent('5/5')
    await user.click(screen.getByRole('button', { name: '3번 문항 삭제' }))
    expect(screen.queryByLabelText('5번 문항')).not.toBeInTheDocument()
    expect(add).toBeEnabled()
  })

  it('문항별 경험 후보·개요·초안·글자 수와 근거 부족·글자 수 부족 안내를 입력 순서대로 보여준다', async () => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(json({ success: true, data: { answers } }))
    render(<CoverLetterSection resumeText={resumeText} onBack={vi.fn()} />)

    await fillRow(user, 1, '협업 경험', '100')
    await user.click(screen.getByRole('button', { name: /문항 추가/ }))
    await fillRow(user, 2, '해외 영업 실적', '300')
    await user.click(screen.getByRole('button', { name: /문항 추가/ }))
    await fillRow(user, 3, '성과', '5')
    await user.click(screen.getByRole('button', { name: '초안 만들기' }))

    expect(globalThis.fetch).toHaveBeenCalledWith('/api/analysis/cover-letter', expect.objectContaining({
      method: 'POST',
      credentials: 'include',
    }))
    const [, request] = vi.mocked(globalThis.fetch).mock.calls[0]
    expect(JSON.parse(String(request?.body))).toEqual({
      resumeText,
      questions: [
        { text: '협업 경험', maxLength: 100 },
        { text: '해외 영업 실적', maxLength: 300 },
        { text: '성과', maxLength: 5 },
      ],
    })

    const first = await screen.findByRole('article', { name: '1번 문항 결과' })
    expect(within(first).getByRole('heading', { name: '협업 경험' })).toBeInTheDocument()
    expect(within(first).getByText('이력서에서 가져온 문장').nextElementSibling).toHaveTextContent('협업 리뷰를 운영했습니다.')
    expect(within(first).getAllByRole('listitem').map((item) => item.textContent)).toContain('결제 API 응답 시간을 40% 줄였습니다.')
    const draft = within(first).getByRole('textbox', { name: '초안' })
    expect(draft).toHaveValue(answers[0].draft)
    expect(within(first).getByText(`${countCharacters(answers[0].draft)} / 100자`)).toBeInTheDocument()

    await user.type(draft, ' 고쳤습니다.')
    await user.click(screen.getByRole('button', { name: '문항 2' }))
    const second = screen.getByRole('article', { name: '2번 문항 결과' })
    expect(within(second).getByText(/근거 부족/)).toBeInTheDocument()
    expect(within(second).queryByRole('textbox')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '다음 문항' }))
    const third = screen.getByRole('article', { name: '3번 문항 결과' })
    expect(within(third).getByText(/글자 수 부족/)).toBeInTheDocument()
    expect(within(third).getByText('이력서에서 가져온 문장')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '문항 1' }))
    expect(screen.getByRole('textbox', { name: '초안' })).toHaveValue(`${answers[0].draft} 고쳤습니다.`)
  })

  it.each([5, 8])('AC-01 TC-02 자기소개서 한도 %i회 초과 시 남은 횟수와 서울 초기화 시각을 안내한다', async (limit) => {
    const user = userEvent.setup()
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(json({
      success: false,
      data: null,
      error: {
        code: 'AI_QUOTA_EXCEEDED',
        message: '오늘 사용할 수 있는 AI 분석 횟수를 초과했습니다.',
        metadata: { ...(limit === 5 ? { quotaType: 'ANALYSIS' } : {}), limit, remaining: 0, resetAt: '2026-12-08T00:00:00+09:00', retryAfter: 100 },
      },
    }, 429))
    render(<CoverLetterSection resumeText={resumeText} onBack={vi.fn()} />)

    await fillRow(user, 1, '협업 경험', '100')
    await user.click(screen.getByRole('button', { name: '초안 만들기' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('오늘 분석 한도를 모두 썼어요.')
    expect(alert).toHaveTextContent(`남은 횟수 0/${limit}회`)
    expect(alert).toHaveTextContent(/다음 이용 가능 시각: 2026\. 12\. 8\. 오전 12:00 \(한국 시간\)/)
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
  })

  it('빈 문항이나 범위를 벗어난 제한은 요청하지 않고 안내한다', async () => {
    const user = userEvent.setup()
    render(<CoverLetterSection resumeText={resumeText} onBack={vi.fn()} />)

    await user.click(screen.getByRole('button', { name: '초안 만들기' }))
    expect(screen.getByRole('alert')).toHaveTextContent('1번 문항: 문항을 입력해주세요.')

    await fillRow(user, 1, '협업 경험', '3001')
    await user.click(screen.getByRole('button', { name: '초안 만들기' }))
    expect(screen.getByRole('alert')).toHaveTextContent('글자 수 제한은 1~3,000 사이 정수로 입력해주세요.')
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it('제출 중에는 입력을 잠그고 진행 상태를 알린다', async () => {
    const user = userEvent.setup()
    let resolve: (value: Response) => void = () => {}
    vi.mocked(globalThis.fetch).mockImplementationOnce(() => new Promise<Response>((done) => { resolve = done }))
    render(<CoverLetterSection resumeText={resumeText} onBack={vi.fn()} />)

    await fillRow(user, 1, '협업 경험', '100')
    await user.click(screen.getByRole('button', { name: '초안 만들기' }))

    expect(screen.getByRole('status')).toHaveTextContent('초안을 만들고 있습니다')
    expect(screen.getByLabelText('1번 문항')).toBeDisabled()
    resolve(json({ success: true, data: { answers: [answers[0]] } }))
    expect(await screen.findByRole('article', { name: '1번 문항 결과' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '문항 고치기' }))
    expect(screen.getByLabelText('1번 문항')).toBeEnabled()
    expect(screen.getByLabelText('1번 문항')).toHaveValue('협업 경험')
  })

  it('글자 수는 공백·줄바꿈·보조 평면 문자를 한 글자로 센다', () => {
    expect(countCharacters('가😀\nA ')).toBe(5)
  })
})
