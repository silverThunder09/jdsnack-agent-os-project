import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import type { InterviewPreviewResult } from '../../types/diagnosis'
import { InterviewWorkspace } from './InterviewWorkspace'

const preview: InterviewPreviewResult = {
  questions: ['배포 경험을 설명해 주세요.', '장애 대응 경험을 설명해 주세요.'].map((question) => ({
    question, category: 'experience', keypoints: '역할과 결과',
  })),
  strategy: '내가 맡은 일을 구체적으로 설명해 보세요.',
  summary: '질문을 준비했어요.',
}
const resumeText = '이력서 본문'
const jdText = '공고 본문'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('TC-09·13: 1,000자 경계, 실패 복구, 진행 수, 답변 다시 쓰기와 저장소 미기록을 검증한다', async () => {
  const user = userEvent.setup()
  const beforeStorage = [{ ...localStorage }, { ...sessionStorage }]
  const fetchMock = vi.fn()
    .mockResolvedValueOnce({ ok: false, json: async () => ({ error: { code: 'GEMINI_API_REQUEST_FAILED', message: '피드백 요청이 지연됐어요.' } }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: { good: '역할 설명', add: '검증 방법', caution: '성과 구분' } }) })
  vi.stubGlobal('fetch', fetchMock)
  render(<InterviewWorkspace preview={preview} initialIndex={0} jobTitle="백엔드" resumeText={resumeText} jdText={jdText} />)

  await user.click(screen.getByRole('button', { name: '건너뛰기' }))
  expect(screen.getByRole('heading', { name: preview.questions[1].question })).toHaveFocus()
  expect(screen.getByText(/0개 답함/)).toBeInTheDocument()
  const listButton = screen.getByRole('button', { name: '질문 목록' })
  expect(listButton).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('navigation', { name: '질문 목록' })).not.toBeInTheDocument()
  await user.click(listButton)
  const nav = within(screen.getByRole('navigation', { name: '질문 목록' }))
  expect(nav.getByText('내가 맡은 일을 구체적으로 설명해 보세요.')).toBeVisible()
  await user.click(nav.getByRole('button', { name: /질문 1/ }))
  expect(screen.queryByRole('navigation', { name: '질문 목록' })).not.toBeInTheDocument()
  await user.click(screen.getByText('답변 포인트 보기'))
  expect(screen.getByText('역할과 결과')).toBeVisible()

  const answer = screen.getByRole('textbox', { name: '내 답변' })
  const submit = screen.getByRole('button', { name: '피드백 받기' })
  expect(submit).toBeDisabled()
  fireEvent.change(answer, { target: { value: '가'.repeat(1_001) } })
  expect(submit).toBeDisabled()
  expect(fetchMock).not.toHaveBeenCalled()
  const text = '가'.repeat(1_000)
  fireEvent.change(answer, { target: { value: text } })
  await user.click(submit)
  expect(await screen.findByRole('alert')).toHaveTextContent('피드백 요청이 지연됐어요.')
  expect(answer).toHaveValue(text)
  expect(screen.getByText(/0개 답함/)).toBeInTheDocument()

  await user.click(submit)
  expect(await screen.findByRole('heading', { name: '피드백' })).toHaveFocus()
  expect(screen.queryByRole('textbox', { name: '내 답변' })).not.toBeInTheDocument()
  for (const label of ['잘한 점', '보탤 점', '조심할 점']) expect(screen.getByText(label)).toBeVisible()
  expect(screen.getByText(/1개 답함/)).toBeInTheDocument()
  expect(fetchMock).toHaveBeenCalledTimes(2)
  const [url, request] = fetchMock.mock.calls[1]
  expect(url).toBe('/api/interview/feedback')
  expect(JSON.parse(request.body)).toEqual({ question: preview.questions[0].question, answer: text, resumeText, jdText })

  await user.click(screen.getByRole('button', { name: '다음 질문' }))
  expect(screen.getByRole('textbox', { name: '내 답변' })).toHaveValue('')
  await user.click(screen.getByRole('button', { name: '질문 목록' }))
  await user.click(screen.getByRole('button', { name: /질문 1.*답변 완료/ }))
  await user.click(screen.getByRole('button', { name: '다시 답하기' }))
  expect(screen.getByRole('textbox', { name: '내 답변' })).toHaveValue(text)
  expect([{ ...localStorage }, { ...sessionStorage }]).toEqual(beforeStorage)
})

it('TC-09: 질문을 이동해도 늦게 도착한 피드백은 제출한 질문에 붙는다', async () => {
  const user = userEvent.setup()
  let resolveFeedback: (result: unknown) => void = () => {}
  vi.stubGlobal('fetch', vi.fn(() => new Promise((resolve) => { resolveFeedback = resolve })))
  render(<InterviewWorkspace preview={preview} initialIndex={0} jobTitle="" resumeText={resumeText} jdText={jdText} />)
  await user.type(screen.getByRole('textbox', { name: '내 답변' }), '배포 자동화를 적용했습니다.')
  const submit = screen.getByRole('button', { name: '피드백 받기' })
  await user.click(submit)
  expect(submit).toBeDisabled()
  await user.click(screen.getByRole('button', { name: '질문 목록' }))
  await user.click(screen.getByRole('button', { name: /질문 2/ }))
  await act(async () => resolveFeedback({ ok: true, json: async () => ({ success: true, data: { good: '배포 피드백', add: '검증', caution: '성과' } }) }))
  expect(screen.getByRole('heading', { name: preview.questions[1].question })).toHaveFocus()
  expect(screen.queryByText('배포 피드백')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: '질문 목록' }))
  await user.click(screen.getByRole('button', { name: /질문 1.*답변 완료/ }))
  expect(screen.getByText('배포 피드백')).toBeVisible()
})

it('TC-09: 질문 목록은 Esc로 닫고 목록 버튼으로 포커스를 돌린다', async () => {
  const user = userEvent.setup()
  render(<InterviewWorkspace preview={preview} initialIndex={1} jobTitle="" resumeText={resumeText} jdText={jdText} />)
  expect(screen.getByText('2 / 2')).toBeInTheDocument()
  const listButton = screen.getByRole('button', { name: '질문 목록' })
  await user.click(listButton)
  const current = screen.getByRole('button', { name: /질문 2/ })
  expect(current).toHaveAttribute('aria-current', 'step')
  current.focus()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('navigation', { name: '질문 목록' })).not.toBeInTheDocument()
  expect(listButton).toHaveFocus()
  expect(screen.getByRole('button', { name: '건너뛰기' })).toBeDisabled()
})
