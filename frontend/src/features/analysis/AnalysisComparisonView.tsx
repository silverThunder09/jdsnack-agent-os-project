import type { AnalysisHistoryComparison, AnalysisHistoryComparisonItem } from '../../types/diagnosis'
import { jdSourceLabel } from './analysisUtils'

interface AnalysisComparisonViewProps {
  comparison: AnalysisHistoryComparison
  onBack: () => void
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

function cardTitle(item: AnalysisHistoryComparisonItem): string {
  const parts = [item.company, item.jobTitle].filter((part): part is string => Boolean(part))
  return parts.length > 0 ? parts.join(' · ') : jdSourceLabel(item.jdLabel)
}

function ComparisonCard({ item }: { item: AnalysisHistoryComparisonItem }) {
  const title = cardTitle(item)
  const hasMatch = item.matchingScore !== null
  return (
    <article className="comparison-card" aria-label={`${title} 비교 카드`}>
      <header className="comparison-card__head">
        <h2>{title}</h2>
        <p>{jdSourceLabel(item.jdLabel)} · {formatDate(item.createdAt)}</p>
      </header>
      {hasMatch ? (
        <>
          <div className="comparison-card__score">
            <span>JD 적합도</span>
            <strong>{item.matchingScore}점</strong>
          </div>
          <section className="comparison-card__section">
            <h3>핵심 Gap</h3>
            {item.gaps.length > 0 ? (
              <ol>
                {item.gaps.slice(0, 3).map((gap) => <li key={gap}>{gap}</li>)}
              </ol>
            ) : <p className="history-empty">저장된 Gap이 없습니다.</p>}
          </section>
          <section className="comparison-card__section">
            <h3>누락 키워드</h3>
            {item.missingKeywords.length > 0 ? (
              <ul className="comparison-card__keywords">
                {item.missingKeywords.map((keyword) => <li key={keyword}>{keyword}</li>)}
              </ul>
            ) : <p className="history-empty">누락 키워드가 없습니다.</p>}
          </section>
        </>
      ) : (
        <p className="history-empty" role="status">저장된 JD 적합도 결과가 없어 비교할 내용이 없습니다.</p>
      )}
    </article>
  )
}

export function AnalysisComparisonView({ comparison, onBack }: AnalysisComparisonViewProps) {
  return (
    <section className="history-page comparison-page" aria-label="공고 비교">
      <header className="history-page__head">
        <div>
          <p className="start-page__eyebrow">공고 비교</p>
          <h1>어느 공고에 먼저 지원할지 비교하세요</h1>
          <p className="history-page__sub">저장된 분석 결과만 사용하며 새 AI 분석을 실행하지 않습니다.</p>
        </div>
        <button type="button" className="ghost-button" onClick={onBack}>분석 내역으로</button>
      </header>
      {comparison.differentResumes ? (
        <p className="comparison-warning" role="note">
          <strong>이력서가 다름</strong> 선택한 공고 중 서로 다른 이력서로 분석한 항목이 있습니다.
        </p>
      ) : null}
      <div
        className="comparison-grid"
        style={{ ['--comparison-columns' as string]: String(comparison.items.length) }}
      >
        {comparison.items.map((item) => <ComparisonCard key={item.id} item={item} />)}
      </div>
    </section>
  )
}
