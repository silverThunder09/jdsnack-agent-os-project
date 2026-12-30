import { useEffect, useRef, useState } from 'react'
import { LineIcon } from '../../components/LineIcon'
import { PhoneBar } from '../../components/PhoneBar'
import { usePhone } from '../../hooks/usePhone'
import { ApiContractError, requestInterviewFeedback } from '../../services/api'
import type { InterviewFeedback, InterviewPreviewResult, MatchPreviewResult, MatchResponsibility, ResultState } from '../../types/diagnosis'
import { interviewQuestionKind, interviewQuestionReason } from './interviewQuestions'
import { quotaExceededMessage } from './quotaMessage'
import { VerdictChip } from './ResultMatchContent'
import { resultItems } from './resultItems'
import './InterviewWorkspace.css'

interface PreparationProps {
  jobTitle: string
  setJobTitle: (value: string) => void
  /** 분석한 공고 이름. */
  postingTitle: string
  match?: MatchPreviewResult
  onGenerate: () => void
  onBack: () => void
  result: ResultState
}

export function InterviewPreparation({ jobTitle, setJobTitle, postingTitle, match, onGenerate, onBack, result }: PreparationProps) {
  const pending = result.status === 'loading'
  const weakDuties = match ? resultItems(match).responsibilities.filter(({ verdict }) => verdict && verdict[1] !== 'ok') : []
  return (
    <form className="page interview-preparation" aria-label="모의 면접 준비" onSubmit={(event) => { event.preventDefault(); onGenerate() }}>
      <PhoneBar onBack={onBack} />
      <div className="columns page__grow">
        <div className="columns__main">
          <h1>모의 면접을 <br className="phone-break" />준비할게요</h1>
          <p className="page-sub">방금 분석한 공고와 이력서로 질문을 만들어요.</p>
          <label className="field-label input-field" htmlFor="job-title">지원 직무</label>
          <input id="job-title" className="text-input interview-preparation__job" value={jobTitle} placeholder="예: 백엔드 개발자"
            onChange={(event) => setJobTitle(event.target.value)} />
          <p className="caption">답은 글로 써요. 질문마다 피드백을 받고 다시 답할 수 있어요.</p>
          {pending && <p className="caption" role="status">면접 질문을 만들고 있어요.</p>}
          {result.status === 'error' && <p className="form-error" role="alert">{result.message}</p>}
          {result.status === 'success' && <p className="caption" role="status">표시할 질문이 없어요. 다시 만들어 주세요.</p>}
        </div>
        <aside className="columns__side" aria-label="질문에 쓰는 내용">
          <h2 className="field-label">분석한 공고</h2>
          <ul className="line-list"><li><strong>{postingTitle}</strong></li></ul>
          {weakDuties.length > 0 && <>
            <h2 className="field-label interview-preparation__weak">먼저 물어볼 업무</h2>
            <ul className="line-list">
              {weakDuties.slice(0, 3).map(({ item, verdict }) => <li key={item}>
                <span className="line-list__text">{item}</span>{verdict && <VerdictChip verdict={verdict} />}
              </li>)}
            </ul>
          </>}
        </aside>
      </div>
      <div className="dock"><button type="submit" className="cta-button" disabled={pending}>질문 만들기</button></div>
    </form>
  )
}

interface WorkspaceProps {
  preview: InterviewPreviewResult
  initialIndex: number
  jobTitle: string
  resumeText: string
  jdText: string
  duties?: MatchResponsibility[]
  onBack: () => void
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

export function InterviewWorkspace({ preview, initialIndex, jobTitle, resumeText, jdText, duties, onBack }: WorkspaceProps) {
  const { questions } = preview
  const [index, setIndex] = useState(initialIndex)
  const [attempts, setAttempts] = useState<Record<number, Attempt>>({})
  const [listOpen, setListOpen] = useState(false)
  const pendingIndices = useRef(new Set<number>())
  const questionRef = useRef<HTMLHeadingElement>(null)
  const feedbackRef = useRef<HTMLHeadingElement>(null)
  const answerRef = useRef<HTMLTextAreaElement>(null)
  const listButtonRef = useRef<HTMLButtonElement>(null)
  const listCloseRef = useRef<HTMLButtonElement>(null)
  const phone = usePhone()
  const question = questions[index]
  const attempt = attempts[index] ?? emptyAttempt
  const completed = Object.values(attempts).filter(({ feedback }) => feedback).length
  const reason = interviewQuestionReason(question, duties)
  const savedFeedback = attempt.feedback
  const feedback = attempt.editing ? undefined : savedFeedback
  const tooLong = attempt.answer.length > ANSWER_LIMIT
  const canSubmit = !attempt.pending && !tooLong && Boolean(attempt.answer.trim())

  useEffect(() => {
    if (feedback) feedbackRef.current?.focus()
    else if (attempt.editing) answerRef.current?.focus()
    else questionRef.current?.focus()
  }, [index, feedback, attempt.editing])

  useEffect(() => { if (listOpen) listCloseRef.current?.focus() }, [listOpen])

  function updateAttempt(target: number, changes: Partial<Attempt>) {
    setAttempts((previous) => ({ ...previous, [target]: { ...(previous[target] ?? emptyAttempt), ...changes } }))
  }

  function moveTo(target: number) {
    setListOpen(false)
    if (target === index) questionRef.current?.focus()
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

  function closeList() {
    setListOpen(false)
    listButtonRef.current?.focus()
  }

  const questionList = (
    <ol className="pick-list">
      {questions.map((item, itemIndex) => {
        const answered = Boolean(attempts[itemIndex]?.feedback)
        const current = itemIndex === index
        return (
          <li key={itemIndex}>
            <button type="button" aria-current={current ? 'step' : undefined} onClick={() => moveTo(itemIndex)}
              aria-label={`질문 ${itemIndex + 1}: ${item.question}${answered ? ', 답변 완료' : ''}`}>
              <span className="pick-list__number" aria-hidden="true">{itemIndex + 1}</span>
              <span className="line-list__text"><strong>{item.question}</strong></span>
              {current ? <span className="chip chip--now">지금</span> : answered && <small>답함</small>}
            </button>
          </li>
        )
      })}
    </ol>
  )

  return (
    <section className="page interview-practice" aria-label="모의 면접 화면">
      <h1 className="sr-only">모의 면접{jobTitle ? ` · ${jobTitle} 공고로 연습 중` : ''}</h1>
      <PhoneBar title={`${index + 1} / ${questions.length}`} onBack={onBack}
        action={<button ref={listButtonRef} type="button" className="link-button" aria-label="질문 목록" aria-haspopup="dialog"
          onClick={() => setListOpen(true)}>목록</button>} />
      <div className="interview-progress phone-only" aria-hidden="true">
        {questions.map((_, itemIndex) => <span key={itemIndex} data-done={itemIndex <= index || undefined} />)}
      </div>
      <form className="columns page__grow" onSubmit={(event) => { event.preventDefault(); void submitAnswer() }}>
        {!phone && <nav className="columns__list" aria-label="질문 목록">
          <p className="field-label" role="status">질문 {questions.length}개 중 {completed}개 답함</p>
          {questionList}
          {preview.strategy && <p className="caption questions-page__strategy">{preview.strategy}</p>}
        </nav>}
        <div className="columns__main columns__main--sticky interview-practice__main">
          <div className="page__grow">
            {reason && <p className={interviewQuestionKind(question) === 'weakness' ? 'question-reason question-reason--weak' : 'question-reason'}>{reason}</p>}
            <h2 ref={questionRef} tabIndex={-1}>{question.question}</h2>
            {feedback ? (
              <section className="interview-practice__feedback" aria-labelledby="interview-feedback-title">
                <details key={index} className="interview-practice__mine" open={!phone}>
                  <summary>내 답변</summary><p>{attempt.answer}</p>
                </details>
                <h3 ref={feedbackRef} tabIndex={-1} id="interview-feedback-title" className="sr-only">피드백</h3>
                {feedbackDetails}
              </section>
            ) : (
              <div className="interview-practice__answer">
                <label className="field-label" htmlFor="interview-answer">내 답변</label>
                <textarea ref={answerRef} id="interview-answer" className="text-area" value={attempt.answer} readOnly={attempt.pending}
                  aria-describedby={`interview-answer-count${tooLong ? ' interview-answer-limit' : ''}`}
                  aria-invalid={tooLong || undefined} placeholder="말로 답하듯 써도 돼요"
                  onChange={(event) => updateAttempt(index, { answer: event.target.value, error: undefined })} />
                <p id="interview-answer-count" className="char-count">{attempt.answer.length.toLocaleString('ko-KR')} / 1,000자</p>
                {tooLong && <p id="interview-answer-limit" className="form-error">답변을 1,000자 이하로 줄여 주세요.</p>}
                {attempt.pending && <p className="caption" role="status">답변을 확인하고 있어요.</p>}
                {attempt.error && <p className="form-error" role="alert">{attempt.error}</p>}
                {savedFeedback && <details className="interview-practice__more" key={`feedback-${index}`}>
                  <summary>이전 피드백 보기<LineIcon name="down" /></summary>{feedbackDetails}
                </details>}
                {question.keypoints && <details className="interview-practice__more" key={index}>
                  <summary>답변 포인트 보기<LineIcon name="down" /></summary><p>{question.keypoints}</p>
                </details>}
              </div>
            )}
          </div>
          <div className="dock dock--reverse" role="group" aria-label="답변 버튼">
            {feedback ? <>
              <button type="button" className="cta-button" disabled={isLast} onClick={() => setIndex(index + 1)}>다음 질문</button>
              <button type="button" className="ghost-button" onClick={() => updateAttempt(index, { editing: true })}>다시 답하기</button>
            </> : <>
              <button type="submit" className="cta-button" disabled={!canSubmit}>피드백 받기</button>
              <button type="button" className="ghost-button" disabled={isLast} onClick={() => setIndex(index + 1)}>건너뛰기</button>
            </>}
          </div>
        </div>
      </form>
      {phone && listOpen && <div className="sheet-layer" onClick={(event) => { if (event.target === event.currentTarget) closeList() }}>
        <div className="sheet" role="dialog" aria-modal="true" aria-label="질문 목록" onKeyDown={(event) => {
          if (event.key === 'Escape') { event.preventDefault(); closeList() }
          if (event.key !== 'Tab') return
          const buttons = event.currentTarget.querySelectorAll('button')
          const first = buttons[0]
          const last = buttons[buttons.length - 1]
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
        }}>
          <div className="sheet__head">
            <h2>질문 {questions.length}개</h2>
            <button ref={listCloseRef} type="button" className="icon-button" aria-label="닫기" onClick={closeList}><LineIcon name="close" size={24} /></button>
          </div>
          <p className="caption">{completed}개 답함</p>
          {questionList}
          {preview.strategy && <p className="caption questions-page__strategy">{preview.strategy}</p>}
        </div>
      </div>}
    </section>
  )
}
