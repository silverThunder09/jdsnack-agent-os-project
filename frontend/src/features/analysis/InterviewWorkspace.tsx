import { useEffect, useRef, useState } from 'react'
import { ApiContractError, requestInterviewFeedback } from '../../services/api'
import type { InterviewAnalysisContext, InterviewFeedback, InterviewPreviewResult, MatchResponsibility, ResultState } from '../../types/diagnosis'
import { interviewKindLabel, interviewQuestionEvidence, interviewQuestionKind } from './interviewQuestions'
import { quotaExceededMessage } from './quotaMessage'
import './InterviewWorkspace.css'

interface PreparationProps {
  jobTitle: string
  setJobTitle: (value: string) => void
  analysisContext?: InterviewAnalysisContext
  onGenerate: () => void
  result: ResultState
}

export function InterviewPreparation({ jobTitle, setJobTitle, analysisContext, onGenerate, result }: PreparationProps) {
  const pending = result.status === 'loading'
  return (
    <section className="interview-preparation">
      <h1>모의 면접</h1>
      <p>현재 분석의 이력서와 공고로 질문을 준비해요.</p>
      <form onSubmit={(event) => { event.preventDefault(); onGenerate() }}>
        <label htmlFor="job-title">대상 직무</label>
        <input id="job-title" className="text-input" value={jobTitle} placeholder="예: 백엔드 개발자"
          onChange={(event) => setJobTitle(event.target.value)} />
        <p>분석 근거: {analysisContext
          ? `Gap ${analysisContext.gaps.length}개 · 누락 키워드 ${analysisContext.missingKeywords.length}개 반영`
          : '없음 (이력서·JD 기준으로 생성)'}</p>
        {pending && <p role="status">면접 예상 질문을 만들고 있어요.</p>}
        {result.status === 'error' && <p role="alert">{result.message}</p>}
        {result.status === 'success' && <p role="status">표시할 질문이 없어요.</p>}
        <button type="submit" className="cta-button" disabled={pending}>면접 질문 생성</button>
      </form>
    </section>
  )
}

interface WorkspaceProps {
  preview: InterviewPreviewResult
  initialIndex: number
  jobTitle: string
  resumeText: string
  jdText: string
  duties?: MatchResponsibility[]
}

interface Attempt {
  answer: string
  feedback?: InterviewFeedback
  editing?: boolean
  pending?: boolean
  error?: string
}

const ANSWER_LIMIT = 1_000
const emptyAttempt: Attempt = { answer: '' }

const feedbackRows = [
  { key: 'good', label: '잘한 점' },
  { key: 'add', label: '보탤 점' },
  { key: 'caution', label: '조심할 점' },
] as const

export function InterviewWorkspace({ preview, initialIndex, jobTitle, resumeText, jdText, duties }: WorkspaceProps) {
  const { questions } = preview
  const [index, setIndex] = useState(initialIndex)
  const [attempts, setAttempts] = useState<Record<number, Attempt>>({})
  const [listOpen, setListOpen] = useState(false)
  const pendingIndices = useRef(new Set<number>())
  const scrollRef = useRef<HTMLDivElement>(null)
  const questionRef = useRef<HTMLHeadingElement>(null)
  const feedbackRef = useRef<HTMLHeadingElement>(null)
  const answerRef = useRef<HTMLTextAreaElement>(null)
  const listButtonRef = useRef<HTMLButtonElement>(null)
  const question = questions[index]
  const attempt = attempts[index] ?? emptyAttempt
  const completed = Object.values(attempts).filter(({ feedback }) => feedback).length
  const evidence = interviewQuestionEvidence(question, duties)
  const kind = interviewQuestionKind(question)
  const savedFeedback = attempt.feedback
  const feedback = attempt.editing ? undefined : savedFeedback
  const tooLong = attempt.answer.length > ANSWER_LIMIT
  const canSubmit = !attempt.pending && !tooLong && Boolean(attempt.answer.trim())

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0
    if (feedback) feedbackRef.current?.focus({ preventScroll: true })
    else if (attempt.editing) answerRef.current?.focus({ preventScroll: true })
    else questionRef.current?.focus({ preventScroll: true })
  }, [index, feedback, attempt.editing])

  function updateAttempt(target: number, changes: Partial<Attempt>) {
    setAttempts((previous) => ({ ...previous, [target]: { ...(previous[target] ?? emptyAttempt), ...changes } }))
  }

  function moveTo(target: number) {
    setListOpen(false)
    setIndex(target)
  }

  async function submitAnswer() {
    if (!canSubmit || pendingIndices.current.has(index)) return
    pendingIndices.current.add(index)
    updateAttempt(index, { pending: true, error: undefined })
    try {
      const result = await requestInterviewFeedback({ question: question.question, answer: attempt.answer, resumeText, jdText })
      updateAttempt(index, { feedback: result, editing: false, pending: false })
    } catch (error) {
      updateAttempt(index, {
        pending: false,
        error: error instanceof ApiContractError && error.code === 'AI_QUOTA_EXCEEDED'
          ? quotaExceededMessage(error, 'interview')
          : error instanceof Error ? error.message : '피드백을 받지 못했어요. 다시 시도해 주세요.',
      })
    } finally {
      pendingIndices.current.delete(index)
    }
  }

  const isLast = index === questions.length - 1
  const feedbackDetails = savedFeedback && <dl>
    {feedbackRows.map(({ key, label }) => (
      <div key={key}><dt>{label}</dt><dd>{savedFeedback[key]}</dd></div>
    ))}
  </dl>
  return (
    <section className="interview-practice" aria-label="모의 면접 화면">
      <h1 className="sr-only">모의 면접{jobTitle ? ` · ${jobTitle} 공고로 연습 중` : ''}</h1>
      <div className="interview-practice__bar">
        <div className="interview-practice__bar-inner">
          <button ref={listButtonRef} type="button" className="interview-practice__list-button" aria-expanded={listOpen}
            aria-controls="interview-question-list" onClick={() => setListOpen((open) => !open)}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 5h10M3 8h10M3 11h10" /></svg>
            질문 목록
          </button>
          <div className="interview-progress" aria-hidden="true">
            {questions.map((_, itemIndex) => (
              <span key={itemIndex} data-state={itemIndex === index ? 'current' : attempts[itemIndex]?.feedback ? 'done' : 'todo'} />
            ))}
          </div>
          <p className="interview-practice__count"><strong>{index + 1} / {questions.length}</strong>
            <span role="status"> · {completed}개 답함</span></p>
        </div>
        <nav id="interview-question-list" aria-label="질문 목록" className="interview-practice__list" hidden={!listOpen}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return
            event.preventDefault()
            setListOpen(false)
            listButtonRef.current?.focus()
          }}>
          <ol>
            {questions.map((item, itemIndex) => {
              const answered = Boolean(attempts[itemIndex]?.feedback)
              return <li key={itemIndex}>
                <button type="button" aria-current={itemIndex === index ? 'step' : undefined} onClick={() => moveTo(itemIndex)}
                  aria-label={`질문 ${itemIndex + 1}: ${item.question}${answered ? ', 답변 완료' : ''}`}>
                  <span className="interview-practice__list-number" data-done={answered || undefined} aria-hidden="true">
                    {answered ? '✓' : itemIndex + 1}
                  </span>
                  <span className="interview-practice__list-title">{item.question}</span>
                </button>
              </li>
            })}
          </ol>
          {preview.strategy && <p className="interview-practice__strategy">{preview.strategy}</p>}
        </nav>
      </div>
      <form className="interview-practice__form" onSubmit={(event) => { event.preventDefault(); void submitAnswer() }}>
        <div ref={scrollRef} className="interview-practice__scroll">
          <div className="interview-practice__column">
            <div className="interview-practice__question">
              {(kind || evidence) && <p className="interview-meta">
                {kind && <span className={`interview-meta__kind interview-meta__kind--${kind}`}>{interviewKindLabel(kind)}</span>}
                {kind && evidence && ' · '}
                {evidence && <>{evidence.label} “{evidence.text}”</>}
              </p>}
              <h2 ref={questionRef} tabIndex={-1}>{question.question}</h2>
            </div>
            {feedback ? (
              <section className="interview-practice__feedback" aria-labelledby="interview-feedback-title">
                <details key={index}><summary>내 답변</summary><p>{attempt.answer}</p></details>
                <h2 ref={feedbackRef} tabIndex={-1} id="interview-feedback-title">피드백</h2>
                {feedbackDetails}
              </section>
            ) : (
              <div className="interview-practice__answer">
                <label htmlFor="interview-answer">내 답변</label>
                <textarea ref={answerRef} id="interview-answer" value={attempt.answer} readOnly={attempt.pending}
                  aria-describedby={`interview-answer-count${tooLong ? ' interview-answer-limit' : ''}`}
                  aria-invalid={tooLong || undefined} rows={6} placeholder="말로 답하듯 써도 돼요"
                  onChange={(event) => updateAttempt(index, { answer: event.target.value, error: undefined })} />
                <p id="interview-answer-count" className="interview-practice__counter">{attempt.answer.length.toLocaleString('ko-KR')} / 1,000자</p>
                {tooLong && <p id="interview-answer-limit">답변을 1,000자 이하로 줄여 주세요.</p>}
                {attempt.pending && <p role="status">답변을 확인하고 있어요.</p>}
                {attempt.error && <p role="alert">{attempt.error}</p>}
                {savedFeedback && <details className="interview-practice__feedback" key={`feedback-${index}`}>
                  <summary>이전 피드백 보기</summary>{feedbackDetails}
                </details>}
                {question.keypoints && <details className="interview-practice__hint" key={index}>
                  <summary>답변 포인트 보기</summary><p>{question.keypoints}</p>
                </details>}
              </div>
            )}
          </div>
        </div>
        <footer className="interview-practice__footer">
          <div className="interview-practice__footer-inner">
            {feedback ? <>
              <button type="button" className="ghost-button" onClick={() => updateAttempt(index, { editing: true })}>다시 답하기</button>
              <button type="button" className="cta-button" disabled={isLast} onClick={() => setIndex(index + 1)}>다음 질문</button>
            </> : <>
              <button type="button" className="ghost-button" disabled={isLast} onClick={() => setIndex(index + 1)}>건너뛰기</button>
              <button type="submit" className="cta-button" disabled={!canSubmit}>피드백 받기</button>
            </>}
          </div>
        </footer>
      </form>
    </section>
  )
}
