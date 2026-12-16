import { useEffect, useMemo, useRef, useState } from 'react'
import { useAgentInbox, type AgentInboxStatusFilter } from '../../hooks/useAgentInbox'
import type { AgentJobPosting, AgentPostingListItem } from '../../types/agentInbox'
import { AgentInboxConnectPanel } from './AgentInboxConnectPanel'
import {
  companyInitial,
  deadlineChip,
  formatReceivedAt,
  groupPostings,
  sortPostings,
  statusCount,
} from './agentInboxUtils'
import './AgentInboxView.css'

interface AgentInboxViewProps {
  /** 가져온 공고로 분석 입력을 채우고 새 분석 화면으로 이동한다. */
  onUsePosting: (posting: AgentJobPosting) => void
}

const STATUS_TABS: Array<{ value: AgentInboxStatusFilter; label: string }> = [
  { value: 'ALL', label: '전체' },
  { value: 'NEW', label: '새 공고' },
  { value: 'IMPORTED', label: '분석함' },
]

function metaLine(posting: AgentPostingListItem): string {
  return [posting.companyName ?? '회사 미상', posting.career].filter(Boolean).join(' · ')
}

export function AgentInboxView({ onUsePosting }: AgentInboxViewProps) {
  const inbox = useAgentInbox()
  const [connectOpen, setConnectOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [searchInput, setSearchInput] = useState('')
  const [busyId, setBusyId] = useState('')
  const connectTrigger = useRef<HTMLButtonElement>(null)

  const today = useMemo(() => new Date(), [])
  const ordered = useMemo(() => sortPostings(inbox.items, inbox.sort), [inbox.items, inbox.sort])
  // 마감순은 날짜 묶음이 의미를 잃으므로 한 목록으로 보여 준다. 받은순일 때만 날짜로 묶는다.
  const groups = useMemo<Array<{ key: string; label: string; items: AgentPostingListItem[] }>>(
    () => (inbox.sort === 'received'
      ? groupPostings(ordered, today)
      : [{ key: 'deadline-sorted', label: '', items: ordered }]),
    [inbox.sort, ordered, today],
  )
  const { load } = inbox

  useEffect(() => {
    void load()
  }, [load])

  const detail = inbox.detail

  function openConnect() {
    setConnectOpen(true)
  }

  /**
   * 팝업을 닫는다. 닫기 경로(✕·Esc·바깥 클릭·연결 알약)가 모두 이 함수를 지나므로, 여기서 발급한 키
   * 원문도 함께 지운다. 화면에 남겨 두면 자리를 비운 사이 다시 열어 키를 볼 수 있다.
   */
  function closeConnect() {
    setConnectOpen(false)
    inbox.dismissKey()
    connectTrigger.current?.focus()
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

  return (
    <section className="inbox" aria-label="AI 에이전트 추천함">
      <header className="inbox__head">
        <div className="inbox__title">
          <h1>에이전트가 찾아온 공고를 골라 쓰세요</h1>
          <p className="inbox__summary">
            공고 {inbox.summary.total}건 중 분석하지 않은 공고 {inbox.summary.newCount}건
          </p>
        </div>
        <button
          ref={connectTrigger}
          type="button"
          className="inbox-pill"
          data-connected={inbox.keyStatus.hasKey}
          onClick={openConnect}
        >
          <span className="inbox-pill__dot" aria-hidden="true" />
          {inbox.isLoading ? '불러오는 중...' : inbox.keyStatus.hasKey ? '에이전트 연결됨' : '에이전트 연결하기'}
        </button>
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
              placeholder="공고·회사 검색"
              aria-label="공고 검색"
              value={searchInput}
              onChange={(event) => {
                setSearchInput(event.target.value)
                inbox.updateSearch(event.target.value)
              }}
            />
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
            <div className="inbox-list__sort">
              <label htmlFor="inbox-sort">정렬</label>
              <select
                id="inbox-sort"
                className="inbox-select"
                value={inbox.sort}
                onChange={(event) => inbox.setSort(event.target.value === 'deadline' ? 'deadline' : 'received')}
              >
                <option value="received">받은순</option>
                <option value="deadline">마감순</option>
              </select>
              <button type="button" className="inbox-link-button" onClick={inbox.toggleSelectionMode}>
                {inbox.selectionMode ? '선택 취소' : '선택'}
              </button>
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
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => void inbox.bulkImport()}
                  disabled={inbox.selectedIds.length === 0 || inbox.isBulkBusy}
                >
                  분석함 표시
                </button>
                <button
                  type="button"
                  className="danger-button"
                  onClick={() => void handleBulkDelete()}
                  disabled={inbox.selectedIds.length === 0 || inbox.isBulkBusy}
                >
                  삭제
                </button>
                <button type="button" className="inbox-link-button" onClick={inbox.toggleSelectionMode}>취소</button>
              </div>
            </div>
          ) : null}

          <div className="inbox-list__scroll">
            {inbox.isLoading && inbox.items.length === 0 ? (
              <p className="inbox-empty">추천함을 불러오고 있습니다.</p>
            ) : groups.length === 0 ? (
              <div className="inbox-empty">
                {inbox.search || inbox.statusFilter !== 'ALL' ? (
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
                ) : (
                  <>
                    <p>아직 에이전트가 보낸 공고가 없습니다.</p>
                    {!inbox.keyStatus.hasKey ? (
                      <button type="button" className="ghost-button" onClick={openConnect}>연결 키 만들기</button>
                    ) : null}
                  </>
                )}
              </div>
            ) : (
              groups.map((group) => (
                <section key={group.key} className="inbox-group" aria-label={group.label || '마감순 공고'}>
                  {group.label ? <h2 className="inbox-group__label">{group.label}</h2> : null}
                  <ul className="inbox-group__list">
                    {group.items.map((posting) => {
                      const chip = deadlineChip(posting, today)
                      const isSelected = inbox.selectedId === posting.id
                      return (
                        <li key={posting.id}>
                          <div className="inbox-row" data-selected={isSelected} data-selection={inbox.selectionMode}>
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
                              <span className="inbox-row__initial" aria-hidden="true">{companyInitial(posting.companyName)}</span>
                              <span className="inbox-row__text">
                                <span className="inbox-row__title">
                                  {posting.status === 'NEW' ? <span className="inbox-row__dot" role="img" aria-label="새 공고" /> : null}
                                  <span className="inbox-row__title-text">{posting.title}</span>
                                </span>
                                <span className="inbox-row__meta">{metaLine(posting)}</span>
                              </span>
                              <span className={`inbox-chip inbox-chip--${chip.tone}`}>{chip.label}</span>
                            </button>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              ))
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
                <div className="inbox-detail__top">
                  <button
                    type="button"
                    className="inbox-link-button inbox-detail__back"
                    onClick={inbox.closeDetail}
                    aria-label="목록으로 돌아가기"
                  >
                    ← 목록
                  </button>
                  <span className={`inbox-chip inbox-chip--${detail.status === 'NEW' ? 'new' : 'imported'}`}>
                    {detail.status === 'NEW' ? '새 공고' : '분석함'}
                  </span>
                  <span className={`inbox-chip inbox-chip--${deadlineChip(detail, today).tone}`}>
                    {deadlineChip(detail, today).label}
                  </span>
                  <span className="inbox-detail__received">받은 시각 {formatReceivedAt(detail.createdAt)}</span>
                  <div className="inbox-detail__menu">
                    <button
                      type="button"
                      className="inbox-icon-button"
                      aria-haspopup="menu"
                      aria-expanded={menuOpen}
                      aria-label="공고 더보기"
                      onClick={() => setMenuOpen((open) => !open)}
                    >
                      ⋯
                    </button>
                    {menuOpen ? (
                      <div className="inbox-detail__menu-items" role="menu">
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => void handleDelete(detail)}
                          disabled={busyId === detail.id}
                        >
                          삭제
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
                <p className="inbox-detail__company">{detail.companyName ?? '회사 미상'}</p>
                <h2>{detail.title}</h2>
              </header>

              <div className="inbox-detail__body">
                <dl className="inbox-detail__facts">
                  <div><dt>근무지</dt><dd>{detail.location || '정보 없음'}</dd></div>
                  <div><dt>경력</dt><dd>{detail.career || '정보 없음'}</dd></div>
                  <div><dt>고용형태</dt><dd>{detail.employmentType || '정보 없음'}</dd></div>
                  <div><dt>마감</dt><dd>{detail.deadline || '정보 없음'}</dd></div>
                </dl>

                {detail.duties.length > 0 ? (
                  <section className="inbox-detail__section">
                    <h3>주요업무</h3>
                    <ol className="inbox-detail__duties">
                      {detail.duties.map((duty, index) => <li key={`${duty}-${index}`}>{duty}</li>)}
                    </ol>
                  </section>
                ) : null}

                {detail.requirements.length > 0 ? (
                  <section className="inbox-detail__section">
                    <h3>자격요건</h3>
                    <ul className="inbox-detail__bullets">
                      {detail.requirements.map((requirement, index) => <li key={`${requirement}-${index}`}>{requirement}</li>)}
                    </ul>
                  </section>
                ) : null}

                {detail.preferred.length > 0 ? (
                  <section className="inbox-detail__section">
                    <h3>우대사항</h3>
                    <ul className="inbox-detail__bullets">
                      {detail.preferred.map((preferred, index) => <li key={`${preferred}-${index}`}>{preferred}</li>)}
                    </ul>
                  </section>
                ) : null}

                {detail.techStack.length > 0 ? (
                  <section className="inbox-detail__section">
                    <h3>기술스택</h3>
                    <ul className="inbox-detail__tags">
                      {detail.techStack.map((tech, index) => <li key={`${tech}-${index}`} className="inbox-tag">{tech}</li>)}
                    </ul>
                  </section>
                ) : null}

                <p className="inbox-detail__hint">분석하면 주요업무마다 이력서 근거를 찾아 드려요.</p>

                {!detail.hasStructuredDetails ? (
                  <section className="inbox-detail__section">
                    <h3>설명</h3>
                    {detail.description ? (
                      <p className="inbox-detail__description">{detail.description}</p>
                    ) : (
                      <p className="inbox-detail__description">에이전트가 본문 없이 보낸 공고예요. 원본 공고에서 확인해 주세요.</p>
                    )}
                  </section>
                ) : null}
              </div>

              <footer className="inbox-detail__footer">
                <a className="ghost-button inbox-detail__source" href={detail.sourceUrl} target="_blank" rel="noreferrer">
                  원본 공고
                </a>
                <button
                  type="button"
                  className="cta-button inbox-detail__use"
                  onClick={() => void handleUse(detail)}
                  disabled={busyId === detail.id}
                >
                  {detail.status === 'IMPORTED' ? '이 공고로 다시 분석하기' : '이 공고로 분석하기'}
                </button>
              </footer>
            </>
          ) : null}
        </section>
      </div>

      {connectOpen ? (
        <AgentInboxConnectPanel
          status={inbox.keyStatus}
          revealedKey={inbox.revealedKey}
          isIssuing={inbox.isIssuingKey}
          error=""
          onIssue={inbox.issueKey}
          onRevoke={inbox.revokeKey}
          onDismissKey={inbox.dismissKey}
          onClose={closeConnect}
        />
      ) : null}
    </section>
  )
}
