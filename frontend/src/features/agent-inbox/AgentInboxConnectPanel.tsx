import { useEffect, useRef, useState } from 'react'
import { LineIcon } from '../../components/LineIcon'
import { BackLink, PhoneBar } from '../../components/PhoneBar'
import { useCopy } from '../../hooks/useCopy'
import type { AgentInboxKeyCreated, AgentInboxKeyStatus } from '../../types/agentInbox'
import { formatReceivedAt } from './agentInboxUtils'

interface AgentInboxConnectPanelProps {
  status: AgentInboxKeyStatus
  revealedKey: AgentInboxKeyCreated | null
  isIssuing: boolean
  error: string
  onIssue: () => Promise<unknown>
  onRevoke: () => Promise<boolean>
  onClose: () => void
}

/**
 * 에이전트 연결 화면.
 *
 * <p>발급한 키 원문은 이 화면을 닫으면 상태에서 사라지고 다시 조회할 수 없다. 브라우저 저장소에
 * 쓰지 않는다.
 */
export function AgentInboxConnectPanel({
  status, revealedKey, isIssuing, error, onIssue, onRevoke, onClose,
}: AgentInboxConnectPanelProps) {
  const heading = useRef<HTMLHeadingElement>(null)
  const [isGuideOpen, setIsGuideOpen] = useState(false)
  const { copy, notice } = useCopy()

  useEffect(() => { heading.current?.focus() }, [])

  async function handleRevoke() {
    if (!window.confirm('에이전트 연결을 해제할까요? 해제하면 지금 키로는 공고를 보낼 수 없습니다.')) return
    await onRevoke()
  }

  const issueButton = (
    <button type="button" className={status.hasKey ? 'ghost-button' : 'cta-button'} onClick={() => void onIssue()} disabled={isIssuing}>
      {isIssuing ? '만드는 중' : status.hasKey ? '키 재발급' : '연결 키 만들기'}
    </button>
  )

  return (
    <section className="page inbox-connect" aria-label="에이전트 연결">
      <PhoneBar title="에이전트 연결" onBack={onClose} />
      <BackLink label="추천받은 공고" onClick={onClose} />
      <div className="columns page__grow">
        <div className="columns__main">
          <h1 ref={heading} tabIndex={-1}>{revealedKey
            ? <>이 키를 에이전트에 <br className="phone-break" />넣어 주세요</>
            : '에이전트 연결'}</h1>
          <p className="page-sub">키를 넣으면 에이전트가 찾은 공고를 여기로 보내요.</p>
          {error ? <p className="form-error" role="alert">{error}</p> : null}
          {revealedKey ? <>
            <label className="field-label input-field" htmlFor="agent-key">연결 키</label>
            <div className="inbox-connect__key">
              <input id="agent-key" className="text-input" type="text" readOnly value={revealedKey.key} onFocus={(event) => event.target.select()} />
              <button type="button" className="ghost-button" onClick={() => void copy(revealedKey.key, '복사했어요.')}>복사</button>
            </div>
            <p className="caption">키는 지금 한 번만 보여 드려요. 비밀번호처럼 다뤄 주시고, 다른 사람에게 보내면 안 돼요.</p>
          </> : null}
          <p className="copy-notice" role="status">{notice}</p>
        </div>
        <aside className="columns__side" aria-label="연결 상태">
          <h2 className="field-label">연결 상태</h2>
          <ul className="line-list">
            <li><span className="line-list__text">AI 에이전트</span><small>{status.hasKey ? '연결됨' : '아직 연결 안 됨'}</small></li>
            {status.hasKey && <>
              <li><span className="line-list__text">키</span><small><code>{status.prefix}…</code></small></li>
              <li><span className="line-list__text">마지막 수신</span><small>{status.lastUsedAt ? formatReceivedAt(status.lastUsedAt) : '아직 없음'}</small></li>
            </>}
            <li className="inbox-connect__guide">
              <button type="button" className="inbox-connect__guide-toggle" aria-expanded={isGuideOpen} onClick={() => setIsGuideOpen((open) => !open)}>
                설정 방법<LineIcon name={isGuideOpen ? 'up' : 'down'} />
              </button>
              {isGuideOpen ? <div className="caption">
                <p>에이전트는 <code>POST /api/agent-inbox/postings</code>로 공고를 보내요. <code>X-Agent-Key</code> 헤더에 이 키를 넣으면 돼요.</p>
                <p>키를 잃어버렸다면 키 재발급으로 새로 만들고, 새 키를 에이전트 설정에 넣어 주세요.</p>
              </div> : null}
            </li>
          </ul>
        </aside>
      </div>
      <div className="dock">
        {revealedKey && <button type="button" className="cta-button" onClick={onClose}>다 넣었어요</button>}
        {issueButton}
        {status.hasKey && <button type="button" className="link-button link-button--danger" onClick={() => void handleRevoke()}>연결 해제</button>}
      </div>
    </section>
  )
}
