import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import type { ResultState } from '../../types/diagnosis'
import { AnalysisProgress } from './AnalysisProgress'
import type { AnalysisProgressState } from './analysisProgressState'
import { CoverLetterSection } from './CoverLetterSection'
import { ConditionsPanel, MatchCountLabel, MatchItems } from './ResultMatchContent'
import { matchResultCounts, type MatchCount } from './jdSectionContent'
import './AnalysisResultView.css'

const resultTabs = [
  { id: 'responsibilities', label: '주요업무' },
  { id: 'preferred', label: '우대사항' },
  { id: 'conditions', label: '조건·기술' },
] as const

interface AnalysisResultViewProps {
  previewResult: ResultState
  sentenceResult: ResultState
  resultRef: RefObject<HTMLElement | null>
  handleExportResult: () => void
  handlePrintResult: () => void
  handleNewAnalysis: () => void
  handlePrepareInterview?: () => void
  interviewQuestionCount?: number
  analysisProgress: AnalysisProgressState
  resumeText?: string
}

function SummaryCount({ count }: { count: MatchCount }) {
  return count.met === undefined ? <>—</> : <>{count.met} / {count.total}</>
}

export function AnalysisResultView({
  previewResult, sentenceResult, resultRef, handleExportResult, handlePrintResult, handleNewAnalysis,
  handlePrepareInterview, interviewQuestionCount, analysisProgress, resumeText,
}: AnalysisResultViewProps) {
  const [activeTab, setActiveTab] = useState(0)
  const [showSentence, setShowSentence] = useState(false)
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  const scrollRef = useRef<HTMLDivElement>(null)
  const sentenceRef = useRef<HTMLElement>(null)
  const sentenceButtonRef = useRef<HTMLButtonElement>(null)
  const viewId = useId()
  const match = previewResult.matchPreview
  const sentence = sentenceResult.sentencePreview
  const counts = match ? matchResultCounts(match) : undefined
  const warning = match?.experience?.warning
  const pending = analysisProgress.status === 'running'
  const hasResults = Boolean(match || sentence)
  const showTabs = hasResults || analysisProgress.status === 'partial-failure'
  const tabCounts = counts && [counts.responsibilities, counts.preferred, counts.requirements.total ? counts.requirements : counts.tech]

  useEffect(() => { scrollRef.current?.scrollTo?.({ top: 0 }) }, [activeTab])
  useEffect(() => { if (showSentence) sentenceRef.current?.focus() }, [showSentence])

  function moveTab(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const length = resultTabs.length
    const destinations: Record<string, number> = {
      ArrowRight: (index + 1) % length,
      ArrowLeft: (index + length - 1) % length,
      Home: 0,
      End: length - 1,
    }
    const next = destinations[event.key]
    if (typeof next !== 'number') return
    event.preventDefault()
    setActiveTab(next)
    tabRefs.current[next]?.focus()
  }

  return (
    <section className="result-page" aria-label="분석 결과" ref={resultRef} tabIndex={-1}>
      <header className="result-page__head">
        <h1 aria-live="polite">{match?.headline || match?.summary || '분석 결과'}</h1>
        {match?.headline && <p>공고에서 맡을 일과 내 이력서의 근거를 비교했어요.</p>}
      </header>
      <div className="result-page__layout">
        <div className="result-page__main">
          {warning && <p className="result-warning" role="status">
            <span className="result-chip result-chip--warning">확인 필요</span> {warning}
          </p>}
          {showTabs && <div className="result-tabs" role="tablist" aria-label="공고 적합도 결과">
            {resultTabs.map(({ id, label }, index) => (
              <button
                type="button" role="tab" key={id} id={`${viewId}-tab-${id}`}
                ref={(node) => { tabRefs.current[index] = node }}
                aria-controls={`${viewId}-panel-${id}`} aria-selected={activeTab === index}
                tabIndex={activeTab === index ? 0 : -1}
                onClick={() => setActiveTab(index)} onKeyDown={(event) => moveTab(event, index)}
              >
                {label}
                <MatchCountLabel count={tabCounts?.[index]} />
              </button>
            ))}
          </div>}
          <div className="result-page__scroll" ref={scrollRef}>
            {!showTabs && <AnalysisProgress state={analysisProgress} />}
            {analysisProgress.status === 'partial-failure' && <p className="result-partial" role="status">
              일부 분석을 완료하지 못했습니다. 완료된 결과는 확인할 수 있어요.
            </p>}
            {showTabs && resultTabs.map(({ id, label }, index) => (
              <section
                key={id} className={match ? 'result-tab-panel' : 'result-tab-panel result-tab-panel--unavailable'}
                id={`${viewId}-panel-${id}`} role="tabpanel"
                aria-labelledby={`${viewId}-tab-${id}`} hidden={activeTab !== index} tabIndex={0}
              >
                <h2>{label}</h2>
                {!match ? <p role="alert" className="result-error">
                  공고 적합도를 확인하지 못했어요. {previewResult.message}
                </p> : id === 'conditions' ? <ConditionsPanel match={match} count={counts?.requirements} />
                  : <MatchItems kind={id} match={match} />}
                {id === 'responsibilities' && resumeText && <details className="result-existing-tool">
                  <summary>자기소개서 초안</summary>
                  <CoverLetterSection resumeText={resumeText} />
                </details>}
              </section>
            ))}
            {sentence && <section
              className="result-sentences" id={`${viewId}-sentences`} hidden={!showSentence} tabIndex={-1}
              ref={sentenceRef}
              aria-label="문장 첨삭"
            >
              <div className="result-sentences__head">
                <h2>문장 첨삭</h2>
                <button type="button" className="ghost-button" onClick={() => {
                  setShowSentence(false)
                  sentenceButtonRef.current?.focus()
                }}>닫기</button>
              </div>
              {sentence.edits.length ? (
                <div className="sentence-edit-list" aria-label="문장 첨삭 결과">
                  {sentence.edits.map((edit, index) => (
                    <article className="sentence-edit-card" key={index}>
                      <div><span>원문</span><p>{edit.original || '(내용 없음)'}</p></div>
                      <div><span>개선문</span><p>{edit.improved || '(내용 없음)'}</p></div>
                      <div><span>개선 사유</span><p>{edit.reason || '(내용 없음)'}</p></div>
                    </article>
                  ))}
                </div>
              ) : <p>첨삭할 문장이 없습니다.</p>}
            </section>}
          </div>
        </div>
        <aside className="result-page__rail">
          {match && counts && <section className="result-card result-overview" aria-label="한눈에 보기">
            <h2>한눈에 보기</h2>
            <dl>
              <div><dt>해 본 주요업무</dt><dd><SummaryCount count={counts.responsibilities} /></dd></div>
              <div><dt>갖춘 우대사항</dt><dd><SummaryCount count={counts.preferred} /></dd></div>
              <div><dt>일치하는 기술</dt><dd><SummaryCount count={counts.tech} /></dd></div>
              <div><dt>확인할 조건</dt><dd>
                {counts.requirements.met === undefined && !warning
                  ? '—'
                  : `${counts.requirements.total - (counts.requirements.met ?? counts.requirements.total) + Number(Boolean(warning))}개`}
              </dd></div>
              <div><dt>적합도 점수</dt><dd>{match.matchingScore}점</dd></div>
            </dl>
          </section>}
          <section className="result-card result-next" aria-label="다음 할 일">
            <h2>다음 할 일</h2>
            <div className="result-next__primary">
              {sentence && <button type="button" className="cta-button" ref={sentenceButtonRef}
                aria-controls={`${viewId}-sentences`} aria-expanded={showSentence}
                onClick={() => {
                  if (showSentence) sentenceRef.current?.focus()
                  else setShowSentence(true)
                }}
              >문장 첨삭 보기</button>}
              {sentence && <p className="result-next__note">고칠 문장 {sentence.edits.length}개</p>}
              {handlePrepareInterview && !pending && <button type="button" className="ghost-button" onClick={handlePrepareInterview}>
                {interviewQuestionCount === undefined ? '면접 예상 질문' : `면접 예상 질문 ${interviewQuestionCount}개`}
              </button>}
            </div>
            {hasResults && sentenceResult.status === 'error' && <p className="result-error" role="alert">
              문장 첨삭을 완료하지 못했어요. {sentenceResult.message}
            </p>}
            <div className="result-actions">
              {hasResults && <>
                <button type="button" className="ghost-button" onClick={handleExportResult}>내보내기</button>
                <button type="button" className="ghost-button" onClick={handlePrintResult}>인쇄</button>
              </>}
              <button type="button" className="ghost-button" onClick={handleNewAnalysis} disabled={pending}>새 분석</button>
            </div>
          </section>
        </aside>
      </div>
    </section>
  )
}
