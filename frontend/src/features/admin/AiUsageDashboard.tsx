import { useAdminAiUsage } from '../../hooks/useAdminAiUsage'
import { ADMIN_PAGE_SIZE } from '../../services/adminAiUsage'
import type { AiCallFeature, AiCallStatus, AiUsageDaily, AiUsageSummary } from '../../types/adminAiUsage'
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

const ESTIMATE_NOTICE = '토큰 기반 예상치이며 실제 청구액과 다를 수 있습니다.'

type Props = {
  onGoHome: () => void
}

export function AiUsageDashboard({ onGoHome }: Props) {
  const { overview, calls, callsError, filter, updateFilter } = useAdminAiUsage()

  if (overview.status === 'loading') {
    return (
      <section className="admin-page" aria-label="AI 비용 관리자 대시보드">
        <p className="admin-page__status" aria-live="polite">관리자 데이터를 불러오고 있습니다...</p>
      </section>
    )
  }

  if (overview.status === 'forbidden') {
    return (
      <section className="admin-page admin-page--blocked" aria-label="관리자 권한 없음">
        <h1>관리자 권한이 필요합니다</h1>
        <p>이 화면은 관리자 계정만 볼 수 있습니다.</p>
        <button type="button" className="ghost-button" onClick={onGoHome}>홈으로 가기</button>
      </section>
    )
  }

  if (overview.status === 'error') {
    return (
      <section className="admin-page" aria-label="AI 비용 관리자 대시보드">
        <p className="admin-page__status admin-page__status--error" role="alert">{overview.message}</p>
      </section>
    )
  }

  const { summary, daily } = overview
  const totalPages = calls ? Math.max(1, Math.ceil(calls.totalCount / ADMIN_PAGE_SIZE)) : 1
  const currentPage = filter.page ?? 0

  return (
    <section className="admin-page" aria-label="AI 비용 관리자 대시보드">
      <header className="admin-page__head">
        <div>
          <h1>AI 비용·호출 로그</h1>
          <p className="admin-page__sub">{summary.from} ~ {summary.to} · {ESTIMATE_NOTICE}</p>
        </div>
      </header>

      <SummaryCards summary={summary} />
      <DailyChart daily={daily} />
      <BreakdownTables summary={summary} />

      <section className="admin-card" aria-labelledby="admin-calls-title">
        <div className="admin-card__head">
          <h2 id="admin-calls-title">최근 호출 로그</h2>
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
        {callsError ? <p className="admin-page__status admin-page__status--error" role="alert">{callsError}</p> : null}
        {calls && calls.items.length === 0 ? (
          <p className="admin-empty">조건에 맞는 호출 기록이 없습니다.</p>
        ) : null}
        {calls && calls.items.length > 0 ? (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th scope="col">시각</th>
                  <th scope="col">기능</th>
                  <th scope="col">모델</th>
                  <th scope="col">결과</th>
                  <th scope="col" className="admin-num">입력</th>
                  <th scope="col" className="admin-num">출력</th>
                  <th scope="col" className="admin-num">thinking</th>
                  <th scope="col" className="admin-num">소요</th>
                  <th scope="col" className="admin-num">예상 비용</th>
                  <th scope="col">사용자</th>
                </tr>
              </thead>
              <tbody>
                {calls.items.map((call) => (
                  <tr key={call.callId} className={call.status === 'FAILURE' ? 'admin-row--failure' : undefined}>
                    <td>{formatCallTime(call.createdAt)}</td>
                    <td>{featureLabel(call.feature)}</td>
                    <td>{call.model}</td>
                    <td>
                      {call.status === 'FAILURE'
                        ? <span className="admin-badge admin-badge--failure">실패 {call.failureCode ?? ''}</span>
                        : <span className="admin-badge">성공</span>}
                    </td>
                    <td className="admin-num">{formatCount(call.promptTokens)}</td>
                    <td className="admin-num">{formatCount(call.outputTokens)}</td>
                    <td className="admin-num">{formatCount(call.thinkingTokens)}</td>
                    <td className="admin-num">{formatMs(call.latencyMs)}</td>
                    <td className="admin-num">{formatUsd(call.costUsd)}</td>
                    <td>{call.userRef ?? '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {calls && calls.totalCount > ADMIN_PAGE_SIZE ? (
          <nav className="admin-pager" aria-label="호출 로그 페이지">
            <button type="button" className="ghost-button" disabled={currentPage === 0} onClick={() => updateFilter({ ...filter, page: currentPage - 1 })}>이전</button>
            <span>{currentPage + 1} / {totalPages}</span>
            <button type="button" className="ghost-button" disabled={currentPage + 1 >= totalPages} onClick={() => updateFilter({ ...filter, page: currentPage + 1 })}>다음</button>
          </nav>
        ) : null}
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

function SummaryCards({ summary }: { summary: AiUsageSummary }) {
  const cards = [
    { label: '오늘 예상 비용', value: formatUsd(summary.todayCostUsd), sub: formatKrw(summary.todayCostUsd, summary.krwPerUsd) },
    { label: '이번 달 예상 비용', value: formatUsd(summary.periodCostUsd), sub: formatKrw(summary.periodCostUsd, summary.krwPerUsd) },
    {
      label: '이번 달 호출 수',
      value: formatCount(summary.callCount),
      sub: summary.uncostedCallCount > 0 ? `비용 미계산 ${formatCount(summary.uncostedCallCount)}건` : null,
    },
    { label: '실패율', value: formatPercent(summary.failureRate), sub: `실패 ${formatCount(summary.failureCount)}건` },
  ]
  return (
    <div className="admin-summary">
      {cards.map((card) => (
        <article key={card.label} className="admin-summary__card">
          <span>{card.label}</span>
          <strong>{card.value}</strong>
          {card.sub ? <small>{card.sub}</small> : null}
        </article>
      ))}
    </div>
  )
}

function DailyChart({ daily }: { daily: AiUsageDaily[] }) {
  const maxCost = Math.max(0, ...daily.map((day) => day.costUsd))
  const hasCalls = daily.some((day) => day.callCount > 0)
  return (
    <section className="admin-card" aria-labelledby="admin-daily-title">
      <div className="admin-card__head">
        <h2 id="admin-daily-title">최근 30일 일별 예상 비용</h2>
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
        <p className="admin-empty">최근 30일 동안 기록된 AI 호출이 없습니다.</p>
      )}
    </section>
  )
}

function BreakdownTables({ summary }: { summary: AiUsageSummary }) {
  return (
    <section className="admin-card" aria-labelledby="admin-breakdown-title">
      <div className="admin-card__head">
        <h2 id="admin-breakdown-title">기능·모델별 사용량</h2>
      </div>
      {summary.byFeature.length === 0 ? (
        <p className="admin-empty">이 기간에 기록된 AI 호출이 없습니다.</p>
      ) : (
        <div className="admin-breakdown">
          <div className="admin-table-wrap">
            <table className="admin-table">
              <caption>기능별</caption>
              <thead>
                <tr>
                  <th scope="col">기능</th>
                  <th scope="col" className="admin-num">호출</th>
                  <th scope="col" className="admin-num">토큰</th>
                  <th scope="col" className="admin-num">예상 비용</th>
                  <th scope="col" className="admin-num">평균 소요</th>
                </tr>
              </thead>
              <tbody>
                {summary.byFeature.map((row) => (
                  <tr key={row.feature}>
                    <td>{featureLabel(row.feature)}</td>
                    <td className="admin-num">{formatCount(row.callCount)}</td>
                    <td className="admin-num">{formatCount(row.totalTokens)}</td>
                    <td className="admin-num">{formatUsd(row.costUsd)}</td>
                    <td className="admin-num">{formatMs(row.avgLatencyMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
        </div>
      )}
    </section>
  )
}
