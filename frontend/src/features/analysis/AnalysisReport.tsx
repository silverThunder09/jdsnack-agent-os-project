import { useEffect, useId, useRef, useState } from 'react'
import { KeywordList } from './AnalysisPanels'
import type { MatchPreviewResult, SentenceEdit } from '../../types/diagnosis'

/** 결과 화면과 이전 분석 상세가 함께 쓰는 상단 점수 영역. 점수는 JD 적합도 하나만 보여준다. */
export function ScoreHero({ score, summary }: { score: number; summary: string }) {
  return (
    <section className="result-score" role="region" aria-label="분석 점수 요약">
      <div className="result-score__value">
        <span>JD 적합도</span>
        <strong>{score}점</strong>
      </div>
      <div className="result-score__body">
        <progress className="summary-card__meter" aria-label="JD 적합도 점수" value={score} max={100} />
        <p>{summary}</p>
      </div>
    </section>
  )
}

function ReportList({ items, emptyMessage }: { items: string[] | null | undefined; emptyMessage: string }) {
  return items?.length ? <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul> : <p className="match-report__empty">{emptyMessage}</p>
}

/** JD 적합도 본문: ① 보강할 점(Gap)·제안 → ② 누락 키워드 → ③ 강점 순서로 읽힌다. */
export function MatchReport({ match }: { match: MatchPreviewResult }) {
  const fixId = useId()
  const keywordId = useId()
  const strengthId = useId()
  return (
    <div className="match-report">
      <section className="match-report__section match-report__section--priority" aria-labelledby={fixId}>
        <h3 id={fixId}>보강할 점과 제안</h3>
        <div className="match-report__fix">
          <div>
            <h4>보강할 점 (Gap)</h4>
            <ReportList items={match.gaps} emptyMessage="보강할 점이 없습니다." />
          </div>
          <div>
            <h4>제안</h4>
            <ReportList items={match.suggestions} emptyMessage="추가 제안이 없습니다." />
          </div>
        </div>
      </section>
      <section className="match-report__section" aria-labelledby={keywordId}>
        <h3 id={keywordId}>누락 키워드</h3>
        <KeywordList items={match.missingKeywords ?? []} emptyMessage="누락 키워드가 없습니다." />
      </section>
      <section className="match-report__section" aria-labelledby={strengthId}>
        <h3 id={strengthId}>강점</h3>
        <ReportList items={match.strengths} emptyMessage="확인된 강점이 없습니다." />
      </section>
    </div>
  )
}

type CopyState = 'idle' | 'copied' | 'failed'

function CopyImprovedButton({ text, index }: { text: string; index: number }) {
  const [state, setState] = useState<CopyState>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  const handleCopy = async () => {
    if (timer.current) clearTimeout(timer.current)
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch {
      setState('failed')
    }
    timer.current = setTimeout(() => setState('idle'), 2000)
  }

  return (
    <div className="sentence-edit-card__copy">
      <button type="button" className="ghost-button" onClick={() => void handleCopy()} aria-label={`개선문 ${index + 1} 복사`} disabled={!text}>
        {state === 'copied' ? '복사됨' : '개선문 복사'}
      </button>
      <span role="status" className="sentence-edit-card__copy-status">
        {state === 'copied' ? '개선문을 복사했습니다.' : state === 'failed' ? '복사하지 못했습니다. 개선문을 직접 선택해 복사해 주세요.' : ''}
      </span>
    </div>
  )
}

/** 문장 첨삭: 원문과 개선문을 나란히(모바일은 위아래) 보여주고 개선문을 한 번에 복사한다. */
export function SentenceEditList({ edits }: { edits: SentenceEdit[] }) {
  if (!edits.length) return <p className="sentence-edit-empty">첨삭할 문장이 없습니다.</p>
  return (
    <ol className="sentence-edit-list" aria-label="문장 첨삭 결과">
      {edits.map((edit, index) => (
        <li className="sentence-edit-card" key={`${edit.original}-${index}`}>
          <div className="sentence-edit-card__compare">
            <div className="sentence-edit-card__original">
              <span>원문</span>
              <p>{edit.original || '(내용 없음)'}</p>
            </div>
            <div className="sentence-edit-card__improved">
              <span>개선문</span>
              <p>{edit.improved || '(내용 없음)'}</p>
            </div>
          </div>
          <div className="sentence-edit-card__footer">
            <p className="sentence-edit-card__reason"><span>개선 사유</span> {edit.reason || '(내용 없음)'}</p>
            <CopyImprovedButton text={edit.improved} index={index} />
          </div>
        </li>
      ))}
    </ol>
  )
}
