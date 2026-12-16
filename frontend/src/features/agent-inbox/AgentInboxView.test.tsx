import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as service from '../../services/agentInbox'
import type { AgentJobPosting, AgentPostingListItem } from '../../types/agentInbox'
import { AgentInboxView } from './AgentInboxView'

vi.mock('../../services/agentInbox', () => ({
  listAgentPostings: vi.fn(),
  getAgentInboxKey: vi.fn(),
  importAgentPosting: vi.fn(),
  deleteAgentPosting: vi.fn(),
  createAgentInboxKey: vi.fn(),
  deleteAgentInboxKey: vi.fn(),
}))

const mocked = vi.mocked(service)

function listItem(overrides: Partial<AgentPostingListItem> = {}): AgentPostingListItem {
  return {
    id: 'posting-1',
    agentName: '피클',
    title: '백엔드 신입 개발자',
    companyName: 'JDSnack',
    sourceUrl: 'https://example.com/jobs/1',
    career: null,
    deadline: '2026-12-31',
    deadlineDate: '2026-12-31',
    status: 'NEW',
    createdAt: '2026-12-14T10:00:00Z',
    importedAt: null,
    ...overrides,
  }
}

function posting(overrides: Partial<AgentJobPosting> = {}): AgentJobPosting {
  return {
    ...listItem(),
    location: null,
    employmentType: null,
    duties: [],
    requirements: [],
    preferred: [],
    techStack: [],
    description: 'Spring Boot 기반 API 개발',
    hasStructuredDetails: false,
    ...overrides,
  }
}

const noKey = { hasKey: false, prefix: null, createdAt: null, lastUsedAt: null }

function renderView(onUsePosting = vi.fn()) {
  return render(<AgentInboxView onUsePosting={onUsePosting} />)
}

beforeEach(() => {
  mocked.listAgentPostings.mockResolvedValue([])
  mocked.getAgentInboxKey.mockResolvedValue(noKey)
  mocked.importAgentPosting.mockImplementation(async (id: string) =>
    posting({ id, status: 'IMPORTED', importedAt: '2026-12-15T01:00:00Z' }))
  mocked.deleteAgentPosting.mockResolvedValue(undefined)
  mocked.createAgentInboxKey.mockResolvedValue({
    key: 'jds_abcdefghijklmnop',
    prefix: 'jds_abcdefg',
    createdAt: '2026-12-15T01:00:00Z',
  })
  mocked.deleteAgentInboxKey.mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.restoreAllMocks()
})

describe('AgentInboxView', () => {
  it('받은 공고를 최신 목록으로 보여 주고 새 공고와 가져간 공고를 구분한다', async () => {
    mocked.listAgentPostings.mockResolvedValue([
      listItem(),
      listItem({ id: 'posting-2', title: '지난주에 가져온 공고', status: 'IMPORTED', importedAt: '2026-12-14T12:00:00Z' }),
    ])
    renderView()

    await waitFor(() => expect(screen.getByText('받은 공고 2건')).toBeInTheDocument())
    const cards = screen.getAllByRole('article')
    expect(within(cards[0]).getByText('새 공고')).toBeInTheDocument()
    expect(within(cards[1]).getByText('가져간 공고')).toBeInTheDocument()
    expect(within(cards[0]).getByRole('heading', { name: '백엔드 신입 개발자' })).toBeInTheDocument()
    expect(within(cards[0]).getByText(/JDSnack · 마감 2026-12-31 · 피클/)).toBeInTheDocument()
    expect(within(cards[0]).getByRole('link', { name: '원본 공고' }))
      .toHaveAttribute('href', 'https://example.com/jobs/1')
  })

  it('가져와서 분석하기를 누르면 가져감으로 표시하고 분석 입력으로 넘긴다', async () => {
    const user = userEvent.setup()
    const onUsePosting = vi.fn()
    mocked.listAgentPostings.mockResolvedValue([listItem()])
    renderView(onUsePosting)

    await screen.findByRole('heading', { name: '백엔드 신입 개발자' })
    await user.click(screen.getByRole('button', { name: '가져와서 분석하기' }))

    await waitFor(() => expect(onUsePosting).toHaveBeenCalledTimes(1))
    expect(mocked.importAgentPosting).toHaveBeenCalledWith('posting-1')
    expect(onUsePosting.mock.calls[0][0]).toMatchObject({ id: 'posting-1', status: 'IMPORTED' })
    expect(screen.getByText('가져간 공고')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '다시 분석하기' })).toBeInTheDocument()
  })

  it('삭제는 확인을 받은 뒤에만 목록에서 지운다', async () => {
    const user = userEvent.setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    mocked.listAgentPostings.mockResolvedValue([listItem()])
    renderView()

    await screen.findByRole('heading', { name: '백엔드 신입 개발자' })
    await user.click(screen.getByRole('button', { name: '삭제' }))
    expect(confirm).toHaveBeenCalled()
    expect(mocked.deleteAgentPosting).not.toHaveBeenCalled()

    confirm.mockReturnValue(true)
    await user.click(screen.getByRole('button', { name: '삭제' }))

    await waitFor(() => expect(screen.getByText('받은 공고 0건')).toBeInTheDocument())
    expect(mocked.deleteAgentPosting).toHaveBeenCalledWith('posting-1')
    expect(screen.getByText('아직 에이전트가 보낸 공고가 없습니다.')).toBeInTheDocument()
  })

  it('연결 키가 없으면 발급 버튼만, 있으면 재발급과 연결 해제를 보여 준다', async () => {
    const { unmount } = renderView()
    expect(await screen.findByRole('button', { name: '연결 키 만들기' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '키 재발급' })).not.toBeInTheDocument()
    unmount()

    mocked.getAgentInboxKey.mockResolvedValue({
      hasKey: true,
      prefix: 'jds_abcdefg',
      createdAt: '2026-12-14T10:00:00Z',
      lastUsedAt: '2026-12-14T11:00:00Z',
    })
    renderView()

    expect(await screen.findByText(/jds_abcdefg…/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '키 재발급' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '연결 해제' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '연결 키 만들기' })).not.toBeInTheDocument()
  })

  it('발급한 키는 한 번만 보여 주고 닫을 수 있다', async () => {
    const user = userEvent.setup()
    renderView()

    await user.click(await screen.findByRole('button', { name: '연결 키 만들기' }))

    expect(await screen.findByText('jds_abcdefghijklmnop')).toBeInTheDocument()
    expect(screen.getByText(/키는 지금 한 번만 보여 줍니다/)).toBeInTheDocument()
    expect(mocked.createAgentInboxKey).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: '닫기' }))
    expect(screen.queryByText('jds_abcdefghijklmnop')).not.toBeInTheDocument()
  })

  it('연결 해제를 누르면 키 상태를 지운다', async () => {
    const user = userEvent.setup()
    mocked.getAgentInboxKey.mockResolvedValue({
      hasKey: true,
      prefix: 'jds_abcdefg',
      createdAt: '2026-12-14T10:00:00Z',
      lastUsedAt: null,
    })
    renderView()

    await user.click(await screen.findByRole('button', { name: '연결 해제' }))

    await waitFor(() => expect(mocked.deleteAgentInboxKey).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('button', { name: '연결 키 만들기' })).toBeInTheDocument()
  })

  it('불러오지 못하면 알림 문구를 보여 준다', async () => {
    mocked.listAgentPostings.mockRejectedValue(new Error('로그인이 필요합니다.'))
    renderView()

    expect(await screen.findByRole('alert')).toHaveTextContent('로그인이 필요합니다.')
  })
})
