import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { MatchResponsibility, ResultState } from '../../types/diagnosis'
import { interviewKindLabel, interviewQuestionEvidence, interviewQuestionKind } from './interviewQuestions'
import './InterviewWorkspace.css'

const filters = [
  { key: 'all', label: '전체' },
  { key: 'weakness', label: '근거 없음' },
  { key: 'strength', label: '이력서에 있음' },
] as const

interface Props {
  result: ResultState
  duties?: MatchResponsibility[]
  onClose: () => void
  onGenerate: () => void
  onPractice: (questionIndex: number) => void
}

export function InterviewQuestionsDialog({ result, duties, onClose, onGenerate, onPractice }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [filter, setFilter] = useState<(typeof filters)[number]['key']>('all')
  const [expandedIndex, setExpandedIndex] = useState<number>()
  const questions = (result.interviewPreview?.questions ?? []).map((question, index) => ({
    question, index, kind: interviewQuestionKind(question),
  }))
  const visibleQuestions = questions.filter(({ kind }) => filter === 'all' || kind === filter)
  const firstVisible = visibleQuestions[0]

  useEffect(() => {
    const dialog = dialogRef.current
    const trigger = document.activeElement
    if (dialog?.showModal) dialog.showModal()
    else dialog?.setAttribute('open', '')
    closeRef.current?.focus()
    return () => {
      dialog?.close?.()
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [])

  function handleKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    }
    if (event.key !== 'Tab') return
    const first = closeRef.current
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
    const last = buttons[buttons.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last?.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first?.focus()
    }
  }

  return (
    <dialog ref={dialogRef} className="interview-dialog" aria-modal="true" aria-labelledby="interview-dialog-title"
      aria-describedby="interview-dialog-description" onKeyDown={handleKeyDown}
      onCancel={(event) => { event.preventDefault(); onClose() }}>
      <header className="interview-dialog__header">
        <div>
          <h2 id="interview-dialog-title">면접 예상 질문{questions.length > 0 && <span aria-hidden="true"> {questions.length}개</span>}</h2>
          <p id="interview-dialog-description">공고 업무 중 이력서에 근거가 없는 것부터 물어요.</p>
        </div>
        <button ref={closeRef} className="interview-icon-button" type="button" aria-label="닫기" onClick={onClose}>
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" /></svg>
        </button>
      </header>
      {questions.length > 0 && <div className="interview-segment" role="group" aria-label="질문 필터">
        {filters.map(({ key, label }) => (
          <button type="button" key={key} aria-pressed={filter === key} onClick={() => {
            setFilter(key)
            if (listRef.current) listRef.current.scrollTop = 0
          }}>{label} {key === 'all' ? questions.length : questions.filter(({ kind }) => kind === key).length}</button>
        ))}
      </div>}
      <div ref={listRef} className="interview-dialog__body">
        {result.status === 'loading' && <p role="status" className="interview-dialog__state">면접 예상 질문을 만들고 있어요.</p>}
        {result.status === 'error' && <p role="alert" className="interview-dialog__state">{result.message}</p>}
        {result.status === 'success' && !visibleQuestions.length && <p className="interview-dialog__state">표시할 질문이 없어요.</p>}
        {visibleQuestions.length > 0 && <ol className="interview-dialog__questions">
          {visibleQuestions.map(({ question, index, kind }) => {
            const evidence = interviewQuestionEvidence(question, duties)
            const expanded = expandedIndex === index
            const panelId = `interview-question-${index}`
            return <li key={index} className="interview-dialog__question">
              <button type="button" className="interview-dialog__toggle" aria-expanded={expanded} aria-controls={panelId}
                onClick={() => setExpandedIndex(expanded ? undefined : index)}>
                <span className="interview-dialog__number" aria-hidden="true">{index + 1}</span>
                <span className="interview-dialog__text">
                  <span className="interview-dialog__question-text">{question.question}</span>
                  {(kind || evidence) && <span className="interview-meta">
                    {kind && <span className={`interview-meta__kind interview-meta__kind--${kind}`}>{interviewKindLabel(kind)}</span>}
                    {kind && evidence && ' · '}
                    {evidence && <><span>{evidence.label}</span> {evidence.text}</>}
                  </span>}
                </span>
                <svg className="interview-dialog__chevron" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" /></svg>
              </button>
              <div id={panelId} className="interview-dialog__panel" hidden={!expanded}>
                <p className="interview-dialog__panel-label">답변 포인트</p>
                <p>{question.keypoints}</p>
                <button type="button" className="ghost-button interview-small-button" onClick={() => onPractice(index)}>이 질문부터 연습</button>
              </div>
            </li>
          })}
        </ol>}
      </div>
      <footer className="interview-actions">
        <button className="ghost-button" type="button" onClick={onClose}>닫기</button>
        {result.status === 'error' || (result.status === 'success' && questions.length === 0)
          ? <button className="cta-button" type="button" onClick={() => { closeRef.current?.focus(); onGenerate() }}>질문 다시 만들기</button>
          : <button className="cta-button" type="button" disabled={!firstVisible}
            onClick={() => firstVisible && onPractice(firstVisible.index)}>{firstVisible ? `${firstVisible.index + 1}번부터 연습 시작` : '연습 시작'}</button>}
      </footer>
    </dialog>
  )
}
