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
    onDismissKey: vi.fn(),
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

    const dialog = screen.getByRole('dialog', { name: '에이전트 연결' })
    expect(within(dialog).getByText('연결됨')).toBeInTheDocument()
    expect(within(dialog).getByText('jds_abcdefg…')).toBeInTheDocument()
    expect(within(dialog).getByText(/마지막 수신/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: '키 재발급' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: '연결 해제' })).toBeInTheDocument()
  })

  it('TC-17 연결이 없으면 연결 키 만들기만 보여 준다', () => {
    renderPanel({ status: noKey })

    expect(screen.getByText('연결 안 됨')).toBeInTheDocument()
    expect(screen.getByText('아직 연결된 에이전트가 없습니다.')).toBeInTheDocument()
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

  it('TC-17 발급한 키는 한 번만 보여 주고 닫으면 사라진다', async () => {
    const user = userEvent.setup()
    const onDismissKey = vi.fn()
    const { rerender } = render(
      <AgentInboxConnectPanel
        status={connectedKey}
        revealedKey={{ key: 'jds_newkey1234', prefix: 'jds_newkey1', createdAt: '2026-12-16T01:00:00Z' }}
        isIssuing={false}
        error=""
        onIssue={vi.fn(async () => null)}
        onRevoke={vi.fn(async () => true)}
        onDismissKey={onDismissKey}
        onClose={vi.fn()}
      />,
    )

    expect(screen.getByText('jds_newkey1234')).toBeInTheDocument()
    expect(screen.getByText(/키는 지금 한 번만 보여 줍니다/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '닫기' }))
    expect(onDismissKey).toHaveBeenCalledTimes(1)

    rerender(
      <AgentInboxConnectPanel
        status={connectedKey}
        revealedKey={null}
        isIssuing={false}
        error=""
        onIssue={vi.fn(async () => null)}
        onRevoke={vi.fn(async () => true)}
        onDismissKey={onDismissKey}
        onClose={vi.fn()}
      />,
    )
    expect(screen.queryByText('jds_newkey1234')).not.toBeInTheDocument()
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

  it('TC-17 Esc로 팝업을 닫는다', async () => {
    const user = userEvent.setup()
    const props = renderPanel()

    await user.keyboard('{Escape}')
    expect(props.onClose).toHaveBeenCalledTimes(1)
  })
})
