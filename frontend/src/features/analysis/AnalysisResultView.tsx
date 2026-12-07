import type { RefObject } from 'react'
import { AnalysisPanel } from './AnalysisPanels'
import { AnalysisProgress } from './AnalysisProgress'
import type { AnalysisProgressState } from './analysisProgressState'
import { MatchReport, ScoreHero, SentenceEditList } from './AnalysisReport'
import type { ResultState } from '../../types/diagnosis'

interface AnalysisResultViewProps {
  previewResult: ResultState
  sentenceResult: ResultState
  resultRef: RefObject<HTMLElement | null>
  handleExportResult: () => void
  handlePrintResult: () => void
  handleNewAnalysis: () => void
  analysisProgress: AnalysisProgressState
}

export function AnalysisResultView(props: AnalysisResultViewProps) {
  const { previewResult, sentenceResult, resultRef, handleExportResult, handlePrintResult, handleNewAnalysis, analysisProgress } = props
  const hasSuccess = previewResult.status === 'success' || sentenceResult.status === 'success'
  const isRunning = analysisProgress.status === 'running'
  return (
    <section className="result-page" aria-label="분석 결과" ref={resultRef} tabIndex={-1}>
      <header className="result-page__head">
        <div>
          <p className="start-page__eyebrow">분석 결과</p>
          <h1>분석 결과</h1>
        </div>
        <div className="result-actions">
          {hasSuccess ? (
            <>
              <button type="button" className="ghost-button" onClick={handleExportResult}>
                내보내기
              </button>
              <button type="button" className="ghost-button" onClick={handlePrintResult}>
                인쇄
              </button>
            </>
          ) : null}
          <button type="button" className="ghost-button result-actions__new" onClick={handleNewAnalysis} disabled={isRunning} aria-disabled={isRunning}>
            새 분석
          </button>
        </div>
      </header>

      {previewResult.matchPreview ? (
        <ScoreHero score={previewResult.matchPreview.matchingScore} summary={previewResult.matchPreview.summary} />
      ) : null}

      <AnalysisProgress state={analysisProgress} />

      <div className="result-sections">
        <AnalysisPanel
          badge="무엇을 고칠지"
          title="JD 적합도"
          description="보강할 점과 제안부터 확인하고, 누락 키워드와 강점을 이어서 보세요."
          result={previewResult}
          successContent={previewResult.matchPreview ? <MatchReport match={previewResult.matchPreview} /> : null}
        />
        <AnalysisPanel
          badge="바로 고쳐 쓰기"
          title="문장 첨삭"
          description="원문과 개선문을 비교하고 개선문을 복사해 이력서에 바로 반영하세요."
          result={sentenceResult}
          successContent={<SentenceEditList edits={sentenceResult.sentencePreview?.edits ?? []} />}
        />
      </div>
    </section>
  )
}
