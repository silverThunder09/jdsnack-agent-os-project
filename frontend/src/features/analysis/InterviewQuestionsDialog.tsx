import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { MatchResponsibility, ResultState } from '../../types/diagnosis'
import { interviewQuestionEvidence, interviewQuestionKind } from './interviewQuestions'
import './InterviewWorkspace.css'

const filters = [
  { key: 'all', label: '전체' },
  { key: 'weakness', label: '약점 확인' },
  { key: 'strength', label: '강점 확인' },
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
  const [selectedIndex, setSelectedIndex] = useState(0)
  const questions = (result.interviewPreview?.questions ?? []).map((question, index) => ({
    question, index, kind: interviewQuestionKind(question),
  }))
  const visibleQuestions = questions.filter(({ kind }) => filter === 'all' || kind === filter)
  const visibleSelection = visibleQuestions.find(({ index }) => index === selectedIndex) ?? visibleQuestions[0]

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
          <h2 id="interview-dialog-title">면접 예상 질문</h2>
          <p id="interview-dialog-description">이력서에 근거가 없는 업무부터 물어볼 가능성이 커요. 그 순서로 놓았어요.</p>
        </div>
        <button ref={closeRef} className="ghost-button" type="button" aria-label="닫기" onClick={onClose}>×</button>
      </header>
      {questions.length > 0 && <div className="interview-dialog__filters" role="group" aria-label="질문 필터">
        {filters.map(({ key, label }) => (
          <button type="button" className="ghost-button" key={key} aria-pressed={filter === key} onClick={() => {
            setFilter(key)
            if (listRef.current) listRef.current.scrollTop = 0
          }}>{label} {key === 'all' ? questions.length : questions.filter(({ kind }) => kind === key).length}</button>
        ))}
      </div>}
      <div ref={listRef} className="interview-dialog__body">
        {result.status === 'loading' && <p role="status">면접 예상 질문을 만들고 있어요.</p>}
        {result.status === 'error' && <p role="alert">{result.message}</p>}
        {result.status === 'success' && !visibleQuestions.length && <p>표시할 질문이 없어요.</p>}
        {visibleQuestions.length > 0 && <ol className="interview-dialog__questions">
          {visibleQuestions.map(({ question, index, kind }) => {
            const evidence = interviewQuestionEvidence(question, duties)
            return <li key={index} className="interview-dialog__question">
              <button type="button" className="interview-dialog__select" aria-pressed={index === visibleSelection?.index}
                onClick={() => setSelectedIndex(index)}>
                <span>{index + 1}.</span> {question.question}
              </button>
              {kind && <span className={`interview-kind interview-kind--${kind}`}>{kind === 'weakness' ? '약점 확인' : '강점 확인'}</span>}
              {evidence && <p><strong>{evidence.label}</strong> {evidence.text}</p>}
              <details><summary>답변 포인트</summary><p>{question.keypoints}</p></details>
            </li>
          })}
        </ol>}
      </div>
      <footer className="interview-actions">
        <button className="ghost-button" type="button" onClick={onClose}>닫기</button>
        {result.status === 'error' || (result.status === 'success' && questions.length === 0)
          ? <button className="cta-button" type="button" onClick={() => { closeRef.current?.focus(); onGenerate() }}>질문 다시 만들기</button>
          : <button className="cta-button" type="button" disabled={!visibleSelection}
            onClick={() => visibleSelection && onPractice(visibleSelection.index)}>이 질문으로 모의 면접 하기</button>}
      </footer>
    </dialog>
  )
}
