import { useEffect, useState } from 'react'
import { useAgentInbox } from '../../hooks/useAgentInbox'
import type { AgentJobPosting } from '../../types/agentInbox'
import './AgentInboxView.css'

interface AgentInboxViewProps {
  /** 가져온 공고로 분석 입력을 채우고 새 분석 화면으로 이동한다. */
  onUsePosting: (posting: AgentJobPosting) => void
}

function formatDate(value: string | null): string {
  if (!value) return '없음'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return '없음'
  return new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }).format(parsed)
}

function statusLabel(posting: AgentJobPosting): string {
  return posting.status === 'IMPORTED' ? '가져간 공고' : '새 공고'
}

export function AgentInboxView({ onUsePosting }: AgentInboxViewProps) {
  const {
    postings,
    keyStatus,
    revealedKey,
    isLoading,
    isIssuingKey,
    error,
    load,
    importPosting,
    remove,
    issueKey,
    revokeKey,
    dismissKey,
  } = useAgentInbox()
  const [copiedKey, setCopiedKey] = useState(false)
  const [busyPostingId, setBusyPostingId] = useState('')

  useEffect(() => {
    void load()
  }, [load])

  async function handleUse(posting: AgentJobPosting) {
    setBusyPostingId(posting.id)
    const imported = await importPosting(posting)
    setBusyPostingId('')
    if (imported) onUsePosting(imported)
  }

  async function handleDelete(posting: AgentJobPosting) {
    if (!window.confirm('이 공고를 추천함에서 지울까요? 지운 공고는 되돌릴 수 없습니다.')) return
    setBusyPostingId(posting.id)
    await remove(posting)
    setBusyPostingId('')
  }

  async function handleCopyKey() {
    if (!revealedKey) return
    try {
      await navigator.clipboard.writeText(revealedKey.key)
      setCopiedKey(true)
    } catch {
      setCopiedKey(false)
    }
  }

  return (
    <section className="inbox-page" aria-label="AI 에이전트 추천함">
      <header className="inbox-page__head">
        <div>
          <p className="start-page__eyebrow">AI 에이전트 추천함</p>
          <h1>에이전트가 찾아온 공고를 골라 쓰세요</h1>
          <p className="inbox-page__sub">
            피클 같은 AI 에이전트가 보낸 공고가 최신순으로 쌓입니다. 가져온 공고는 바로 분석 입력으로 넘어갑니다.
          </p>
        </div>
        <button type="button" className="ghost-button" onClick={() => void load()} disabled={isLoading}>
          {isLoading ? '불러오는 중...' : '새로고침'}
        </button>
      </header>

      {error ? <p className="form-error" role="alert">{error}</p> : null}

      <section className="inbox-connect" aria-label="에이전트 연결">
        <h2>에이전트 연결</h2>
        {keyStatus.hasKey ? (
          <>
            <p className="inbox-connect__state">
              연결된 키 <code>{keyStatus.prefix}…</code> · 마지막 사용 {formatDate(keyStatus.lastUsedAt)}
            </p>
            <p className="inbox-connect__hint">
              에이전트는 <code>POST /api/agent-inbox/postings</code>에 <code>X-Agent-Key</code> 헤더로 이 키를 넣어 공고를 보냅니다.
            </p>
            <div className="inbox-connect__actions">
              <button type="button" className="ghost-button" onClick={() => void issueKey()} disabled={isIssuingKey}>
                {isIssuingKey ? '발급 중...' : '키 재발급'}
              </button>
              <button type="button" className="danger-button" onClick={() => void revokeKey()}>
                연결 해제
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="inbox-connect__state">아직 연결된 에이전트가 없습니다.</p>
            <p className="inbox-connect__hint">
              연결 키를 만들면 AI 에이전트가 찾은 공고를 이 추천함으로 보낼 수 있습니다.
            </p>
            <div className="inbox-connect__actions">
              <button type="button" className="ghost-button" onClick={() => void issueKey()} disabled={isIssuingKey}>
                {isIssuingKey ? '발급 중...' : '연결 키 만들기'}
              </button>
            </div>
          </>
        )}

        {revealedKey ? (
          <div className="inbox-connect__reveal" role="status">
            <p>키는 지금 한 번만 보여 줍니다. 에이전트 설정에 붙여 넣고 이 화면을 닫으세요.</p>
            <code className="inbox-connect__key">{revealedKey.key}</code>
            <div className="inbox-connect__actions">
              <button type="button" className="ghost-button" onClick={() => void handleCopyKey()}>키 복사</button>
              <button type="button" className="ghost-button" onClick={dismissKey}>닫기</button>
              {copiedKey ? <span className="inbox-connect__copied">복사했어요.</span> : null}
            </div>
          </div>
        ) : null}
      </section>

      <section className="inbox-list" aria-label="추천 공고 목록">
        <h2>받은 공고 {postings.length}건</h2>
        {postings.length === 0 ? (
          <p className="inbox-empty">
            {isLoading ? '추천함을 불러오고 있습니다.' : '아직 에이전트가 보낸 공고가 없습니다.'}
          </p>
        ) : (
          <div className="inbox-list__items">
            {postings.map((posting) => (
              <article key={posting.id} className="inbox-card">
                <div className="inbox-card__head">
                  <span className={`inbox-status inbox-status--${posting.status.toLowerCase()}`}>{statusLabel(posting)}</span>
                  <h3>{posting.title}</h3>
                  <p className="inbox-card__meta">
                    {posting.companyName ?? '회사 미상'} · {posting.deadline ? `마감 ${posting.deadline}` : '마감 미정'} · {posting.agentName}
                  </p>
                  <p className="inbox-card__received">받은 시각 {formatDate(posting.createdAt)}</p>
                </div>
                {posting.description ? <p className="inbox-card__description">{posting.description}</p> : null}
                <div className="inbox-card__actions">
                  <a href={posting.sourceUrl} target="_blank" rel="noreferrer">원본 공고</a>
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={() => void handleUse(posting)}
                    disabled={busyPostingId === posting.id}
                  >
                    {posting.status === 'IMPORTED' ? '다시 분석하기' : '가져와서 분석하기'}
                  </button>
                  <button
                    type="button"
                    className="danger-button"
                    onClick={() => void handleDelete(posting)}
                    disabled={busyPostingId === posting.id}
                  >
                    삭제
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </section>
  )
}
