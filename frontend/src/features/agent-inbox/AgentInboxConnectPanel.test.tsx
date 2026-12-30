import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentInboxKeyStatus } from '../../types/agentInbox'
import { AgentInboxConnectPanel } from './AgentInboxConnectPanel'

const noKey: AgentInboxKeyStatus = { hasKey: false, prefix: null, createdAt: null, lastUsedAt: null }
const connectedKey: AgentInboxKeyStatus = {
  hasKey: true,
  prefix: 'jds_abcdefg',
  createdAt: '2026-12-15T01:00:00Z',
  lastUsedAt: '2026-12-16T01:00:00Z',
}

function renderPanel(overrides: Partial<ComponentProps<typeof AgentInboxConnectPanel>> = {}) {
  const props = {
    status: connectedKey,
    revealedKey: null,
    isIssuing: false,
    error: '',
    onIssue: vi.fn(async () => null),
    onRevoke: vi.fn(async () => true),
    onClose: vi.fn(),
    ...overrides,
  }
  render(<AgentInboxConnectPanel {...props} />)
  return props
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('AgentInboxConnectPanel', () => {
  it('TC-17 연결 상태와 키 접두사·마지막 수신을 보여 준다', () => {
    renderPanel()

    const status = within(screen.getByRole('complementary', { name: '연결 상태' }))
    expect(status.getByText('연결됨')).toBeInTheDocument()
    expect(status.getByText('jds_abcdefg…')).toBeInTheDocument()
    expect(status.getByText('마지막 수신')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '키 재발급' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '연결 해제' })).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: '연결 키' })).not.toBeInTheDocument()
  })

  it('TC-17 연결이 없으면 연결 키 만들기만 보여 준다', () => {
    renderPanel({ status: noKey })

    expect(screen.getByText('아직 연결 안 됨')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '연결 키 만들기' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '연결 해제' })).not.toBeInTheDocument()
  })

  it('TC-17 설정 방법은 눌러야 펼쳐진다', async () => {
    const user = userEvent.setup()
    renderPanel()

    expect(screen.queryByText(/X-Agent-Key/)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '설정 방법' }))
    expect(screen.getByText(/POST \/api\/agent-inbox\/postings/)).toBeInTheDocument()
  })

  it('TC-17 발급한 키는 한 번만 보여 준다고 알리고 복사한 뒤 화면을 닫는다', async () => {
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const props = renderPanel({ revealedKey: { key: 'jds_newkey1234', prefix: 'jds_newkey1', createdAt: '2026-12-16T01:00:00Z' } })

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('이 키를 에이전트에 넣어 주세요')
    expect(screen.getByRole('textbox', { name: '연결 키' })).toHaveValue('jds_newkey1234')
    expect(screen.getByRole('textbox', { name: '연결 키' })).toHaveAttribute('readonly')
    expect(screen.getByText(/키는 지금 한 번만 보여 드려요/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '복사' }))
    expect(writeText).toHaveBeenCalledWith('jds_newkey1234')
    expect(await screen.findByText('복사했어요.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '다 넣었어요' }))
    expect(props.onClose).toHaveBeenCalledTimes(1)
  })

  it('TC-17 연결 해제는 확인을 받은 뒤에만 실행한다', async () => {
    const user = userEvent.setup()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const props = renderPanel()

    await user.click(screen.getByRole('button', { name: '연결 해제' }))
    expect(confirm).toHaveBeenCalled()
    expect(props.onRevoke).not.toHaveBeenCalled()

    confirm.mockReturnValue(true)
    await user.click(screen.getByRole('button', { name: '연결 해제' }))
    await waitFor(() => expect(props.onRevoke).toHaveBeenCalledTimes(1))
  })
})
