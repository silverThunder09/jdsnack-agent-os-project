import { Fragment, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { useAdminRequest } from '../../hooks/useAdminAiUsage'
import { fetchAiUsageUser, fetchAiUsageUsers } from '../../services/adminAiUsage'
import type { AiUsagePeriod, AiUsageRange, AiUsageUserDetail } from '../../types/adminAiUsage'
import { AdminPager, AdminRequestStatus } from './AdminUsageControls'
import { featureLabel, formatCallTime, formatCount, formatUsd } from './aiUsageFormat'

const phoneQuery = '(max-width: 639px)'
const readPhoneWidth = () => window.matchMedia?.(phoneQuery).matches ?? false

function subscribeToPhoneWidth(update: () => void) {
  const media = window.matchMedia?.(phoneQuery)
  media?.addEventListener('change', update)
  return () => media?.removeEventListener('change', update)
}

type Props = {
  range: AiUsageRange
  period: AiUsagePeriod
  userRef?: string
  onSelect: (ref?: string) => void
  onShowCalls: () => void
}

export function AdminUserUsage({ range, period, userRef, onSelect, onShowCalls }: Props) {
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [pagination, setPagination] = useState({ range, page: 0 })
  const page = pagination.range === range ? pagination.page : 0
  const invalid = query !== '' && !/^[0-9a-f]{1,8}$/.test(query)
  const waiting = query !== search
  const isPhone = useSyncExternalStore(subscribeToPhoneWidth, readPhoneWidth)

  useEffect(() => {
    if (!waiting || invalid) return
    const timer = window.setTimeout(() => setSearch(query), 300)
    return () => window.clearTimeout(timer)
  }, [invalid, query, waiting])

  const loadUsers = useCallback(() => fetchAiUsageUsers(range, search, page), [range, search, page])
  const loadDetail = useMemo(() => userRef ? () => fetchAiUsageUser(userRef) : null, [userRef])
  const users = useAdminRequest(invalid || waiting ? null : loadUsers)
  const detail = useAdminRequest(loadDetail)
  const items = users.status === 'ready' ? users.data.items : []
  const selectedIndex = items.findIndex((item) => item.userRef === userRef)
  const periodLabel = period === 1 ? '오늘' : `${period}일`
  const detailPanel = userRef ? (
    <aside id="admin-user-detail" className="admin-user-detail" aria-label={`사용자 ${userRef} 상세`}>
      <AdminRequestStatus request={detail} loading="사용자 상세를 불러오고 있어요." fallback="사용자 상세를 불러오지 못했어요." />
      {detail.status === 'ready' && <UserDetail detail={detail.data} onShowCalls={onShowCalls} />}
    </aside>
  ) : null

  return (
    <section className="admin-card" aria-labelledby="admin-users-title">
      <div className="admin-card__head">
        <div>
          <h2 id="admin-users-title" tabIndex={-1}>사용자별 사용량</h2>
          <p className="admin-page__sub">이메일과 이름은 저장하지 않아요. 사용자 코드(계정 ID의 해시 앞 8자리)로 찾아요.</p>
        </div>
        <div className="admin-user-search">
          <label className="sr-only" htmlFor="admin-user-search">사용자 코드 검색</label>
          <input
            id="admin-user-search" type="search" placeholder="사용자 코드 8자리" autoComplete="off" spellCheck={false}
            aria-invalid={invalid} aria-describedby={invalid ? 'admin-user-search-error' : undefined}
            value={query} onChange={(event) => { setQuery(event.target.value); setPagination({ range, page: 0 }) }}
          />
          {invalid && (
            <p id="admin-user-search-error" className="admin-page__status--error" role="alert">
              사용자 코드는 0~9, a~f로 된 8자리예요.
            </p>
          )}
        </div>
      </div>

      <div className="admin-users-layout" data-detail={Boolean(userRef)}>
        <div className="admin-users-list">
          {!invalid && (
            <AdminRequestStatus request={waiting ? { status: 'loading' } : users} loading="사용자를 불러오고 있어요."
              fallback="사용자 목록을 불러오지 못했어요." />
          )}
          {users.status === 'ready' && items.length === 0 && (
            <p className="admin-empty" role="status">
              {search ? `‘${search}’로 시작하는 사용자 코드가 없어요.` : '이 기간에 AI를 호출한 사용자가 없어요.'}
            </p>
          )}
          {items.length > 0 && (
            <div className="admin-table-wrap admin-users-table-wrap">
              <table className="admin-table admin-users-table" aria-label="기간별 사용자 사용량" role="table">
                <thead><tr>
                  <th scope="col">사용자</th><th scope="col">오늘 분석</th><th scope="col">{periodLabel} 호출</th>
                  <th scope="col">실패</th><th scope="col">예상 비용</th><th scope="col">마지막 사용</th>
                </tr></thead>
                <tbody role="rowgroup">
                  {items.map((item, index) => {
                    const selected = index === selectedIndex
                    return (
                      <Fragment key={`${item.userRef}-${index}`}>
                        <tr data-selected={selected} role="row">
                          <td role="cell">
                            <button type="button" className="admin-code" aria-label={`사용자 ${item.userRef} 자세히 보기`}
                              aria-expanded={selected} aria-controls={selected ? 'admin-user-detail' : undefined}
                              onClick={() => onSelect(selected ? undefined : item.userRef)}>
                              {item.userRef}
                            </button>
                            {item.role === 'ADMIN' && <span className="admin-badge admin-badge--neutral">관리자</span>}
                          </td>
                          <td role="cell"><span className="admin-mobile-label">오늘 분석</span>{item.todayUsedCount}/{item.dailyLimit}</td>
                          <td role="cell"><span className="admin-mobile-label">{periodLabel} 호출</span>{formatCount(item.callCount)}</td>
                          <td role="cell"><span className="admin-mobile-label">실패</span>{formatCount(item.failureCount)}</td>
                          <td role="cell"><span className="admin-mobile-label">예상 비용</span>{formatUsd(item.costUsd)}</td>
                          <td role="cell" className="admin-last-use">
                            <span className="admin-mobile-label">마지막 사용</span>{item.lastCalledAt ? formatCallTime(item.lastCalledAt) : '—'}
                          </td>
                        </tr>
                        {isPhone && selected && (
                          <tr className="admin-inline-detail" role="row"><td colSpan={6} role="cell">{detailPanel}</td></tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          {users.status === 'ready' && (
            <>
              <p className="admin-page__sub">{periodLabel} 호출이 많은 순서예요. 20명씩 보여 줘요.</p>
              <AdminPager label="사용자 목록 페이지" page={users.data.page} size={users.data.size}
                totalCount={users.data.totalCount} onChange={(next) => setPagination({ range, page: next })} />
            </>
          )}
        </div>
        {(!isPhone || selectedIndex < 0) && detailPanel}
      </div>
    </section>
  )
}

function UserDetail({ detail, onShowCalls }: { detail: AiUsageUserDetail; onShowCalls: () => void }) {
  const maxCount = Math.max(1, ...detail.lastSevenDays.map((day) => day.analysisCount))
  return (
    <>
      <div>
        <h3>{detail.userRef}</h3>
        <p className="admin-page__sub">가입 {detail.joinedAt.slice(0, 10)}</p>
      </div>
      <div>
        <label className="admin-quota-label" htmlFor="admin-user-quota">
          <strong>오늘 분석</strong><span>{detail.todayUsedCount}/{detail.dailyLimit}</span>
        </label>
        <progress id="admin-user-quota" max={Math.max(1, detail.dailyLimit)} value={detail.todayUsedCount} />
        {detail.todayUsedCount >= detail.dailyLimit && (
          <span className="admin-badge admin-badge--warning">오늘 한도를 모두 썼어요</span>
        )}
      </div>
      <div>
        <h4>최근 7일 분석</h4>
        <div className="admin-week" role="img"
          aria-label={detail.lastSevenDays.map((day) => `${day.date} ${day.analysisCount}회`).join(', ')}>
          {detail.lastSevenDays.map((day) => (
            <div key={day.date} aria-hidden="true">
              <span className="admin-week__track">
                <span className="admin-daily__bar" style={{ height: `${day.analysisCount / maxCount * 100}%` }} />
              </span>
              <small>{day.date.slice(8)}일</small>
            </div>
          ))}
        </div>
      </div>
      <div>
        <h4>기능별 호출</h4>
        {detail.byFeature.length > 0 ? (
          <ul className="admin-user-features">
            {detail.byFeature.map((row) => (
              <li key={row.feature}><span>{featureLabel(row.feature)}</span><strong>{formatCount(row.callCount)}회</strong></li>
            ))}
          </ul>
        ) : <p className="admin-page__sub">최근 7일 동안 기록된 AI 호출이 없어요.</p>}
      </div>
      <a className="admin-code" href="#admin-calls-title" onClick={(event) => { event.preventDefault(); onShowCalls() }}>
        이 사용자의 호출 로그 보기
      </a>
    </>
  )
}
