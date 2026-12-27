import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as service from '../../services/agentInbox'
import type { AgentJobPosting, AgentPostingListItem, AgentPostingPage } from '../../types/agentInbox'
import { AgentInboxView } from './AgentInboxView'

vi.mock('../../services/agentInbox', () => ({
  fetchAgentPostings: vi.fn(),
  getAgentPosting: vi.fn(),
  getAgentInboxKey: vi.fn(),
  importAgentPosting: vi.fn(),
  importAgentPostings: vi.fn(),
  deleteAgentPosting: vi.fn(),
  deleteAgentPostings: vi.fn(),
  purgeExpiredAgentPostings: vi.fn(),
  createAgentInboxKey: vi.fn(),
  deleteAgentInboxKey: vi.fn(),
}))

const mocked = vi.mocked(service)

function item(overrides: Partial<AgentPostingListItem> = {}): AgentPostingListItem {
  return {
    id: 'posting-1',
    agentName: '피클',
    title: '백엔드 신입 개발자',
    companyName: 'JDSnack',
    sourceUrl: 'https://example.com/jobs/1',
    career: '신입',
    deadline: '2026-12-22',
    deadlineDate: '2026-12-22',
    status: 'NEW',
    createdAt: '2026-12-16T01:00:00Z',
    importedAt: null,
    ...overrides,
  }
}

function posting(overrides: Partial<AgentJobPosting> = {}): AgentJobPosting {
  return {
    ...item(),
    location: '서울 강남구',
    employmentType: '정규직',
    duties: ['Spring Boot API 개발', '배포 자동화'],
    requirements: ['Java 17 이해'],
    preferred: ['Docker 경험'],
    techStack: ['Java', 'Spring Boot'],
    description: 'Spring Boot 기반 API 개발',
    hasStructuredDetails: true,
    ...overrides,
  }
}

function page(overrides: Partial<AgentPostingPage> = {}): AgentPostingPage {
  return {
    items: [item()],
    nextCursor: null,
    summary: { total: 100, newCount: 70, importedCount: 30, expiredCount: 0 },
    ...overrides,
  }
}

const noKey = { hasKey: false, prefix: null, createdAt: null, lastUsedAt: null }

function renderView(onUsePosting = vi.fn()) {
  return render(<AgentInboxView onUsePosting={onUsePosting} />)
}

/** 연결 알약을 눌러 팝업을 열고 키를 재발급해 원문이 보이는 상태로 만든다. */
async function openAndRevealKey(user: ReturnType<typeof userEvent.setup>) {
  mocked.getAgentInboxKey.mockResolvedValue({
    hasKey: true, prefix: 'jds_abcdefg', createdAt: '2026-12-15T01:00:00Z', lastUsedAt: null,
  })
  renderView()
  await user.click(await screen.findByRole('button', { name: '에이전트 연결됨' }))
  const dialog = await screen.findByRole('dialog', { name: '에이전트 연결' })
  await user.click(within(dialog).getByRole('button', { name: '키 재발급' }))
  expect(await within(dialog).findByText('jds_abcdefghijklmnop')).toBeInTheDocument()
}

beforeEach(() => {
  mocked.fetchAgentPostings.mockResolvedValue(page())
  mocked.getAgentInboxKey.mockResolvedValue(noKey)
  mocked.getAgentPosting.mockResolvedValue(posting())
  mocked.importAgentPosting.mockImplementation(async (id: string) => posting({ id, status: 'IMPORTED', importedAt: '2026-12-16T05:00:00Z' }))
  mocked.importAgentPostings.mockResolvedValue({ affected: 2 })
  mocked.deleteAgentPosting.mockResolvedValue(undefined)
  mocked.deleteAgentPostings.mockResolvedValue({ affected: 2 })
  mocked.purgeExpiredAgentPostings.mockResolvedValue({ affected: 3 })
  mocked.createAgentInboxKey.mockResolvedValue({ key: 'jds_abcdefghijklmnop', prefix: 'jds_abcdefg', createdAt: '2026-12-16T01:00:00Z' })
  mocked.deleteAgentInboxKey.mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe('AgentInboxView', () => {
  it('AC-09 / TC-12 머리말 요약과 목록·상세 두 영역을 함께 보여 준다', async () => {
    renderView()

    expect(await screen.findByRole('heading', { name: '에이전트가 찾아온 공고를 골라 쓰세요' })).toBeInTheDocument()
    expect(screen.getByText('공고 100건 중 분석하지 않은 공고 70건')).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: '추천 공고 목록' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: '공고 상세' })).toBeInTheDocument()
    expect(screen.getByText('왼쪽에서 공고를 고르면 자세히 볼 수 있어요.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /백엔드 신입 개발자/ })).toBeInTheDocument()
    expect(mocked.fetchAgentPostings).toHaveBeenCalledWith(expect.objectContaining({ limit: 30 }))
  })

  it('AC-10 / TC-13 탭을 누르면 상태 조건으로 다시 읽는다', async () => {
    const user = userEvent.setup()
    renderView()

    await screen.findByRole('button', { name: '새 공고 70' })
    await user.click(screen.getByRole('button', { name: '분석함 30' }))

    await waitFor(() => expect(mocked.fetchAgentPostings).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'IMPORTED', limit: 30 }),
    ))
    expect(screen.getByRole('button', { name: '분석함 30' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('AC-10 / TC-13 검색어를 넣으면 잠시 뒤 q로 다시 읽는다', async () => {
    const user = userEvent.setup()
    renderView()

    await screen.findByRole('searchbox', { name: '공고 검색' })
    await user.type(screen.getByRole('searchbox', { name: '공고 검색' }), '토스')

    await waitFor(() => expect(mocked.fetchAgentPostings).toHaveBeenLastCalledWith(
      expect.objectContaining({ q: '토스' }),
    ))
  })

  it('AC-10 / TC-13 마감순으로 바꾸면 마감일이 빠른 공고가 먼저 온다', async () => {
    const user = userEvent.setup()
    mocked.fetchAgentPostings.mockResolvedValue(page({
      items: [
        item({ id: 'late', title: '마감 늦은 공고', deadlineDate: '2027-01-30' }),
        item({ id: 'always', title: '상시 공고', deadlineDate: null }),
        item({ id: 'early', title: '마감 빠른 공고', deadlineDate: '2026-12-18' }),
      ],
    }))
    renderView()

    await screen.findByRole('button', { name: /마감 늦은 공고/ })
    await user.selectOptions(screen.getByLabelText('정렬'), 'deadline')

    const titles = screen.getAllByRole('button')
      .filter((button) => button.className.includes('inbox-row__button'))
      .map((button) => button.textContent ?? '')
    expect(titles.findIndex((text) => text.includes('마감 빠른 공고')))
      .toBeLessThan(titles.findIndex((text) => text.includes('마감 늦은 공고')))
    expect(titles.findIndex((text) => text.includes('상시 공고')))
      .toBeGreaterThan(titles.findIndex((text) => text.includes('마감 늦은 공고')))
  })

  it('AC-10 / TC-13 이전 공고 더 보기로 다음 30건을 붙인다', async () => {
    const user = userEvent.setup()
    mocked.fetchAgentPostings
      .mockResolvedValueOnce(page({ items: [item({ id: 'first', title: '첫 페이지 공고' })], nextCursor: 'cursor-1' }))
      .mockResolvedValueOnce(page({ items: [item({ id: 'second', title: '둘째 페이지 공고' })], nextCursor: null }))
    renderView()

    await user.click(await screen.findByRole('button', { name: '이전 공고 더 보기' }))

    expect(await screen.findByRole('button', { name: /둘째 페이지 공고/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /첫 페이지 공고/ })).toBeInTheDocument()
    expect(mocked.fetchAgentPostings).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: 'cursor-1' }))
    expect(screen.queryByRole('button', { name: '이전 공고 더 보기' })).not.toBeInTheDocument()
  })

  it('AC-10 / TC-13 더 보기 응답을 기다리는 사이 탭을 바꿔도 더 보기가 다시 열린다', async () => {
    const user = userEvent.setup()
    let resolveMore: (value: AgentPostingPage) => void = () => {}
    mocked.fetchAgentPostings
      .mockResolvedValueOnce(page({ items: [item({ id: 'first', title: '첫 페이지 공고' })], nextCursor: 'cursor-1' }))
      .mockReturnValueOnce(new Promise<AgentPostingPage>((resolve) => { resolveMore = resolve }))
      .mockResolvedValue(page({ items: [item({ id: 'filtered', title: '새 공고 탭 공고' })], nextCursor: 'cursor-2' }))
    renderView()

    await user.click(await screen.findByRole('button', { name: '이전 공고 더 보기' }))
    expect(await screen.findByRole('button', { name: '불러오는 중...' })).toBeDisabled()

    // 더 보기 응답을 기다리는 중에 탭을 바꾸면 그 응답은 버려진다. 그때 잠금까지 남으면 더 보기를 못 쓴다.
    await user.click(screen.getByRole('button', { name: '새 공고 70' }))
    await screen.findByRole('button', { name: /새 공고 탭 공고/ })

    resolveMore(page({ items: [item({ id: 'second', title: '둘째 페이지 공고' })], nextCursor: null }))

    await waitFor(() => expect(screen.getByRole('button', { name: '이전 공고 더 보기' })).toBeEnabled())
    expect(screen.queryByRole('button', { name: /둘째 페이지 공고/ })).not.toBeInTheDocument()
  })

  it('AC-11 / TC-14 선택 모드에서 고른 공고를 분석함으로 옮기고 지운다', async () => {
    const user = userEvent.setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    mocked.fetchAgentPostings.mockResolvedValue(page({
      items: [item({ id: 'a', title: '공고 하나' }), item({ id: 'b', title: '공고 둘' })],
    }))
    renderView()

    await screen.findByRole('button', { name: /공고 하나/ })
    await user.click(screen.getByRole('button', { name: '선택' }))
    await user.click(screen.getByRole('checkbox', { name: '공고 하나 선택' }))
    await user.click(screen.getByRole('checkbox', { name: '공고 둘 선택' }))
    expect(screen.getByText('2건 선택')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '분석함 표시' }))
    await waitFor(() => expect(mocked.importAgentPostings).toHaveBeenCalledWith(['a', 'b']))
    expect(await screen.findByText('2건을 분석함으로 옮겼어요.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '선택' }))
    await user.click(screen.getByRole('checkbox', { name: '공고 하나 선택' }))
    await user.click(screen.getByRole('checkbox', { name: '공고 둘 선택' }))
    await user.click(screen.getByRole('button', { name: '삭제' }))

    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('선택한 공고 2건'))
    await waitFor(() => expect(mocked.deleteAgentPostings).toHaveBeenCalledWith(['a', 'b']))
  })

  it('AC-10 / TC-14 마감 지난 공고를 한 번에 정리한다', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    mocked.fetchAgentPostings.mockResolvedValue(page({
      summary: { total: 5, newCount: 2, importedCount: 3, expiredCount: 3 },
    }))
    renderView()

    await screen.findByText('마감 지난 공고 3건')
    await user.click(screen.getByRole('button', { name: '한 번에 정리' }))

    await waitFor(() => expect(mocked.purgeExpiredAgentPostings).toHaveBeenCalledTimes(1))
    expect(await screen.findByText('마감 지난 공고 3건을 정리했어요.')).toBeInTheDocument()
  })

  it('AC-09 / TC-15 공고를 고르면 상세 내용을 보여 주고 목록으로 돌아갈 수 있다', async () => {
    const user = userEvent.setup()
    renderView()

    await user.click(await screen.findByRole('button', { name: /백엔드 신입 개발자/ }))

    expect(await screen.findByRole('heading', { name: '백엔드 신입 개발자' })).toBeInTheDocument()
    expect(mocked.getAgentPosting).toHaveBeenCalledWith('posting-1')
    expect(screen.getByText('서울 강남구')).toBeInTheDocument()
    expect(screen.getByText('정규직')).toBeInTheDocument()
    expect(screen.getByText('Spring Boot API 개발')).toBeInTheDocument()
    expect(screen.getByText('Java 17 이해')).toBeInTheDocument()
    expect(screen.getByText('Docker 경험')).toBeInTheDocument()
    expect(screen.getByText('Spring Boot')).toBeInTheDocument()
    expect(screen.getByText('분석하면 주요업무마다 이력서 근거를 찾아 드려요.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '원본 공고' })).toHaveAttribute('href', 'https://example.com/jobs/1')
    expect(screen.getByRole('region', { name: '공고 상세' }).closest('.inbox__body')).toHaveAttribute('data-detail', 'true')

    await user.click(screen.getByText('← 목록'))
    expect(await screen.findByText('왼쪽에서 공고를 고르면 자세히 볼 수 있어요.')).toBeInTheDocument()
  })

  it('AC-09 / TC-15 먼저 고른 공고의 응답이 늦게 와도 마지막에 고른 공고를 보여 주고 분석한다', async () => {
    const user = userEvent.setup()
    const onUsePosting = vi.fn()
    const pending = new Map<string, (value: AgentJobPosting) => void>()
    mocked.fetchAgentPostings.mockResolvedValue(page({
      items: [item({ id: 'a', title: '공고 하나' }), item({ id: 'b', title: '공고 둘' })],
    }))
    mocked.getAgentPosting.mockImplementation((id) => new Promise((resolve) => { pending.set(id, resolve) }))
    renderView(onUsePosting)

    await user.click(await screen.findByRole('button', { name: /공고 하나/ }))
    await user.click(screen.getByRole('button', { name: /공고 둘/ }))
    await act(async () => pending.get('b')?.(posting({ id: 'b', title: '공고 둘' })))
    await act(async () => pending.get('a')?.(posting({ id: 'a', title: '공고 하나' })))

    expect(screen.getByRole('heading', { name: '공고 둘' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '공고 하나' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '이 공고로 분석하기' }))
    await waitFor(() => expect(onUsePosting).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' })))
    expect(mocked.importAgentPosting).toHaveBeenCalledWith('b')
  })

  it('AC-09 / TC-15 먼저 고른 공고의 늦은 오류가 마지막에 고른 공고를 가리지 않는다', async () => {
    const user = userEvent.setup()
    let rejectFirst: (error: Error) => void = () => {}
    mocked.fetchAgentPostings.mockResolvedValue(page({
      items: [item({ id: 'a', title: '공고 하나' }), item({ id: 'b', title: '공고 둘' })],
    }))
    mocked.getAgentPosting.mockImplementation((id) => (id === 'a'
      ? new Promise((_, reject) => { rejectFirst = reject })
      : Promise.resolve(posting({ id: 'b', title: '공고 둘' }))))
    renderView()

    await user.click(await screen.findByRole('button', { name: /공고 하나/ }))
    await user.click(screen.getByRole('button', { name: /공고 둘/ }))
    await screen.findByRole('heading', { name: '공고 둘' })
    await act(async () => rejectFirst(new Error('공고를 불러오지 못했습니다.')))

    expect(screen.getByRole('heading', { name: '공고 둘' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('AC-09 / TC-15 구조화 필드가 없는 공고는 설명 원문을 보여 준다', async () => {
    const user = userEvent.setup()
    mocked.getAgentPosting.mockResolvedValue(posting({
      duties: [],
      requirements: [],
      preferred: [],
      techStack: [],
      hasStructuredDetails: false,
      description: '설명만 있는 기존 형식',
      location: null,
    }))
    renderView()

    await user.click(await screen.findByRole('button', { name: /백엔드 신입 개발자/ }))

    expect(await screen.findByText('설명만 있는 기존 형식')).toBeInTheDocument()
    expect(screen.getAllByText('정보 없음').length).toBeGreaterThan(0)
    expect(screen.queryByText('주요업무')).not.toBeInTheDocument()
  })

  it('AC-13 / TC-16 이 공고로 분석하기를 누르면 가져오고 분석 입력으로 넘긴다', async () => {
    const user = userEvent.setup()
    const onUsePosting = vi.fn()
    renderView(onUsePosting)

    await user.click(await screen.findByRole('button', { name: /백엔드 신입 개발자/ }))
    await user.click(await screen.findByRole('button', { name: '이 공고로 분석하기' }))

    await waitFor(() => expect(mocked.importAgentPosting).toHaveBeenCalledWith('posting-1'))
    expect(onUsePosting).toHaveBeenCalledTimes(1)
    expect(onUsePosting.mock.calls[0][0]).toMatchObject({ id: 'posting-1', status: 'IMPORTED', description: 'Spring Boot 기반 API 개발' })
  })

  it('AC-13 / TC-17 연결 알약을 누르면 팝업에서 키를 재발급하고 해제한다', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    mocked.getAgentInboxKey.mockResolvedValue({
      hasKey: true, prefix: 'jds_abcdefg', createdAt: '2026-12-15T01:00:00Z', lastUsedAt: null,
    })
    renderView()

    await user.click(await screen.findByRole('button', { name: '에이전트 연결됨' }))
    const dialog = await screen.findByRole('dialog', { name: '에이전트 연결' })
    await user.click(within(dialog).getByRole('button', { name: '키 재발급' }))

    expect(await within(dialog).findByText('jds_abcdefghijklmnop')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: '닫기' }))
    expect(within(dialog).queryByText('jds_abcdefghijklmnop')).not.toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: '연결 해제' }))
    await waitFor(() => expect(mocked.deleteAgentInboxKey).toHaveBeenCalledTimes(1))
    expect(await within(dialog).findByText('연결 안 됨')).toBeInTheDocument()
  })

  it('TC-15 팝업을 닫으면 알약 버튼으로 포커스가 돌아온다', async () => {
    const user = userEvent.setup()
    renderView()

    const pill = await screen.findByRole('button', { name: '에이전트 연결하기' })
    await user.click(pill)
    await user.click(await screen.findByRole('button', { name: '연결 관리 닫기' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(pill).toHaveFocus()
  })

  it('AC-13 / TC-17 팝업을 ✕·Esc·바깥 클릭으로 닫아도 발급한 키 원문은 남지 않는다', async () => {
    const user = userEvent.setup()
    await openAndRevealKey(user)

    // ✕
    await user.click(screen.getByRole('button', { name: '연결 관리 닫기' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: '에이전트 연결됨' }))
    let dialog = await screen.findByRole('dialog', { name: '에이전트 연결' })
    expect(within(dialog).queryByText('jds_abcdefghijklmnop')).not.toBeInTheDocument()

    // Esc
    await user.click(within(dialog).getByRole('button', { name: '키 재발급' }))
    expect(await within(dialog).findByText('jds_abcdefghijklmnop')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: '에이전트 연결됨' }))
    dialog = await screen.findByRole('dialog', { name: '에이전트 연결' })
    expect(within(dialog).queryByText('jds_abcdefghijklmnop')).not.toBeInTheDocument()

    // 바깥(오버레이) 클릭
    await user.click(within(dialog).getByRole('button', { name: '키 재발급' }))
    expect(await within(dialog).findByText('jds_abcdefghijklmnop')).toBeInTheDocument()
    const overlay = document.querySelector('.inbox-connect-overlay')
    expect(overlay).not.toBeNull()
    fireEvent.click(overlay as HTMLElement)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: '에이전트 연결됨' }))
    dialog = await screen.findByRole('dialog', { name: '에이전트 연결' })
    expect(within(dialog).queryByText('jds_abcdefghijklmnop')).not.toBeInTheDocument()
  })

  it('TC-12 목록을 불러오지 못하면 알림 문구를 보여 주고 화면은 유지한다', async () => {
    mocked.fetchAgentPostings.mockRejectedValue(new Error('로그인이 필요합니다.'))
    renderView()

    expect(await screen.findByRole('alert')).toHaveTextContent('로그인이 필요합니다.')
    expect(screen.getByRole('heading', { name: '에이전트가 찾아온 공고를 골라 쓰세요' })).toBeInTheDocument()
  })

  it('TC-13 조건에 맞는 공고가 없으면 조건 지우기를 보여 준다', async () => {
    const user = userEvent.setup()
    mocked.fetchAgentPostings.mockResolvedValue(page({ items: [], summary: { total: 0, newCount: 0, importedCount: 0, expiredCount: 0 } }))
    renderView()

    await screen.findByText('아직 에이전트가 보낸 공고가 없습니다.')
    await user.click(screen.getByRole('button', { name: '새 공고 0' }))
    expect(await screen.findByText('조건에 맞는 공고가 없어요.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '조건 지우기' }))
    await waitFor(() => expect(mocked.fetchAgentPostings).toHaveBeenLastCalledWith(
      expect.objectContaining({ limit: 30 }),
    ))
    expect(mocked.fetchAgentPostings.mock.lastCall?.[0]).not.toHaveProperty('status')
  })
})
