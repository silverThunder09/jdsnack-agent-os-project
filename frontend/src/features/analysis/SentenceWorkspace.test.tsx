import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SentenceWorkspace } from './SentenceWorkspace'
import { openSentenceWorkspace, SENTENCE_WORKSPACE_PATH, type SentenceWorkspaceData } from './sentenceWorkspaceTransfer'

const fixture: SentenceWorkspaceData = {
  jobTitle: '백엔드 개발자',
  resumeName: '이력서.pdf',
  resumeText: '프로젝트\n\nAPI를\n운영했습니다.\n배포를 했습니다.\n문서도 관리했습니다.',
  edits: [
    { original: 'API를 운영했습니다.', improved: '서비스 API를 운영했습니다.', reason: '업무 범위를 명확히 했어요.', responsibility: 'API 운영' },
    { original: '배포를 했습니다.', improved: '서비스를 배포했습니다.', reason: '대상을 적었어요.', responsibility: '배포' },
    { original: '문서도 관리했습니다.', improved: '서비스 문서를 관리했습니다.', reason: '관리 대상을 적었어요.' },
  ],
}

function fakeWindow(pathname = SENTENCE_WORKSPACE_PATH) {
  return { location: { pathname }, postMessage: vi.fn() } as unknown as Window
}

function sendMessage(source: Window, data: unknown, origin = window.location.origin) {
  act(() => window.dispatchEvent(new MessageEvent('message', { source, data, origin })))
}

function startWorkspace(data = fixture) {
  const opener = fakeWindow('/')
  vi.stubGlobal('opener', opener)
  render(<SentenceWorkspace />)
  sendMessage(opener, { type: 'jdsnack:sentence-result', data })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('W5 문장 첨삭', () => {
  it('AC-07·13 / TC-07·13 지정한 같은 출처의 새 창에서 준비 신호를 받은 뒤에만 결과를 넘긴다', async () => {
    const popup = fakeWindow()
    vi.spyOn(window, 'open').mockReturnValue(popup)
    const load = vi.fn().mockResolvedValue(fixture.edits)
    const stop = openSentenceWorkspace(
      { jobTitle: fixture.jobTitle, resumeName: fixture.resumeName }, fixture.resumeText, load)
    expect(stop).not.toBeNull()
    try {
      const ready = 'jdsnack:sentence-ready'
      sendMessage(fakeWindow(), ready)
      sendMessage(popup, ready, 'https://other.example')
      sendMessage(popup, 'unrelated')
      expect(popup.postMessage).not.toHaveBeenCalled()
      popup.location.pathname = '/'
      sendMessage(popup, ready)
      expect(popup.postMessage).not.toHaveBeenCalled()
      popup.location.pathname = SENTENCE_WORKSPACE_PATH
      sendMessage(popup, ready)
      sendMessage(popup, ready)
      await waitFor(() => expect(popup.postMessage).toHaveBeenCalledExactlyOnceWith(
        { type: 'jdsnack:sentence-result', data: fixture }, window.location.origin))
      expect(load).toHaveBeenCalledTimes(1)
    } finally {
      stop?.()
    }
  })

  it('AC-07 / TC-07 문장 첨삭을 불러오지 못하면 새 창에 실패 이유를 넘긴다', async () => {
    const popup = fakeWindow()
    vi.spyOn(window, 'open').mockReturnValue(popup)
    const stop = openSentenceWorkspace(
      { jobTitle: fixture.jobTitle, resumeName: fixture.resumeName },
      fixture.resumeText,
      () => Promise.reject(new Error('오늘 분석 한도를 모두 썼어요.')))
    try {
      sendMessage(popup, 'jdsnack:sentence-ready')
      await waitFor(() => expect(popup.postMessage).toHaveBeenCalledExactlyOnceWith({
        type: 'jdsnack:sentence-result', data: null, error: '오늘 분석 한도를 모두 썼어요.',
      }, window.location.origin))
    } finally {
      stop?.()
    }
  })

  it('AC-07 / TC-07 원본 창이 없거나 제때 결과가 오지 않으면 다시 열도록 안내한다', () => {
    vi.useFakeTimers()
    vi.stubGlobal('opener', null)
    const noOpener = render(<SentenceWorkspace />)
    expect(screen.getByRole('status')).toHaveTextContent('분석 결과 화면에서 문장 첨삭을 다시 열어 주세요.')
    noOpener.unmount()

    const opener = fakeWindow('/')
    vi.stubGlobal('opener', opener)
    render(<SentenceWorkspace />)
    expect(opener.postMessage).toHaveBeenCalledWith('jdsnack:sentence-ready', window.location.origin)
    const message = { type: 'jdsnack:sentence-result', data: fixture }
    sendMessage(fakeWindow(), message)
    sendMessage(opener, message, 'https://other.example')
    expect(screen.getByRole('status')).toHaveTextContent('문장 첨삭 결과를 불러오는 중이에요.')
    act(() => vi.advanceTimersByTime(120_000))
    sendMessage(opener, message)
    expect(screen.getByRole('status')).toHaveTextContent('분석 결과 화면에서 문장 첨삭을 다시 열어 주세요.')
  })

  it('AC-07·11·13 / TC-07·11·13 번호와 필터로 이동하고 반영본과 개별 문장을 복사한다', async () => {
    const user = userEvent.setup()
    const copy = vi.spyOn(navigator.clipboard, 'writeText')
    const storage = vi.spyOn(Storage.prototype, 'setItem')
    startWorkspace()

    expect(window.opener).toBeNull()
    expect(screen.getByText('백엔드 개발자 · 이력서.pdf')).toBeVisible()
    const editor = screen.getByRole('tabpanel', { name: '문장 카드' })
    expect(within(editor).getByRole('button', { name: '이전 문장' })).toBeDisabled()
    await user.click(within(editor).getByRole('button', { name: '배포 1' }))
    expect(within(editor).getByText('주요업무 · 배포')).toBeVisible()
    expect(within(editor).getByRole('button', { name: '다음 문장' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: '1번 카드로 이동' }))
    expect(within(editor).getByRole('heading', { name: '고칠 문장 3개 중 1번' })).toHaveFocus()
    await user.click(within(editor).getByRole('button', { name: '이 문장 반영' }))

    const next = within(editor).getByRole('button', { name: '다음 문장' })
    next.focus()
    await user.keyboard('{Enter}')
    expect(within(editor).getByText(fixture.edits[1].improved)).toBeVisible()
    await user.click(within(editor).getByRole('button', { name: '건너뛰기' }))
    expect(within(editor).getByText(fixture.edits[2].improved)).toBeVisible()
    await user.click(within(editor).getByRole('button', { name: '복사' }))
    expect(copy).toHaveBeenLastCalledWith(fixture.edits[2].improved)
    await user.click(within(editor).getByRole('button', { name: '이전 문장' }))
    expect(within(editor).getByText('건너뛴 문장이에요.')).toBeVisible()

    await user.click(screen.getByRole('button', { name: '고친 이력서 보기' }))
    expect(screen.getByRole('button', { name: '고친 이력서 보기' })).toHaveAttribute('aria-pressed', 'true')
    const header = screen.getByRole('heading', { name: '문장 첨삭', level: 1 }).closest('header')!
    await user.click(within(header).getByRole('button', { name: '이력서 전체 복사' }))
    expect(copy).toHaveBeenLastCalledWith('프로젝트\n\n서비스 API를 운영했습니다.\n배포를 했습니다.\n문서도 관리했습니다.')
    await user.click(within(header).getByRole('button', { name: '고친 문장 3개 복사' }))
    expect(copy).toHaveBeenLastCalledWith(fixture.edits.map(({ improved }) => improved).join('\n'))
    expect(storage).not.toHaveBeenCalled()
  })

  it('AC-07 / TC-07 구 응답과 모호한 원문은 복사를 제공하고 이력서를 잘못 바꾸지 않는다', async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'))
    startWorkspace({
      ...fixture,
      resumeText: '배포를 했습니다.\n배포를 했습니다.',
      edits: [{ original: '배포를 했습니다.', improved: '서비스를 배포했습니다.', reason: '대상을 적었어요.' }],
    })
    expect(screen.queryByRole('group', { name: '주요업무 필터' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '이 문장 반영' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: '1번 카드로 이동' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '복사' }))
    expect(screen.getByRole('status')).toHaveTextContent('클립보드 권한을 확인해 주세요.')
  })

  it('AC-07 / TC-07 첨삭할 문장이 없으면 빈 상태와 이력서 원문을 표시한다', () => {
    startWorkspace({ ...fixture, edits: [] })
    expect(screen.getByRole('heading', { name: '첨삭할 문장이 없습니다.' })).toBeVisible()
    expect(screen.getByRole('tabpanel', { name: '내 이력서' })).toHaveTextContent('문서도 관리했습니다.')
    expect(screen.queryByRole('button', { name: '이 문장 반영' })).not.toBeInTheDocument()
  })
})
