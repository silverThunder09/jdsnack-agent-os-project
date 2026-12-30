import { useRef } from 'react'
import { useAdminAiUsage } from '../../hooks/useAdminAiUsage'
import { AdminApiError } from '../../services/adminAiUsage'
import type { AiCallFeature, AiCallStatus, AiUsageDaily, AiUsagePeriod, AiUsageSummary } from '../../types/adminAiUsage'
import { PhoneBar } from '../../components/PhoneBar'
import { AdminPager, AdminRequestStatus } from './AdminUsageControls'
import { AdminUserUsage } from './AdminUserUsage'
import {
  FEATURE_LABELS,
  featureLabel,
  formatCallTime,
  formatCount,
  formatKrw,
  formatMs,
  formatPercent,
  formatUsd,
} from './aiUsageFormat'

const ESTIMATE_NOTICE = '토큰으로 계산한 값이라 실제 청구와 다를 수 있어요.'
const PERIODS = [{ days: 1, label: '오늘' }, { days: 7, label: '7일' }, { days: 30, label: '30일' }] as const

type Props = {
  onGoHome: () => void
}

export function AiUsageDashboard({ onGoHome }: Props) {
  const { overview, calls, filter, updateFilter, range, period, updatePeriod } = useAdminAiUsage()
  const callsTitle = useRef<HTMLHeadingElement>(null)

  if (overview.status === 'error' && overview.error instanceof AdminApiError && overview.error.code === 'ADMIN_FORBIDDEN') {
    return (
      <section className="page" aria-label="관리자 권한 없음">
        <PhoneBar onBack={onGoHome} />
        <div className="page__grow">
          <h1>관리자만 <br className="phone-break" />볼 수 있어요</h1>
          <p className="page-sub">관리자 계정으로 로그인했는지 확인해 주세요.</p>
        </div>
        <div className="dock"><button type="button" className="cta-button" onClick={onGoHome}>홈으로</button></div>
      </section>
    )
  }

  const data = overview.status === 'ready' ? overview.data : null
  const callPage = calls.status === 'ready' ? calls.data : null

  return (
    <section className="admin-page" aria-label="AI 비용 관리자 대시보드">
      <PhoneBar title="AI 사용량" onBack={onGoHome} />
      <header className="phone-hidden-heading">
        <h1>AI 사용량</h1>
        <p className="page-sub">{ESTIMATE_NOTICE}</p>
      </header>
      <div className="tabs" role="group" aria-label="조회 기간">
        {PERIODS.map(({ days, label }) => (
          <button key={days} type="button" aria-pressed={period === days} onClick={() => updatePeriod(days)}>
            {label}
          </button>
        ))}
      </div>

      <AdminRequestStatus request={overview} loading="관리자 데이터를 불러오고 있습니다..."
        fallback="관리자 데이터를 불러오지 못했습니다." />
      {data && <SummaryCards summary={data.summary} period={period} />}
      <AdminUserUsage range={range} period={period} userRef={filter.userRef}
        onSelect={(userRef) => updateFilter({ userRef })}
        onShowCalls={() => callsTitle.current?.focus()} />
      {data && <DailyChart daily={data.daily} period={period} />}
      {data && <BreakdownTables summary={data.summary} />}

      <section className="admin-card" aria-labelledby="admin-calls-title">
        <div className="admin-card__head">
          <div className="admin-log-title">
            <h2 id="admin-calls-title" ref={callsTitle} tabIndex={-1}>최근 호출 로그</h2>
            {filter.userRef && (
              <span className="admin-filter-chip">
                사용자 {filter.userRef}
                <button type="button" aria-label="사용자 필터 지우기" onClick={() => {
                  updateFilter({ userRef: undefined })
                  callsTitle.current?.focus()
                }}>×</button>
              </span>
            )}
          </div>
          <div className="admin-filters">
            <label>
              <span>기능</span>
              <select
                value={filter.feature ?? ''}
                onChange={(event) => updateFilter({ feature: event.target.value as AiCallFeature | '' })}
              >
                <option value="">전체</option>
                {(Object.keys(FEATURE_LABELS) as AiCallFeature[]).map((feature) => (
                  <option key={feature} value={feature}>{FEATURE_LABELS[feature]}</option>
                ))}
              </select>
            </label>
            <label>
              <span>결과</span>
              <select
                value={filter.status ?? ''}
                onChange={(event) => updateFilter({ status: event.target.value as AiCallStatus | '' })}
              >
                <option value="">전체</option>
                <option value="SUCCESS">성공</option>
                <option value="FAILURE">실패</option>
              </select>
            </label>
          </div>
        </div>
        <AdminRequestStatus request={calls} loading="호출 로그를 불러오고 있어요." fallback="호출 로그를 불러오지 못했습니다." />
        {callPage && callPage.items.length === 0 ? (
          <p className="admin-empty">조건에 맞는 호출 기록이 없습니다.</p>
        ) : null}
        {callPage && callPage.items.length > 0 ? (
          <div className="admin-table-wrap">
            <table className="admin-table admin-calls-table" aria-label="호출 기록" role="table">
              <thead>
                <tr>
                  <th scope="col">시각</th>
                  <th scope="col">기능</th>
                  <th scope="col">모델</th>
                  <th scope="col">결과</th>
                  <th scope="col" className="admin-num">입력</th>
                  <th scope="col" className="admin-num">출력</th>
                  <th scope="col" className="admin-num">추론</th>
                  <th scope="col" className="admin-num">소요</th>
                  <th scope="col" className="admin-num">예상 비용</th>
                  <th scope="col">사용자</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {callPage.items.map((call) => (
                  <tr key={call.callId} role="row" className={call.status === 'FAILURE' ? 'admin-row--failure' : undefined}>
                    <td role="cell"><span className="admin-mobile-label">시각</span>{formatCallTime(call.createdAt)}</td>
                    <td role="cell"><span className="admin-mobile-label">기능</span>{featureLabel(call.feature)}</td>
                    <td role="cell" className="admin-call-model"><span className="admin-mobile-label">모델</span>{call.model}</td>
                    <td role="cell">
                      <span className="admin-mobile-label">결과</span>
                      {call.status === 'FAILURE'
                        ? <span className="admin-badge admin-badge--failure">실패 {call.failureCode ?? ''}</span>
                        : <span className="admin-badge">성공</span>}
                    </td>
                    <td role="cell" className="admin-num"><span className="admin-mobile-label">입력</span>{formatCount(call.promptTokens)}</td>
                    <td role="cell" className="admin-num"><span className="admin-mobile-label">출력</span>{formatCount(call.outputTokens)}</td>
                    <td role="cell" className="admin-num"><span className="admin-mobile-label">추론</span>{formatCount(call.thinkingTokens)}</td>
                    <td role="cell" className="admin-num"><span className="admin-mobile-label">소요</span>{formatMs(call.latencyMs)}</td>
                    <td role="cell" className="admin-num"><span className="admin-mobile-label">예상 비용</span>{formatUsd(call.costUsd)}</td>
                    <td role="cell">
                      <span className="admin-mobile-label">사용자</span>
                      {call.userRef ? (
                        <button type="button" className="admin-code" aria-label={`호출 사용자 ${call.userRef} 선택`}
                          onClick={() => {
                            updateFilter({ userRef: call.userRef ?? undefined })
                            document.getElementById('admin-users-title')?.focus()
                          }}>{call.userRef}</button>
                      ) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {callPage && <AdminPager label="호출 로그 페이지" page={callPage.page} size={callPage.size}
          totalCount={callPage.totalCount} onChange={(page) => updateFilter({ page })} />}
      </section>

      <section className="admin-card" aria-labelledby="admin-quality-title">
        <div className="admin-card__head">
          <h2 id="admin-quality-title">AI 품질 평가</h2>
        </div>
        <p className="admin-empty">표시할 AI 품질 평가 데이터가 없습니다.</p>
      </section>
    </section>
  )
}

function SummaryCards({ summary, period }: { summary: AiUsageSummary; period: AiUsagePeriod }) {
  const cards = [
    { label: `${period}일 예상 비용`, value: formatUsd(summary.periodCostUsd), sub: formatKrw(summary.periodCostUsd, summary.krwPerUsd) },
    { label: '오늘 예상 비용', value: formatUsd(summary.todayCostUsd), sub: formatKrw(summary.todayCostUsd, summary.krwPerUsd) },
    {
      label: 'AI 호출',
      value: `${formatCount(summary.callCount)}번`,
      sub: summary.userCount === undefined ? null : `사용자 ${formatCount(summary.userCount)}명`,
    },
    { label: '실패', value: formatPercent(summary.failureRate), sub: `${formatCount(summary.failureCount)}번` },
  ]
  return (
    <div className="admin-summary-block">
      <div className="admin-summary">
        {cards.map((card) => (
          <article key={card.label} className="admin-summary__card">
            <span>{card.label}</span>
            <strong>{card.value}</strong>
            {card.sub && <small>{card.sub}</small>}
          </article>
        ))}
      </div>
      <p className="admin-page__sub">{summary.from} ~ {summary.to}<span className="phone-only-inline">. {ESTIMATE_NOTICE}</span></p>
      {summary.uncostedCallCount > 0 && (
        <p className="admin-page__sub">비용 미계산 {formatCount(summary.uncostedCallCount)}건</p>
      )}
    </div>
  )
}

function DailyChart({ daily, period }: { daily: AiUsageDaily[]; period: AiUsagePeriod }) {
  const maxCost = Math.max(0, ...daily.map((day) => day.costUsd))
  const hasCalls = daily.some((day) => day.callCount > 0)
  return (
    <section className="admin-card" aria-labelledby="admin-daily-title" data-period={period}>
      <div className="admin-card__head">
        <h2 id="admin-daily-title">{period === 1 ? '오늘 예상 비용 추이' : `최근 ${period}일 일별 예상 비용`}</h2>
      </div>
      {hasCalls ? (
        <ol className="admin-daily" aria-label="일별 예상 비용과 호출 수">
          {daily.map((day) => {
            const height = maxCost > 0 ? Math.max(2, Math.round((day.costUsd / maxCost) * 100)) : 2
            return (
              <li key={day.date} title={`${day.date} · ${formatUsd(day.costUsd)} · 호출 ${day.callCount}건 · 실패 ${day.failureCount}건`}>
                <span className="admin-daily__bar" style={{ height: `${height}%` }} />
                <span className="admin-daily__label">{day.date.slice(5)}</span>
                <span className="sr-only">{`${day.date} ${formatUsd(day.costUsd)} 호출 ${day.callCount}건`}</span>
              </li>
            )
          })}
        </ol>
      ) : (
        <p className="admin-empty">{period === 1 ? '오늘' : `최근 ${period}일 동안`} 기록된 AI 호출이 없습니다.</p>
      )}
    </section>
  )
}

function BreakdownTables({ summary }: { summary: AiUsageSummary }) {
  return (
    <section className="admin-card" aria-labelledby="admin-breakdown-title">
      <div className="admin-card__head">
        <h2 id="admin-breakdown-title">기능별 사용량</h2>
      </div>
      {summary.byFeature.length === 0 ? (
        <p className="admin-empty">이 기간에 기록된 AI 호출이 없습니다.</p>
      ) : (
        <div className="admin-breakdown">
          <div className="admin-table-wrap">
            <table className="admin-table admin-feature-table" aria-label="기능별">
              <thead>
                <tr>
                  <th scope="col">기능</th>
                  <th scope="col" className="admin-num">호출</th>
                  <th scope="col" className="admin-num">예상 비용</th>
                  <th scope="col" className="admin-num admin-feature-latency">평균 소요</th>
                </tr>
              </thead>
              <tbody>
                {summary.byFeature.map((row) => (
                  <tr key={row.feature}>
                    <td>{featureLabel(row.feature)}</td>
                    <td className="admin-num">{formatCount(row.callCount)}</td>
                    <td className="admin-num">{formatUsd(row.costUsd)}</td>
                    <td className="admin-num admin-feature-latency">{formatMs(row.avgLatencyMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <details className="admin-models">
            <summary>모델별 사용량</summary>
            <div className="admin-table-wrap">
            <table className="admin-table">
              <caption>모델별</caption>
              <thead>
                <tr>
                  <th scope="col">모델</th>
                  <th scope="col" className="admin-num">호출</th>
                  <th scope="col" className="admin-num">예상 비용</th>
                </tr>
              </thead>
              <tbody>
                {summary.byModel.map((row) => (
                  <tr key={row.model}>
                    <td>{row.model}</td>
                    <td className="admin-num">{formatCount(row.callCount)}</td>
                    <td className="admin-num">{formatUsd(row.costUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </details>
        </div>
      )}
    </section>
  )
}
