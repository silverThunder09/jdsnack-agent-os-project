import { useEffect, useMemo, useRef, useState } from 'react'
import { LineIcon } from '../../components/LineIcon'
import { PhoneBar } from '../../components/PhoneBar'
import { usePhone } from '../../hooks/usePhone'
import { useAgentInbox, type AgentInboxStatusFilter } from '../../hooks/useAgentInbox'
import type { AgentJobPosting, AgentPostingListItem } from '../../types/agentInbox'
import { AgentInboxConnectPanel } from './AgentInboxConnectPanel'
import {
  deadlineChip,
  formatReceivedAt,
  sortPostings,
  statusCount,
} from './agentInboxUtils'
import './AgentInboxView.css'

interface AgentInboxViewProps {
  /** 가져온 공고로 분석 입력을 채우고 새 분석 화면으로 이동한다. */
  onUsePosting: (posting: AgentJobPosting) => void
  onBack: () => void
}

const STATUS_TABS: Array<{ value: AgentInboxStatusFilter; label: string }> = [
  { value: 'ALL', label: '전체' },
  { value: 'NEW', label: '새 공고' },
  { value: 'IMPORTED', label: '분석함' },
]

function metaLine(posting: AgentPostingListItem): string {
  return [posting.companyName ?? '회사 미상', posting.career].filter(Boolean).join(' · ')
}

export function AgentInboxView({ onUsePosting, onBack }: AgentInboxViewProps) {
  const inbox = useAgentInbox()
  const phone = usePhone()
  const [connectOpen, setConnectOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [searchInput, setSearchInput] = useState('')
  const [busyId, setBusyId] = useState('')
  const connectTrigger = useRef<HTMLButtonElement>(null)

  const today = useMemo(() => new Date(), [])
  const ordered = useMemo(() => sortPostings(inbox.items, inbox.sort), [inbox.items, inbox.sort])
  const { load } = inbox

  useEffect(() => {
    void load()
  }, [load])

  const detail = inbox.detail

  /**
   * 연결 화면을 닫는다. 닫는 길이 모두 이 함수를 지나므로, 여기서 발급한 키 원문도 함께 지운다.
   * 화면에 남겨 두면 자리를 비운 사이 다시 열어 키를 볼 수 있다.
   */
  function closeConnect() {
    setConnectOpen(false)
    inbox.dismissKey()
    requestAnimationFrame(() => connectTrigger.current?.focus())
  }

  async function createFirstKey() {
    if (await inbox.issueKey()) setConnectOpen(true)
  }

  async function handleUse(posting: AgentPostingListItem) {
    setBusyId(posting.id)
    const imported = await inbox.importPosting(posting)
    setBusyId('')
    if (imported) onUsePosting(imported)
  }

  async function handleDelete(posting: AgentPostingListItem) {
    setMenuOpen(false)
    if (!window.confirm('이 공고를 추천함에서 지울까요? 지운 공고는 되돌릴 수 없습니다.')) return
    setBusyId(posting.id)
    await inbox.remove(posting)
    setBusyId('')
  }

  async function handlePurge() {
    if (!window.confirm(`마감 지난 공고 ${inbox.summary.expiredCount}건을 한 번에 지울까요? 지운 공고는 되돌릴 수 없습니다.`)) return
    await inbox.purgeExpired()
  }

  async function handleBulkDelete() {
    if (!window.confirm(`선택한 공고 ${inbox.selectedIds.length}건을 추천함에서 지울까요? 지운 공고는 되돌릴 수 없습니다.`)) return
    await inbox.bulkDelete()
  }

  function handleRowClick(posting: AgentPostingListItem) {
    if (inbox.selectionMode) {
      inbox.toggleSelected(posting.id)
      return
    }
    void inbox.select(posting)
  }

  const isDetailOpen = inbox.selectedId !== null

  const hasFilter = Boolean(inbox.search) || inbox.statusFilter !== 'ALL'
  const isEmpty = !inbox.isLoading && inbox.items.length === 0 && inbox.summary.total === 0 && !hasFilter && !inbox.error

  if (connectOpen) {
    return (
      <AgentInboxConnectPanel
        status={inbox.keyStatus}
        revealedKey={inbox.revealedKey}
        isIssuing={inbox.isIssuingKey}
        error={inbox.error}
        onIssue={inbox.issueKey}
        onRevoke={inbox.revokeKey}
        onClose={closeConnect}
      />
    )
  }

  if (isEmpty && !inbox.keyStatus.hasKey) {
    return (
      <section className="page" aria-label="추천받은 공고">
        <PhoneBar title="추천받은 공고" onBack={onBack} />
        <div className="page__narrow page__grow">
          <h1>아직 받은 공고가 <br className="phone-break" />없어요</h1>
          <p className="page-sub">쓰고 있는 AI 에이전트를 연결하면, 찾은 공고가 여기로 와요.</p>
          <ol className="line-list inbox-steps">
            {['연결 키 만들기', '에이전트 설정에 키 넣기', '받은 공고를 골라 바로 분석하기'].map((step, index) => (
              <li key={step}><span className="pick-list__number" aria-hidden="true">{index + 1}</span><span className="line-list__text">{step}</span></li>
            ))}
          </ol>
        </div>
        <div className="dock">
          <button type="button" className="cta-button" disabled={inbox.isIssuingKey} onClick={() => void createFirstKey()}>
            {inbox.isIssuingKey ? '연결 키 만드는 중' : '연결 키 만들기'}
          </button>
        </div>
      </section>
    )
  }

  const selectionToggle = (
    <button type="button" className="inbox-link-button" onClick={inbox.toggleSelectionMode}>
      {inbox.selectionMode ? '선택 취소' : '선택'}
    </button>
  )
  const deadline = detail && deadlineChip(detail, today)
  const detailMenu = detail && (
    <div className="inbox-detail__menu">
      <button type="button" className="inbox-icon-button" aria-haspopup="menu" aria-expanded={menuOpen} aria-label="공고 더보기"
        onClick={() => setMenuOpen((open) => !open)}>
        <LineIcon name="more" size={24} strokeWidth={3} />
      </button>
      {menuOpen ? (
        <div className="inbox-detail__menu-items" role="menu">
          <button type="button" role="menuitem" onClick={() => void handleDelete(detail)} disabled={busyId === detail.id}>삭제</button>
        </div>
      ) : null}
    </div>
  )

  return (
    <section className="inbox" aria-label="추천받은 공고">
      {isDetailOpen
        ? <PhoneBar onBack={inbox.closeDetail} action={phone && detailMenu} />
        : <PhoneBar title="추천받은 공고" onBack={onBack} action={phone && selectionToggle} />}
      <header className="inbox__head" data-detail={isDetailOpen}>
        <h1>추천받은 공고</h1>
        <span className="inbox__state">{inbox.isLoading ? '불러오는 중' : inbox.keyStatus.hasKey ? '에이전트 연결됨' : '에이전트 연결 안 됨'}</span>
        <button ref={connectTrigger} type="button" className="inbox-link-button" onClick={() => setConnectOpen(true)}>연결 설정</button>
      </header>

      {inbox.error ? <p className="form-error inbox__alert" role="alert">{inbox.error}</p> : null}
      {inbox.notice ? (
        <p className="inbox__notice" role="status">
          {inbox.notice}
          <button type="button" className="inbox-link-button" onClick={inbox.dismissNotice}>닫기</button>
        </p>
      ) : null}

      <div className="inbox__body" data-detail={isDetailOpen}>
        <aside className="inbox-list" aria-label="추천 공고 목록">
          <div className="inbox-list__tools">
            <input
              type="search"
              className="inbox-search"
              placeholder="공고, 회사 검색"
              aria-label="공고 검색"
              value={searchInput}
              onChange={(event) => {
                setSearchInput(event.target.value)
                inbox.updateSearch(event.target.value)
              }}
            />
            <div className="inbox-list__bar">
              <div className="inbox-tabs" role="group" aria-label="공고 상태">
                {STATUS_TABS.map((tab) => (
                  <button
                    key={tab.value}
                    type="button"
                    className="inbox-tab"
                    aria-pressed={inbox.statusFilter === tab.value}
                    onClick={() => inbox.setStatusFilter(tab.value)}
                  >
                    {tab.label} {statusCount(inbox.summary, tab.value)}
                  </button>
                ))}
              </div>
              <select
                className="inbox-select"
                aria-label="정렬"
                value={inbox.sort}
                onChange={(event) => inbox.setSort(event.target.value === 'deadline' ? 'deadline' : 'received')}
              >
                <option value="received">받은순</option>
                <option value="deadline">마감순</option>
              </select>
              {!phone && selectionToggle}
            </div>
          </div>

          {inbox.summary.expiredCount > 0 ? (
            <div className="inbox-expired" role="status">
              <span>마감 지난 공고 {inbox.summary.expiredCount}건</span>
              <button type="button" className="inbox-link-button" onClick={() => void handlePurge()} disabled={inbox.isBulkBusy}>
                한 번에 정리
              </button>
            </div>
          ) : null}

          {inbox.selectionMode ? (
            <div className="inbox-selection" role="status">
              <strong>{inbox.selectedIds.length}건 선택</strong>
              <div className="inbox-selection__actions">
                <button type="button" className="inbox-link-button" onClick={() => void inbox.bulkImport()}
                  disabled={inbox.selectedIds.length === 0 || inbox.isBulkBusy}>분석함 표시</button>
                <button type="button" className="inbox-link-button inbox-link-button--danger" onClick={() => void handleBulkDelete()}
                  disabled={inbox.selectedIds.length === 0 || inbox.isBulkBusy}>삭제</button>
              </div>
            </div>
          ) : null}

          <div className="inbox-list__scroll">
            {inbox.isLoading && inbox.items.length === 0 ? (
              <p className="inbox-empty">받은 공고를 불러오고 있어요.</p>
            ) : ordered.length === 0 ? (
              <div className="inbox-empty">
                {hasFilter ? (
                  <>
                    <p>조건에 맞는 공고가 없어요.</p>
                    <button
                      type="button"
                      className="inbox-link-button"
                      onClick={() => {
                        setSearchInput('')
                        inbox.updateSearch('')
                        inbox.setStatusFilter('ALL')
                      }}
                    >
                      조건 지우기
                    </button>
                  </>
                ) : <p>아직 받은 공고가 없어요.</p>}
              </div>
            ) : (
              <ul className="inbox-list__items">
                {ordered.map((posting) => {
                  const chip = deadlineChip(posting, today)
                  const isSelected = inbox.selectedId === posting.id
                  return (
                    <li key={posting.id} className="inbox-row" data-selected={isSelected}>
                      {inbox.selectionMode ? (
                        <input
                          type="checkbox"
                          className="inbox-row__check"
                          aria-label={`${posting.title} 선택`}
                          checked={inbox.selectedIds.includes(posting.id)}
                          onChange={() => inbox.toggleSelected(posting.id)}
                        />
                      ) : null}
                      <button
                        type="button"
                        className="inbox-row__button"
                        aria-current={isSelected ? 'true' : undefined}
                        onClick={() => handleRowClick(posting)}
                      >
                        <span className="inbox-row__text">
                          <span className="inbox-row__title">
                            {posting.title}
                            {posting.status === 'NEW' ? <span className="inbox-row__dot" role="img" aria-label="새 공고" /> : null}
                          </span>
                          <span className="inbox-row__meta">{metaLine(posting)}</span>
                        </span>
                        <span className={`inbox-due inbox-due--${chip.tone}`}>{chip.label}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}

            {inbox.nextCursor ? (
              <button
                type="button"
                className="inbox-more"
                onClick={() => void inbox.loadMore()}
                disabled={inbox.isLoadingMore}
              >
                {inbox.isLoadingMore ? '불러오는 중...' : '이전 공고 더 보기'}
              </button>
            ) : null}
          </div>
        </aside>

        <section className="inbox-detail" aria-label="공고 상세">
          {!isDetailOpen ? (
            <p className="inbox-detail__placeholder">왼쪽에서 공고를 고르면 자세히 볼 수 있어요.</p>
          ) : inbox.detailState === 'loading' ? (
            <p className="inbox-detail__placeholder">공고를 불러오고 있습니다.</p>
          ) : inbox.detailState === 'error' ? (
            <div className="inbox-detail__placeholder" role="alert">
              <p>{inbox.detailError}</p>
              <button type="button" className="ghost-button" onClick={() => void inbox.reloadDetail()}>다시 불러오기</button>
            </div>
          ) : detail ? (
            <>
              <header className="inbox-detail__head">
                <div>
                  <p className="inbox-detail__company">{detail.companyName ?? '회사 미상'}</p>
                  <h2>{detail.title}</h2>
                </div>
                {!phone && detailMenu}
              </header>

              <div className="inbox-detail__body">
                <dl className="facts inbox-detail__facts">
                  <div><dt>근무지</dt><dd>{detail.location || '정보 없음'}</dd></div>
                  <div><dt>경력</dt><dd>{detail.career || '정보 없음'}</dd></div>
                  <div><dt>고용형태</dt><dd>{detail.employmentType || '정보 없음'}</dd></div>
                  <div><dt>마감</dt><dd>{detail.deadline || '정보 없음'}{detail.deadlineDate && deadline ? ` (${deadline.label})` : ''}</dd></div>
                </dl>

                {([['주요업무', detail.duties], ['자격요건', detail.requirements], ['우대사항', detail.preferred]] as const).map(([label, lines]) => (
                  lines.length > 0 && <section key={label} className="inbox-detail__section">
                    <h3>{label}</h3>
                    <ul className="inbox-detail__bullets">{lines.map((line, index) => <li key={`${line}-${index}`}>{line}</li>)}</ul>
                  </section>
                ))}

                {detail.techStack.length > 0 ? (
                  <section className="inbox-detail__section">
                    <h3>기술스택</h3>
                    <p>{detail.techStack.join(', ')}</p>
                  </section>
                ) : null}

                {!detail.hasStructuredDetails ? (
                  <section className="inbox-detail__section">
                    <h3>설명</h3>
                    <p className="inbox-detail__description">{detail.description
                      || '에이전트가 본문 없이 보낸 공고예요. 원본 공고에서 확인해 주세요.'}</p>
                  </section>
                ) : null}

                <p className="inbox-detail__received">
                  {detail.status === 'NEW' ? '새 공고' : '분석함'} · 받은 시각 {formatReceivedAt(detail.createdAt)}
                </p>
              </div>

              <footer className="inbox-detail__footer">
                <button
                  type="button"
                  className="cta-button inbox-detail__use"
                  onClick={() => void handleUse(detail)}
                  disabled={busyId === detail.id}
                >
                  {detail.status === 'IMPORTED' ? '이 공고로 다시 분석' : '이 공고로 분석'}
                </button>
                <a className="ghost-button inbox-detail__source" href={detail.sourceUrl} target="_blank" rel="noreferrer">
                  원본 공고
                </a>
              </footer>
            </>
          ) : null}
        </section>
      </div>
    </section>
  )
}
