import type { RefObject } from 'react'
import { AnalysisPanel, FormatCheckList, KeywordList, SummaryCard } from './AnalysisPanels'
import { AnalysisProgress } from './AnalysisProgress'
import type { AnalysisProgressState } from './analysisProgressState'
import { AnalysisQualityCard } from './AnalysisQualityCard'
import type { AnalysisQualityResult, MatchPreviewResult, ResultState } from '../../types/diagnosis'
import { matchGapItems, NO_RESUME_EVIDENCE_LABEL, type AnalysisOptionKey } from './analysisUtils'

interface AnalysisResultViewProps {
  submittedOptions: Record<AnalysisOptionKey, boolean>
  previewResult: ResultState
  atsResult: ResultState
  sentenceResult: ResultState
  resultRef: RefObject<HTMLElement | null>
  handleExportResult: () => void
  handlePrintResult: () => void
  handleNewAnalysis: () => void
  analysisProgress: AnalysisProgressState
  analysisQuality?: AnalysisQualityResult | null
}

export function AnalysisResultView(props: AnalysisResultViewProps) {
  const { submittedOptions, previewResult, atsResult, sentenceResult, resultRef, handleExportResult, handlePrintResult, handleNewAnalysis, analysisProgress, analysisQuality } = props
  return (
    <section className="result-page" aria-label="분석 결과" ref={resultRef} tabIndex={-1}>
      <header className="result-page__head">
        <div>
          <p className="start-page__eyebrow">분석 결과</p>
          <h1>분석 결과</h1>
        </div>
        <div className="result-actions">
          {((submittedOptions.jdMatch || submittedOptions.keyword) && previewResult.status === 'success')
          || (submittedOptions.ats && atsResult.status === 'success')
          || (submittedOptions.sentence && sentenceResult.status === 'success') ? (
            <>
              <button type="button" className="ghost-button" onClick={handleExportResult}>
                내보내기
              </button>
              <button type="button" className="ghost-button" onClick={handlePrintResult}>
                인쇄
              </button>
            </>
          ) : null}
          <button type="button" className="ghost-button" onClick={handleNewAnalysis} disabled={analysisProgress.status === 'running'} aria-disabled={analysisProgress.status === 'running'}>
            새 분석
          </button>
        </div>
      </header>

      {submittedOptions.jdMatch || submittedOptions.ats ? (
        <div className="summary-grid" role="region" aria-label="분석 점수 요약">
          {submittedOptions.jdMatch ? (
          <SummaryCard
            label="JD 적합도"
            score={previewResult.matchPreview?.matchingScore}
            summary={previewResult.matchPreview?.summary}
            description="JD와 이력서 적합도를 계산하고 있습니다."
          />
          ) : null}
          {submittedOptions.ats ? (
          <SummaryCard
            label="ATS 점수"
            score={atsResult.atsPreview?.atsScore}
            summary={atsResult.atsPreview?.summary}
            description="이력서가 ATS에서 읽힐 수 있는 신호를 점검하고 있습니다."
          />
          ) : null}
        </div>
      ) : null}

      <AnalysisProgress state={analysisProgress} />

      {analysisQuality ? <AnalysisQualityCard quality={analysisQuality} /> : null}

      <div className="preview-grid">
        {submittedOptions.jdMatch ? (
          <AnalysisPanel
            badge="JD Match"
            title="JD 적합도"
            description="공고 강점과 gap, 보강 제안을 함께 확인하세요."
            result={previewResult}
            successContent={
              <div className="detail-list-grid detail-list-grid--triple match-detail">
                <section className="detail-card match-detail__suggestions">
                  <h3>제안</h3>
                  <ul>{previewResult.matchPreview?.suggestions.map((item) => <li key={item}>{item}</li>)}</ul>
                </section>
                <section className="detail-card">
                  <h3>강점</h3>
                  <ul>{previewResult.matchPreview?.strengths.map((item) => <li key={item}>{item}</li>)}</ul>
                </section>
                <section className="detail-card match-detail__gaps">
                  <h3>Gap</h3>
                  <GapList match={previewResult.matchPreview} />
                </section>
              </div>
            }
          />
        ) : null}

        {submittedOptions.ats ? (
          <AnalysisPanel
            badge="ATS Check"
            title="ATS 점수·포맷 진단"
            description="추출된 텍스트 기준으로 ATS가 읽을 수 있는 신호와 보완점을 확인하세요."
            result={atsResult}
            successContent={
              <div className="detail-list-grid detail-list-grid--triple" aria-label="ATS 진단 결과">
                <section className="detail-card">
                  <h3>포맷 점검</h3>
                  <FormatCheckList checks={atsResult.atsPreview?.formatChecks ?? []} />
                </section>
                <section className="detail-card" aria-label="ATS 키워드">
                  <h3>키워드</h3>
                  <h4>매칭 키워드</h4>
                  <KeywordList items={atsResult.atsPreview?.matchedKeywords ?? []} />
                  <h4>누락 키워드</h4>
                  <KeywordList items={atsResult.atsPreview?.missingKeywords ?? []} />
                </section>
                <section className="detail-card">
                  <h3>강점·위험</h3>
                  <KeywordList items={[...(atsResult.atsPreview?.strengths ?? []), ...(atsResult.atsPreview?.risks ?? [])]} />
                </section>
                <section className="detail-card">
                  <h3>개선 제안</h3>
                  <KeywordList items={atsResult.atsPreview?.suggestions ?? []} />
                </section>
              </div>
            }
          />
        ) : null}
        {submittedOptions.sentence ? (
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
        ) : null}
        {submittedOptions.keyword ? (
          <AnalysisPanel
            badge="Keyword Match"
            title="키워드 분석"
            description="JD 핵심 키워드가 이력서에 얼마나 반영됐는지 확인하세요."
            result={previewResult}
            successContent={
              <div className="detail-list-grid detail-list-grid--triple" aria-label="키워드 분석 결과">
                <section className="detail-card">
                  <h3>매칭 키워드</h3>
                  <KeywordList items={previewResult.matchPreview?.matchedKeywords ?? []} />
                </section>
                <section className="detail-card">
                  <h3>부분 매칭</h3>
                  <KeywordList items={previewResult.matchPreview?.partialKeywords ?? []} />
                </section>
                <section className="detail-card">
                  <h3>누락 키워드</h3>
                  <KeywordList items={previewResult.matchPreview?.missingKeywords ?? []} />
                </section>
              </div>
            }
          />
        ) : null}
      </div>
    </section>
  )
}

function GapList({ match }: { match?: MatchPreviewResult }) {
  if (!match) return null
  return (
    <ul className="gap-list">
      {matchGapItems(match).map(({ gap, detail }, index) => (
        <li key={`${index}-${gap}`} className="gap-item">
          <span className="gap-item__title">{gap}</span>
          {detail ? (
            <div className="gap-item__detail">
              <p className="gap-item__evidence">
                <strong>JD 근거</strong> <q>{detail.jdEvidence}</q>
              </p>
              {detail.rewriteExamples.length ? (
                <div className="gap-item__examples">
                  <strong>이력서 수정 예시</strong>
                  <ul>{detail.rewriteExamples.map((example) => <li key={example}>{example}</li>)}</ul>
                </div>
              ) : (
                <div className="gap-item__advice" role="note">
                  <strong>{NO_RESUME_EVIDENCE_LABEL}</strong>
                  <p>{detail.improvementAdvice ?? '실제 경험을 확인해 보강해 보세요.'}</p>
                </div>
              )}
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  )
}
