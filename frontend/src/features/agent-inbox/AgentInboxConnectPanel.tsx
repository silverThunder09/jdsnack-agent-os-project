import { useEffect, useRef, useState } from 'react'
import type { AgentInboxKeyCreated, AgentInboxKeyStatus } from '../../types/agentInbox'
import { formatReceivedAt } from './agentInboxUtils'

interface AgentInboxConnectPanelProps {
  status: AgentInboxKeyStatus
  revealedKey: AgentInboxKeyCreated | null
  isIssuing: boolean
  error: string
  onIssue: () => Promise<unknown>
  onRevoke: () => Promise<boolean>
  onDismissKey: () => void
  onClose: () => void
}

/**
 * 에이전트 연결 관리 팝업. 데스크톱은 가운데 모달, 폰은 아래에서 올라오는 시트로 보인다.
 *
 * <p>발급한 키 원문은 이 팝업을 닫으면 상태에서 사라지고 다시 조회할 수 없다. 브라우저 저장소에
 * 쓰지 않는다.
 */
export function AgentInboxConnectPanel({
  status,
  revealedKey,
  isIssuing,
  error,
  onIssue,
  onRevoke,
  onDismissKey,
  onClose,
}: AgentInboxConnectPanelProps) {
  const closeButton = useRef<HTMLButtonElement>(null)
  const [isGuideOpen, setIsGuideOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [actionError, setActionError] = useState('')

  useEffect(() => {
    closeButton.current?.focus()
  }, [])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  async function handleCopy() {
    if (!revealedKey) return
    try {
      await navigator.clipboard.writeText(revealedKey.key)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  async function handleRevoke() {
    setActionError('')
    if (!window.confirm('에이전트 연결을 해제할까요? 해제하면 지금 키로는 공고를 보낼 수 없습니다.')) return
    const revoked = await onRevoke()
    if (!revoked) setActionError('연결을 해제하지 못했습니다. 잠시 후 다시 시도해 주세요.')
  }

  return (
    <div
      className="inbox-connect-overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        className="inbox-connect"
        role="dialog"
        aria-modal="true"
        aria-labelledby="inbox-connect-title"
      >
        <header className="inbox-connect__head">
          <h2 id="inbox-connect-title">에이전트 연결</h2>
          <button ref={closeButton} type="button" className="inbox-icon-button" aria-label="연결 관리 닫기" onClick={onClose}>
            ✕
          </button>
        </header>

        {error ? <p className="form-error" role="alert">{error}</p> : null}
        {actionError ? <p className="form-error" role="alert">{actionError}</p> : null}

        <p className="inbox-connect__state">
          <span className={status.hasKey ? 'inbox-chip inbox-chip--success' : 'inbox-chip'} role="status">
            {status.hasKey ? '연결됨' : '연결 안 됨'}
          </span>
          {status.hasKey ? (
            <span className="inbox-connect__facts">
              <span>키 <code>{status.prefix}…</code></span>
              <span>마지막 수신 {status.lastUsedAt ? formatReceivedAt(status.lastUsedAt) : '아직 없음'}</span>
            </span>
          ) : (
            <span className="inbox-connect__facts">아직 연결된 에이전트가 없습니다.</span>
          )}
        </p>

        <div className="inbox-connect__guide">
          <button
            type="button"
            className="inbox-connect__guide-toggle"
            aria-expanded={isGuideOpen}
            onClick={() => setIsGuideOpen((open) => !open)}
          >
            설정 방법
          </button>
          {isGuideOpen ? (
            <div className="inbox-connect__guide-body">
              <p>
                에이전트는 <code>POST /api/agent-inbox/postings</code>로 공고를 보내요.
                <code>X-Agent-Key</code> 헤더에 이 키를 넣으면 됩니다.
              </p>
              <p>키를 붙여 넣을 값이 없다면 키 재발급으로 새로 만들고, 새 키를 에이전트 설정에 넣어 주세요.</p>
            </div>
          ) : null}
        </div>

        {revealedKey ? (
          <div className="inbox-connect__reveal" role="status">
            <p>키는 지금 한 번만 보여 줍니다. 에이전트 설정에 붙여 넣고 이 창을 닫으세요.</p>
            <code className="inbox-connect__key">{revealedKey.key}</code>
            <div className="inbox-connect__actions">
              <button type="button" className="ghost-button" onClick={() => void handleCopy()}>키 복사</button>
              <button type="button" className="ghost-button" onClick={onDismissKey}>닫기</button>
              {copied ? <span className="inbox-connect__copied">복사했어요.</span> : null}
            </div>
          </div>
        ) : null}

        <div className="inbox-connect__actions inbox-connect__actions--footer">
          <button type="button" className="ghost-button" onClick={() => void onIssue()} disabled={isIssuing}>
            {isIssuing ? '발급 중...' : status.hasKey ? '키 재발급' : '연결 키 만들기'}
          </button>
          {status.hasKey ? (
            <button type="button" className="danger-button" onClick={() => void handleRevoke()}>
              연결 해제
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
