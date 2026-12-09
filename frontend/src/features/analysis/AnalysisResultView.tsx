import type { RefObject } from 'react'
import { AnalysisPanel, KeywordList, SummaryCard } from './AnalysisPanels'
import { AnalysisProgress } from './AnalysisProgress'
import type { AnalysisProgressState } from './analysisProgressState'
import { CoverLetterSection } from './CoverLetterSection'
import { JdSectionDetails } from './JdSectionDetails'
import type { ResultState } from '../../types/diagnosis'

interface AnalysisResultViewProps {
  previewResult: ResultState
  sentenceResult: ResultState
  resultRef: RefObject<HTMLElement | null>
  handleExportResult: () => void
  handlePrintResult: () => void
  handleNewAnalysis: () => void
  handlePrepareInterview?: () => void
  analysisProgress: AnalysisProgressState
  resumeText?: string
}

export function AnalysisResultView(props: AnalysisResultViewProps) {
  const { previewResult, sentenceResult, resultRef, handleExportResult, handlePrintResult, handleNewAnalysis, handlePrepareInterview, analysisProgress, resumeText } = props
  return (
    <section className="result-page" aria-label="분석 결과" ref={resultRef} tabIndex={-1}>
      <header className="result-page__head">
        <div>
          <p className="start-page__eyebrow">분석 결과</p>
          <h1>분석 결과</h1>
        </div>
        <div className="result-actions">
          {previewResult.status === 'success' || sentenceResult.status === 'success' ? (
            <>
              <button type="button" className="ghost-button" onClick={handleExportResult}>
                내보내기
              </button>
              <button type="button" className="ghost-button" onClick={handlePrintResult}>
                인쇄
              </button>
            </>
          ) : null}
          {handlePrepareInterview && analysisProgress.status !== 'running' ? (
            <button type="button" className="ghost-button" onClick={handlePrepareInterview}>
              면접 질문 준비
            </button>
          ) : null}
          <button type="button" className="ghost-button" onClick={handleNewAnalysis} disabled={analysisProgress.status === 'running'} aria-disabled={analysisProgress.status === 'running'}>
            새 분석
          </button>
        </div>
      </header>

      {previewResult.matchPreview ? (
        <div className="summary-grid" role="region" aria-label="분석 점수 요약">
          <SummaryCard
            label="JD 적합도"
            score={previewResult.matchPreview.matchingScore}
            summary={previewResult.matchPreview.summary}
            description="JD와 이력서 적합도를 계산하고 있습니다."
          />
        </div>
      ) : null}

      <AnalysisProgress state={analysisProgress} />

      <div className="preview-grid">
        <AnalysisPanel
          badge="JD Match"
          title="JD 적합도"
          description="공고 강점과 gap, 보강 제안을 함께 확인하세요."
          result={previewResult}
          successContent={
            <div className="detail-list-grid detail-list-grid--triple match-detail">
              <JdSectionDetails sections={previewResult.matchPreview?.jdSections} />
              <section className="detail-card match-detail__suggestions">
                <h3>제안</h3>
                <ul>{previewResult.matchPreview?.suggestions.map((item) => <li key={item}>{item}</li>)}</ul>
              </section>
              <section className="detail-card">
                <h3>강점</h3>
                <ul>{previewResult.matchPreview?.strengths.map((item) => <li key={item}>{item}</li>)}</ul>
              </section>
              <section className="detail-card">
                <h3>Gap</h3>
                <ul>{previewResult.matchPreview?.gaps.map((item) => <li key={item}>{item}</li>)}</ul>
              </section>
              <section className="detail-card">
                <h3>누락 키워드</h3>
                <KeywordList items={previewResult.matchPreview?.missingKeywords ?? []} emptyMessage="누락 키워드가 없습니다." />
              </section>
            </div>
          }
        />
        <AnalysisPanel
          badge="Sentence Edit"
          title="문장 첨삭"
          description="JD에 맞춘 문장별 개선안과 이유를 확인하세요."
          result={sentenceResult}
          successContent={
            sentenceResult.sentencePreview?.edits.length ? (
              <div className="sentence-edit-list" aria-label="문장 첨삭 결과">
                {sentenceResult.sentencePreview.edits.map((edit, index) => (
                  <article className="sentence-edit-card" key={`${edit.original}-${index}`}>
                    <div>
                      <span>원문</span>
                      <p>{edit.original || '(내용 없음)'}</p>
                    </div>
                    <div>
                      <span>개선문</span>
                      <p>{edit.improved || '(내용 없음)'}</p>
                    </div>
                    <div>
                      <span>개선 사유</span>
                      <p>{edit.reason || '(내용 없음)'}</p>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <p className="sentence-edit-empty">첨삭할 문장이 없습니다.</p>
            )
          }
        />
      </div>

      {resumeText ? <CoverLetterSection resumeText={resumeText} /> : null}
    </section>
  )
}
